import { runScheduledNotificationBatch } from "./scheduler.server";

/**
 * Nitro runtime plugin for Cloudflare Workers `scheduled(controller, env, context)` events.
 *
 * Wired to Nitro's `cloudflare:scheduled` hook. Remains a no-op unless
 * `ENABLE_SCHEDULED_NOTIFICATIONS` is explicitly enabled in Worker environment variables.
 */
export default function scheduledNotificationsPlugin(nitroApp: {
  hooks: {
    hook: (name: string, fn: (event: unknown) => Promise<void> | void) => void;
  };
}) {
  nitroApp.hooks.hook("cloudflare:scheduled", async () => {
    await runScheduledNotificationBatch();
  });
}
