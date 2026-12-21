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

export function normalizeEnvValue(raw: string | undefined): string | undefined {
  if (typeof raw !== "string") return undefined;
  const cleaned = raw.replace(/^\uFEFF+/, "").trim().replace(/^\uFEFF+/, "").trim();
  return cleaned === "" ? undefined : cleaned;
}

function readEnv(key: string): string | undefined {
  const fromProcess = normalizeEnvValue(process.env[key]);
  if (fromProcess !== undefined) return fromProcess;
  const cfEnv = (globalThis as { __env__?: Record<string, unknown> }).__env__;
  const fromCf = cfEnv?.[key];
  return typeof fromCf === "string" ? normalizeEnvValue(fromCf) : undefined;
}

function parseStrictBooleanEnv(raw: string | undefined): boolean | "invalid" {
  const cleaned = normalizeEnvValue(raw);
  if (cleaned === undefined) return false;
  const lower = cleaned.toLowerCase();
  if (lower === "true") return true;
  if (lower === "false") return false;
  return "invalid";
}

const CANARY_UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseNotificationCanaryAllowlist(raw: string | undefined): {
  valid: boolean;
  userIds: string[];
  reason?: string;
} {
  if (typeof raw !== "string") {
    return { valid: false, userIds: [], reason: "Canary allowlist is missing." };
  }
  const trimmed = normalizeEnvValue(raw);
  if (!trimmed) {
    return { valid: false, userIds: [], reason: "Canary allowlist is empty." };
  }
  const parts = trimmed.split(",").map((p) => normalizeEnvValue(p) ?? "").filter(Boolean);
  if (parts.length === 0) {
    return { valid: false, userIds: [], reason: "Canary allowlist is empty." };
  }
  const normalized: string[] = [];
  for (const part of parts) {
    if (!CANARY_UUID_RE.test(part)) {
      return { valid: false, userIds: [], reason: "Canary allowlist contains an invalid UUID." };
    }
    const lower = part.toLowerCase();
    if (!normalized.includes(lower)) {
      normalized.push(lower);
    }
  }
  return { valid: true, userIds: normalized };
}

export function getServerConfig() {
  const nodeEnv = readEnv("NODE_ENV");
  const canaryFlag = parseStrictBooleanEnv(readEnv("NOTIFICATION_CANARY_MODE"));
  const notificationCanaryModeInvalid = canaryFlag === "invalid";
  return {
    nodeEnv,
    geminiApiKey: readEnv("GEMINI_API_KEY"),
    geminiModel: readEnv("GEMINI_MODEL") || "gemini-3.5-flash-lite",
    vapidPublicKey: readEnv("VAPID_PUBLIC_KEY") || readEnv("VITE_VAPID_PUBLIC_KEY"),
    vapidPrivateKey: readEnv("VAPID_PRIVATE_KEY"),
    vapidSubject: readEnv("VAPID_SUBJECT") || "mailto:support@bloom-within.example",
    allowDevPushTest:
      nodeEnv !== "production" || readEnv("ALLOW_DEV_PUSH_TEST")?.toLowerCase() === "true",
    enableScheduledNotifications:
      readEnv("ENABLE_SCHEDULED_NOTIFICATIONS")?.toLowerCase() === "true",
    // Fail closed if NOTIFICATION_CANARY_MODE is malformed
    notificationCanaryMode: canaryFlag === true || notificationCanaryModeInvalid,
    notificationCanaryModeInvalid,
    notificationCanaryUserIdsRaw: readEnv("NOTIFICATION_CANARY_USER_IDS"),
  };
}
