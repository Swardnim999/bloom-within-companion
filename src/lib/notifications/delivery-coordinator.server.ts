import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { getServerConfig, parseNotificationCanaryAllowlist } from "@/lib/config.server";
import type { Profile } from "@/lib/profile-store";
import { fromDateOnly } from "@/lib/profile-store";
import {
  evaluateNotificationDecision,
  MAX_DAILY_REMINDERS,
  MIN_SPACING_MINUTES,
  type NotificationActivitySnapshot,
  type NotificationDeliveryRecord,
} from "./decision-engine";
import { buildDiscreetPushPayload } from "./security";
import type { DiscreetPushPayload, NotificationCategory } from "./types";
import {
  getServerVapidKeys,
  sendWebPushNotification,
  validateVapidKeys,
  type FetchLike,
  type WebPushSendResult,
} from "./web-push.server";
import type { VapidKeys } from "@block65/webcrypto-web-push";

export interface StoredPushSubscriptionRow {
  id: string;
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  status: string;
}

export interface MultiDeviceDispatchResult {
  claimed: boolean;
  sentCount: number;
  expiredIds: string[];
  failedCount: number;
  ambiguousCount: number;
  reason?: string;
}

/**
 * Atomically claims a `(user_id, dedup_key)` slot in `notification_deliveries` and dispatches
 * one discreet Web Push payload across all active devices owned by that user.
 *
 * Guarantees:
 * - Concurrent triggers or multiple devices never produce duplicate delivery claims.
 * - Expired endpoints (HTTP 404 / 410) are immediately marked `status = 'expired'`.
 * - Zero sensitive wellness details or keys are logged.
 */
export interface PreSendRecheckResult {
  enabled: boolean;
  activeSubscriptionIds: ReadonlySet<string>;
}

