import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import type { Profile } from "@/lib/profile-store";
import { fromDateOnly } from "@/lib/profile-store";
import {
  evaluateNotificationDecision,
  type NotificationActivitySnapshot,
  type NotificationDeliveryRecord,
} from "./decision-engine";
import { buildDiscreetPushPayload } from "./security";
import type { DiscreetPushPayload, NotificationCategory } from "./types";
import {
  sendWebPushNotification,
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
}): Promise<MultiDeviceDispatchResult> {
  const activeSubs = params.subscriptions.filter(
    (s) => s.user_id === params.userId && s.status === "active",
  );
  if (activeSubs.length === 0) {
    return {
      claimed: false,
      sentCount: 0,
      expiredIds: [],
      failedCount: 0,
      reason: "no_active_subscriptions",
    };
  }

  // Atomic claim via UNIQUE(user_id, dedup_key)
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
    // 23505 = unique_violation (already claimed/sent for this dedupKey)
    if (claimErr.code === "23505") {
      return {
        claimed: false,
        sentCount: 0,
        expiredIds: [],
        failedCount: 0,
        reason: "duplicate_claim",
      };
    }
    return {
      claimed: false,
      sentCount: 0,
      expiredIds: [],
      failedCount: 0,
      reason: "claim_error",
    };
  }

  let sentCount = 0;
  let failedCount = 0;
  const expiredIds: string[] = [];

  for (const sub of activeSubs) {
    const res: WebPushSendResult = await sendWebPushNotification({
      subscription: {
        endpoint: sub.endpoint,
        expirationTime: null,
        keys: {
          p256dh: sub.p256dh,
          auth: sub.auth,
        },
      },
      payload: params.payload,
      vapidKeys: params.vapidKeys,
      fetchImpl: params.fetchImpl,
    });

    if (res.ok) {
      sentCount += 1;
    } else if (res.expired) {
      expiredIds.push(sub.id);
      await params.supabase
        .from("push_subscriptions")
        .update({ status: "expired", last_error_code: res.status })
        .eq("id", sub.id)
        .eq("user_id", params.userId);
    } else {
      failedCount += 1;
      await params.supabase
        .from("push_subscriptions")
        .update({ last_error_code: res.status })
        .eq("id", sub.id)
        .eq("user_id", params.userId);
    }
  }

  const finalStatus = sentCount > 0 ? "sent" : "failed";
  await params.supabase
    .from("notification_deliveries")
    .update({
      status: finalStatus,
      device_count: sentCount,
      sent_at: sentCount > 0 ? new Date().toISOString() : null,
    })
    .eq("id", claimedRow.id)
    .eq("user_id", params.userId);

  return {
    claimed: true,
    sentCount,
    expiredIds,
    failedCount,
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
  });

  return { decision, dispatch };
}
