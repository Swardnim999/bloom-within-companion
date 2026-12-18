import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { getServerConfig } from "@/lib/config.server";
import { selectNotificationTemplate } from "@/lib/notifications/catalog";
import {
  buildDiscreetPushPayload,
  validatePushEndpointUrl,
  validatePushSubscriptionKeys,
} from "@/lib/notifications/security";
import { NOTIFICATION_CATEGORIES } from "@/lib/notifications/types";

const timezoneSchema = z.string().trim().min(1).max(100).default("UTC");

export const setGentleRemindersSchema = z
  .object({
    enabled: z.boolean(),
    timezone: timezoneSchema.optional(),
  })
  .strict();

export const registerPushSubscriptionSchema = z
  .object({
    endpoint: z.string().trim().min(1).max(2048),
    keys: z
      .object({
        p256dh: z.string().trim().min(1).max(512),
        auth: z.string().trim().min(1).max(256),
      })
      .strict(),
    deviceLabel: z.string().trim().max(100).optional(),
    timezone: timezoneSchema.optional(),
  })
  .strict();

export const revokePushSubscriptionSchema = z
  .object({
    endpoint: z.string().trim().min(1).max(2048).optional(),
  })
  .strict()
  .optional();

export const sendDevTestNotificationSchema = z
  .object({
    category: z.enum(NOTIFICATION_CATEGORIES).default("morning_checkin"),
  })
  .strict()
  .optional();

export const getNotificationStateServerFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;

    const [{ data: prefRow }, { count: activeCount }] = await Promise.all([
      supabase
        .from("notification_preferences")
        .select("gentle_reminders_enabled, timezone")
        .eq("user_id", userId)
        .maybeSingle(),
      supabase
        .from("push_subscriptions")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId)
        .eq("status", "active"),
    ]);

    return {
      gentleRemindersEnabled: Boolean(prefRow?.gentle_reminders_enabled),
      timezone: prefRow?.timezone || "UTC",
      activeSubscriptionCount: activeCount ?? 0,
    };
  });

export const setGentleRemindersPreferenceServerFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => setGentleRemindersSchema.parse(data))
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;

    const { error: prefErr } = await supabase.from("notification_preferences").upsert(
      {
        user_id: userId,
        gentle_reminders_enabled: data.enabled,
        timezone: data.timezone || "UTC",
      },
      { onConflict: "user_id" },
    );

    if (prefErr) {
      throw new Error("Unable to update notification preference.");
    }

    if (!data.enabled) {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      await supabaseAdmin
        .from("push_subscriptions")
        .update({ status: "revoked" })
        .eq("user_id", userId)
        .eq("status", "active");
    }

    return {
      gentleRemindersEnabled: data.enabled,
      timezone: data.timezone || "UTC",
    };
  });

export async function registerPushSubscriptionForUser(params: {
  supabase: {
    from: (table: string) => any;
  };
  adminSupabase?: {
    from: (table: string) => any;
    rpc?: (fn: string, args: Record<string, unknown>) => Promise<{ error: unknown }>;
  } | null;
  userId: string;
  endpoint: string;
  keys: { p256dh: string; auth: string };
  deviceLabel?: string;
  timezone?: string;
}) {
  const endpointCheck = validatePushEndpointUrl(params.endpoint);
  if (!endpointCheck.valid) {
    throw new Error(endpointCheck.reason || "Unsupported push endpoint.");
  }

  const keysCheck = validatePushSubscriptionKeys(params.keys);
  if (!keysCheck.valid) {
    throw new Error(keysCheck.reason || "Malformed push subscription keys.");
  }

  const admin =
    params.adminSupabase !== undefined
      ? params.adminSupabase
      : (await import("@/integrations/supabase/client.server")).supabaseAdmin;

  // Prefer atomic PostgreSQL transaction (pg_advisory_xact_lock + ownership transfer + upsert)
  if (admin && typeof admin.rpc === "function") {
    const { error: rpcErr } = await admin.rpc("claim_push_subscription", {
      p_user_id: params.userId,
      p_endpoint: params.endpoint,
      p_p256dh: params.keys.p256dh,
      p_auth: params.keys.auth,
      p_device_label: params.deviceLabel ?? null,
      p_timezone: params.timezone || "UTC",
    });
    if (rpcErr) {
      throw new Error("Unable to register push subscription.");
    }
    return { ok: true };
  }

  const { error: prefErr } = await params.supabase.from("notification_preferences").upsert(
    {
      user_id: params.userId,
      gentle_reminders_enabled: true,
      timezone: params.timezone || "UTC",
    },
    { onConflict: "user_id" },
  );
  if (prefErr) {
    throw new Error("Unable to save notification preference.");
  }

  if (admin) {
    const { error: revokeOtherErr } = await admin
      .from("push_subscriptions")
      .update({ status: "revoked" })
      .eq("endpoint", params.endpoint)
      .neq("user_id", params.userId)
      .eq("status", "active");

    if (revokeOtherErr) {
      throw new Error("Unable to claim push subscription for this account.");
    }
  }

  const writer = admin ?? params.supabase;
  const { error: subErr } = await writer.from("push_subscriptions").upsert(
    {
      user_id: params.userId,
      endpoint: params.endpoint,
      p256dh: params.keys.p256dh,
      auth: params.keys.auth,
      device_label: params.deviceLabel ?? null,
      status: "active",
      last_seen_at: new Date().toISOString(),
      last_error_code: null,
    },
    { onConflict: "user_id,endpoint" },
  );

  if (subErr) {
    throw new Error("Unable to register push subscription.");
  }

  return { ok: true };
}

export const registerPushSubscriptionServerFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => registerPushSubscriptionSchema.parse(data))
  .handler(async ({ context, data }) => {
    return registerPushSubscriptionForUser({
      supabase: context.supabase,
      userId: context.userId,
      endpoint: data.endpoint,
      keys: data.keys,
      deviceLabel: data.deviceLabel,
      timezone: data.timezone,
    });
  });

export const revokePushSubscriptionServerFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => revokePushSubscriptionSchema.parse(data))
  .handler(async ({ context, data }) => {
    const { userId } = context;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    let query = supabaseAdmin
      .from("push_subscriptions")
      .update({ status: "revoked" })
      .eq("user_id", userId)
      .eq("status", "active");

    if (data?.endpoint) {
      query = query.eq("endpoint", data.endpoint);
    }

    const { error } = await query;
    if (error) {
      throw new Error("Unable to revoke push subscription.");
    }

    return { ok: true };
  });

/**
 * Controlled, authenticated test notification endpoint (development/testing only).
 * Explicitly blocked when `allowDevPushTest` is false (e.g. production Worker).
 */
export const sendTestNotificationServerFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => sendDevTestNotificationSchema.parse(data))
  .handler(async ({ context, data }) => {
    const cfg = getServerConfig();
    if (!cfg.allowDevPushTest) {
      throw new Error("Test notifications are disabled in production.");
    }

    const { supabase, userId } = context;

    const [{ data: prefRow }, { data: subs }] = await Promise.all([
      supabase
        .from("notification_preferences")
        .select("gentle_reminders_enabled")
        .eq("user_id", userId)
        .maybeSingle(),
      supabase
        .from("push_subscriptions")
        .select("id, user_id, endpoint, p256dh, auth, status")
        .eq("user_id", userId)
        .eq("status", "active"),
    ]);

    if (!prefRow?.gentle_reminders_enabled) {
      return { ok: false, sentCount: 0, error: "Gentle reminders are currently turned off." };
    }

    if (!subs || subs.length === 0) {
      return { ok: false, sentCount: 0, error: "No active device subscription found." };
    }

    const { sendWebPushNotification } = await import(
      "@/lib/notifications/web-push.server"
    );

    const category = data?.category ?? "morning_checkin";
    const todayIso = new Date().toISOString().slice(0, 10);
    const template = selectNotificationTemplate(category, todayIso);
    const payload = buildDiscreetPushPayload(template, todayIso);

    let sentCount = 0;
    let lastError: string | undefined;

    for (const sub of subs) {
      const res = await sendWebPushNotification({
        subscription: {
          endpoint: sub.endpoint,
          expirationTime: null,
          keys: { p256dh: sub.p256dh, auth: sub.auth },
        },
        payload,
      });

      if (res.ok) {
        sentCount += 1;
      } else {
        lastError = res.error;
        if (res.expired) {
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          await supabaseAdmin
            .from("push_subscriptions")
            .update({ status: "expired", last_error_code: res.status })
            .eq("id", sub.id)
            .eq("user_id", userId);
        }
      }
    }

    return {
      ok: sentCount > 0,
      sentCount,
      error: sentCount > 0 ? undefined : lastError || "Unable to deliver test notification.",
    };
  });