export async function claimAndDispatchToUserDevices(params: {
  supabase: SupabaseClient<Database>;
  userId: string;
  localDate: string;
  category: NotificationCategory;
  dedupKey: string;
  payload: DiscreetPushPayload;
  subscriptions: readonly StoredPushSubscriptionRow[];
  vapidKeys?: VapidKeys | null;
  fetchImpl?: FetchLike;
  nowImpl?: () => Date;
  sleepImpl?: (ms: number) => Promise<void>;
  maxRetries?: number;
  retryDelaysMs?: readonly number[];
  maxDispatchAgeMs?: number;
  recheckBeforeSend?: () => Promise<PreSendRecheckResult>;
  canaryMode?: boolean;
  canaryUserIds?: readonly string[] | null;
  canaryAllowlistRaw?: string | undefined;
}): Promise<MultiDeviceDispatchResult> {
  const cfg = getServerConfig();
  const isCanaryMode = params.canaryMode ?? cfg.notificationCanaryMode;
  if (isCanaryMode) {
    if (params.canaryMode === undefined && cfg.notificationCanaryModeInvalid) {
      return {
        claimed: false,
        sentCount: 0,
        expiredIds: [],
        failedCount: 0,
        ambiguousCount: 0,
        reason: "canary_allowlist_invalid",
      };
    }
    const allowlist =
      params.canaryUserIds !== undefined
        ? params.canaryUserIds && params.canaryUserIds.length > 0
          ? parseNotificationCanaryAllowlist(params.canaryUserIds.join(","))
          : { valid: false, userIds: [], reason: "Canary allowlist is empty." }
        : parseNotificationCanaryAllowlist(
            params.canaryAllowlistRaw ?? cfg.notificationCanaryUserIdsRaw,
          );

    if (!allowlist.valid) {
      return {
        claimed: false,
        sentCount: 0,
        expiredIds: [],
        failedCount: 0,
        ambiguousCount: 0,
        reason: "canary_allowlist_invalid",
      };
    }

    if (!allowlist.userIds.includes(params.userId.toLowerCase())) {
      return {
        claimed: false,
        sentCount: 0,
        expiredIds: [],
        failedCount: 0,
        ambiguousCount: 0,
        reason: "not_in_canary_allowlist",
      };
    }
  }

  const effectiveVapid = params.vapidKeys !== undefined ? params.vapidKeys : getServerVapidKeys();
  const vapidCheck = validateVapidKeys(effectiveVapid);
  if (!effectiveVapid || !vapidCheck.valid) {
    return {
      claimed: false,
      sentCount: 0,
      expiredIds: [],
      failedCount: 0,
      ambiguousCount: 0,
      reason: "invalid_vapid_config",
    };
  }

  const activeSubs = params.subscriptions.filter(
    (s) => s.user_id === params.userId && s.status === "active",
  );
  if (activeSubs.length === 0) {
    return {
      claimed: false,
      sentCount: 0,
      expiredIds: [],
      failedCount: 0,
      ambiguousCount: 0,
      reason: "no_active_subscriptions",
    };
  }

  const nowFn = params.nowImpl ?? (() => new Date());
  const sleepFn =
    params.sleepImpl ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const maxRetries = Math.max(0, Math.min(params.maxRetries ?? 2, 3));
  const retryDelays = params.retryDelaysMs ?? [150, 450];
  const maxDispatchAgeMs = params.maxDispatchAgeMs ?? 60_000;
  const claimStartedMs = nowFn().getTime();

  let claimedDeliveryId: string | null = null;
  const rpcClient = params.supabase as unknown as {
    rpc?: (
      fn: string,
      args: Record<string, unknown>,
    ) => Promise<{ data: unknown; error: { code?: string; message?: string } | null }>;
  };

  if (typeof rpcClient.rpc === "function") {
    const { data: rpcData, error: rpcErr } = await rpcClient.rpc("claim_notification_delivery", {
      p_user_id: params.userId,
      p_local_date: params.localDate,
      p_category: params.category,
      p_dedup_key: params.dedupKey,
      p_device_count: activeSubs.length,
      p_max_daily: MAX_DAILY_REMINDERS,
      p_min_spacing_minutes: MIN_SPACING_MINUTES,
      p_now: nowFn().toISOString(),
    });

    if (rpcErr) {
      return {
        claimed: false,
        sentCount: 0,
        expiredIds: [],
        failedCount: 0,
        ambiguousCount: 0,
        reason: "claim_error",
      };
    }

    const row = Array.isArray(rpcData) ? rpcData[0] : rpcData;
    if (!row || !row.claimed || !row.delivery_id) {
      return {
        claimed: false,
        sentCount: 0,
        expiredIds: [],
        failedCount: 0,
        ambiguousCount: 0,
        reason: typeof row?.reason === "string" ? row.reason : "duplicate_claim",
      };
    }
    claimedDeliveryId = String(row.delivery_id);
  } else {
    // Fallback atomic claim via UNIQUE(user_id, dedup_key)
    const { data: claimedRow, error: claimErr } = await params.supabase
      .from("notification_deliveries")
      .insert({
        user_id: params.userId,
        local_date: params.localDate,
        category: params.category,
        dedup_key: params.dedupKey,
        status: "claimed",
        device_count: activeSubs.length,
      })
      .select("id")
      .single();

    if (claimErr) {
      if (claimErr.code === "23505") {
        return {
          claimed: false,
          sentCount: 0,
          expiredIds: [],
          failedCount: 0,
          ambiguousCount: 0,
          reason: "duplicate_claim",
        };
      }
      return {
        claimed: false,
        sentCount: 0,
        expiredIds: [],
        failedCount: 0,
        ambiguousCount: 0,
        reason: "claim_error",
      };
    }
    claimedDeliveryId = claimedRow.id;
  }

  // Recheck consent and subscription ownership immediately before delivery
  let allowedSubIds: ReadonlySet<string> | null = null;
  if (params.recheckBeforeSend) {
    const fresh = await params.recheckBeforeSend();
    if (!fresh.enabled || fresh.activeSubscriptionIds.size === 0) {
      await params.supabase
        .from("notification_deliveries")
        .update({ status: "suppressed", device_count: 0 })
        .eq("id", claimedDeliveryId)
        .eq("user_id", params.userId);
      return {
        claimed: true,
        sentCount: 0,
        expiredIds: [],
        failedCount: 0,
        ambiguousCount: 0,
        reason: !fresh.enabled ? "opted_out_before_send" : "subscription_revoked_before_send",
      };
    }
    allowedSubIds = fresh.activeSubscriptionIds;
  }

  let sentCount = 0;
  let failedCount = 0;
  let ambiguousCount = 0;
  const expiredIds: string[] = [];

  for (const sub of activeSubs) {
    if (allowedSubIds && !allowedSubIds.has(sub.id)) {
      continue;
    }

    let attempt = 0;
    let res: WebPushSendResult | null = null;

    while (attempt <= maxRetries) {
      if (attempt > 0) {
        if (nowFn().getTime() - claimStartedMs > maxDispatchAgeMs) {
          break;
        }
        const delayMs = retryDelays[Math.min(attempt - 1, retryDelays.length - 1)] ?? 150;
        await sleepFn(delayMs);

        if (params.recheckBeforeSend) {
          const fresh = await params.recheckBeforeSend();
          if (!fresh.enabled || !fresh.activeSubscriptionIds.has(sub.id)) {
            res = {
              ok: false,
              status: 403,
              expired: false,
              retryable: false,
              error: "Consent or subscription revoked before retry.",
            };
            break;
          }
        }
      }

      res = await sendWebPushNotification({
        subscription: {
          endpoint: sub.endpoint,
          expirationTime: null,
          keys: {
            p256dh: sub.p256dh,
            auth: sub.auth,
          },
        },
        payload: params.payload,
        vapidKeys: effectiveVapid,
        fetchImpl: params.fetchImpl,
      });

      if (res.ok || res.expired || !res.retryable) {
        break;
      }
      attempt += 1;
    }

    if (res?.ok) {
      sentCount += 1;
    } else if (res?.expired) {
      expiredIds.push(sub.id);
      await params.supabase
        .from("push_subscriptions")
        .update({ status: "expired", last_error_code: res.status })
        .eq("id", sub.id)
        .eq("user_id", params.userId);
    } else if (res?.ambiguous) {
      ambiguousCount += 1;
      await params.supabase
        .from("push_subscriptions")
        .update({ last_error_code: res.status })
        .eq("id", sub.id)
        .eq("user_id", params.userId);
    } else {
      failedCount += 1;
      await params.supabase
        .from("push_subscriptions")
        .update({ last_error_code: res?.status ?? 502 })
        .eq("id", sub.id)
        .eq("user_id", params.userId);
    }
  }

  // Keep ambiguous outcomes as 'claimed' so daily ceiling and 90-minute spacing
  // still protect the user from duplicate notifications when external delivery cannot be ruled out.
  const finalStatus =
    sentCount > 0 ? "sent" : ambiguousCount > 0 ? "claimed" : "failed";
  await params.supabase
    .from("notification_deliveries")
    .update({
      status: finalStatus,
      device_count: sentCount,
      sent_at: sentCount > 0 ? nowFn().toISOString() : null,
    })
    .eq("id", claimedDeliveryId)
    .eq("user_id", params.userId);

  return {
    claimed: true,
    sentCount,
    expiredIds,
    failedCount,
    ambiguousCount,
    reason: sentCount === 0 && ambiguousCount > 0 ? "delivery_ambiguous" : undefined,
  };
}

