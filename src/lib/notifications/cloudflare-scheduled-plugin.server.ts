import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { getServerConfig } from "@/lib/config.server";
import { runScheduledNotificationBatch } from "./scheduler.server";

/**
 * Nitro runtime plugin for Cloudflare Workers `scheduled(controller, env, context)` events.
 *
 * Wired to Nitro's `cloudflare:scheduled` hook. Remains a no-op unless
 * `ENABLE_SCHEDULED_NOTIFICATIONS` is explicitly enabled in Worker environment variables.
 */
export default function scheduledNotificationsPlugin(nitroApp: {
  hooks: {
    hook: (
      name: string,
      fn: (event: { env?: Record<string, unknown> }) => Promise<void> | void,
    ) => void;
  };
}) {
  nitroApp.hooks.hook("cloudflare:scheduled", async (event) => {
    const cfEnv = event?.env;
    const supabaseUrl =
      typeof cfEnv?.SUPABASE_URL === "string" ? cfEnv.SUPABASE_URL : undefined;
    const serviceRoleKey =
      typeof cfEnv?.SUPABASE_SERVICE_ROLE_KEY === "string"
        ? cfEnv.SUPABASE_SERVICE_ROLE_KEY
        : undefined;

    const supabase =
      supabaseUrl && serviceRoleKey
        ? createClient<Database>(supabaseUrl, serviceRoleKey, {
            auth: {
              storage: undefined,
              persistSession: false,
              autoRefreshToken: false,
            },
          })
        : undefined;

    const cfg = getServerConfig();
    const result = await runScheduledNotificationBatch({ supabase });
    console.log(
      `[ScheduledNotifications] enabled=${result.enabled} canaryMode=${cfg.notificationCanaryMode} canaryInvalid=${cfg.notificationCanaryModeInvalid} skipped=${result.skipped} reason=${result.reason ?? "none"} processed=${result.processedUsers} sent=${result.sentUsers} suppressed=${result.suppressedUsers} failed=${result.failedUsers} ambiguous=${result.ambiguousUsers}`,
    );
  });
}
