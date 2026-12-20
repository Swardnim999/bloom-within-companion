import process from "node:process";

// Server-only config. The .server.ts suffix prevents Vite from bundling
// this file into the client — values here never reach the browser.
//
// On Cloudflare Workers, env binds at REQUEST time. Module-scope reads
// (e.g. `const x = process.env.X`) resolve to undefined — always read
// process.env INSIDE a function or handler.
//
// When to use which env-access pattern:
//   - .server.ts module (this file): server-only helpers reused across
//     handlers. Wrap reads in a function so they run per-request.
//   - inline process.env inside a createServerFn handler: one-off reads
//     not reused elsewhere.
//   - import.meta.env.VITE_FOO: PUBLIC config readable from both client
//     and server (analytics IDs, public URLs). Define in .env with the
//     VITE_ prefix. Never put secrets here — they ship to the browser.

function readEnv(key: string): string | undefined {
  const fromProcess = process.env[key];
  if (fromProcess !== undefined && fromProcess !== "") return fromProcess;
  const cfEnv = (globalThis as { __env__?: Record<string, unknown> }).__env__;
  const fromCf = cfEnv?.[key];
  return typeof fromCf === "string" && fromCf !== "" ? fromCf : undefined;
}

export function getServerConfig() {
  const nodeEnv = readEnv("NODE_ENV");
  return {
    nodeEnv,
    geminiApiKey: readEnv("GEMINI_API_KEY"),
    geminiModel: readEnv("GEMINI_MODEL") || "gemini-3.5-flash-lite",
    vapidPublicKey: readEnv("VAPID_PUBLIC_KEY") || readEnv("VITE_VAPID_PUBLIC_KEY"),
    vapidPrivateKey: readEnv("VAPID_PRIVATE_KEY"),
    vapidSubject: readEnv("VAPID_SUBJECT") || "mailto:support@bloom-within.example",
    allowDevPushTest:
      nodeEnv !== "production" || readEnv("ALLOW_DEV_PUSH_TEST") === "true",
    enableScheduledNotifications:
      readEnv("ENABLE_SCHEDULED_NOTIFICATIONS") === "true",
  };
}