/**
 * Phase 2 Cron Trigger Execution Blueprint (DISABLED in Phase 1).
 *
 * When enabled in Phase 2 via Cloudflare Workers `[triggers] crons = ["*\/15 * * * *"]`:
 * 1. Guards on `getServerConfig().enableScheduledNotifications === true`.
 * 2. Queries opted-in users (`notification_preferences.gentle_reminders_enabled = true`)
 *    who have at least one `active` subscription.
 * 3. Evaluates `evaluateNotificationDecision(...)` per user using their stored IANA timezone
 *    and authoritative Supabase daily_logs / movement_sessions / nourish_plans / profiles.
 * 4. Calls `claimAndDispatchToUserDevices(...)` to enforce atomic deduplication and fan-out.
 */
export async function evaluateAndDispatchForUser(params: {
  supabase: SupabaseClient<Database>;
  userId: string;
  now: Date;
  timeZone: string;
  gentleRemindersEnabled: boolean;
  subscriptions: readonly StoredPushSubscriptionRow[];
  profileRow: {
    name?: string | null;
    dob?: string | null;
    last_period?: string | null;
    cycle_length?: string | null;
    period_length?: string | null;
    goals?: string[] | null;
  } | null;
  activity: NotificationActivitySnapshot;
  deliveriesToday: readonly NotificationDeliveryRecord[];
  vapidKeys?: VapidKeys | null;
  fetchImpl?: FetchLike;
  nowImpl?: () => Date;
  sleepImpl?: (ms: number) => Promise<void>;
  maxRetries?: number;
  retryDelaysMs?: readonly number[];
  recheckBeforeSend?: () => Promise<PreSendRecheckResult>;
  canaryMode?: boolean;
  canaryUserIds?: readonly string[] | null;
  canaryAllowlistRaw?: string | undefined;
}) {
  const profile: Profile | null = params.profileRow
    ? {
        name: params.profileRow.name ?? "",
        dob: fromDateOnly(params.profileRow.dob),
        lastPeriod: fromDateOnly(params.profileRow.last_period),
        cycleLength: params.profileRow.cycle_length ?? undefined,
        periodLength: params.profileRow.period_length ?? undefined,
        goals: params.profileRow.goals ?? [],
      }
    : null;

  const activeSubs = params.subscriptions.filter(
    (s) => s.user_id === params.userId && s.status === "active",
  );

  const decision = evaluateNotificationDecision({
    now: params.now,
    timeZone: params.timeZone,
    gentleRemindersEnabled: params.gentleRemindersEnabled,
    hasActiveSubscription: activeSubs.length > 0,
    profile,
    activity: params.activity,
    deliveriesToday: params.deliveriesToday,
  });

  if (decision.action !== "send") {
    return { decision, dispatch: null };
  }

  const payload = buildDiscreetPushPayload(decision.template, decision.localDate);
  const dispatch = await claimAndDispatchToUserDevices({
    supabase: params.supabase,
    userId: params.userId,
    localDate: decision.localDate,
    category: decision.category,
    dedupKey: decision.dedupKey,
    payload,
    subscriptions: activeSubs,
    vapidKeys: params.vapidKeys,
    fetchImpl: params.fetchImpl,
    nowImpl: params.nowImpl,
    sleepImpl: params.sleepImpl,
    maxRetries: params.maxRetries,
    retryDelaysMs: params.retryDelaysMs,
    recheckBeforeSend: params.recheckBeforeSend,
    canaryMode: params.canaryMode,
    canaryUserIds: params.canaryUserIds,
    canaryAllowlistRaw: params.canaryAllowlistRaw,
  });

  return { decision, dispatch };
}
