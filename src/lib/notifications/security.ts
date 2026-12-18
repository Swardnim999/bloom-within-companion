import {
  ALLOWED_NOTIFICATION_ROUTES,
  type AllowedNotificationRoute,
  type DiscreetPushPayload,
  type NotificationTemplate,
} from "./types";

const ALLOWED_PUSH_HOSTS_EXACT = new Set([
  "fcm.googleapis.com",
  "android.googleapis.com",
  "updates.push.services.mozilla.com",
  "push.services.mozilla.com",
]);

const ALLOWED_PUSH_HOST_SUFFIXES = [
  ".push.apple.com",
  ".notify.windows.com",
  ".push.services.mozilla.com",
] as const;

const BASE64URL_RE = /^[A-Za-z0-9_-]+={0,2}$/;

function isPrivateOrLocalHostname(hostname: string): boolean {
  const h = hostname.toLowerCase();
  if (
    h === "localhost" ||
    h.endsWith(".local") ||
    h.endsWith(".internal") ||
    h === "::1" ||
    h === "[::1]"
  ) {
    return true;
  }
  // Reject IPv4 literals and IPv6 literals outright
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(h) || h.includes(":")) {
    return true;
  }
  return false;
}

export function isAllowedPushHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  if (isPrivateOrLocalHostname(h)) return false;
  if (ALLOWED_PUSH_HOSTS_EXACT.has(h)) return true;
  return ALLOWED_PUSH_HOST_SUFFIXES.some((suffix) => h.endsWith(suffix));
}

/**
 * Validates that a Web Push subscription endpoint is a genuine HTTPS push-service URL
 * and prevents SSRF, internal network targets, embedded credentials, or arbitrary server fetches.
 */
export function validatePushEndpointUrl(endpoint: string): {
  valid: boolean;
  reason?: string;
} {
  if (typeof endpoint !== "string") {
    return { valid: false, reason: "Endpoint must be a string." };
  }
  const trimmed = endpoint.trim();
  if (!trimmed || trimmed.length > 2048) {
    return { valid: false, reason: "Endpoint length is invalid." };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, reason: "Malformed endpoint URL." };
  }

  if (parsed.protocol !== "https:") {
    return { valid: false, reason: "Endpoint must use HTTPS." };
  }
  if (parsed.username || parsed.password) {
    return { valid: false, reason: "Endpoint must not contain credentials." };
  }
  if (parsed.port && parsed.port !== "443") {
    return { valid: false, reason: "Endpoint must use standard HTTPS port." };
  }
  if (!isAllowedPushHost(parsed.hostname)) {
    return { valid: false, reason: "Unsupported push service host." };
  }

  return { valid: true };
}

function decodeBase64UrlByteLength(value: string): number | null {
  if (!BASE64URL_RE.test(value)) return null;
  const padded = value.replace(/-/g, "+").replace(/_/g, "/");
  const mod = padded.length % 4;
  const normalized = mod === 0 ? padded : padded + "=".repeat(4 - mod);
  try {
    const bin = atob(normalized);
    return bin.length;
  } catch {
    return null;
  }
}

/**
 * Validates Web Push client keys (`p256dh` = 65-byte uncompressed P-256 point, `auth` = 16-byte secret).
 */
export function validatePushSubscriptionKeys(keys: {
  p256dh: string;
  auth: string;
}): { valid: boolean; reason?: string } {
  const p256dhLen = decodeBase64UrlByteLength(keys.p256dh);
  if (p256dhLen !== 65) {
    return { valid: false, reason: "Invalid p256dh key." };
  }
  const authLen = decodeBase64UrlByteLength(keys.auth);
  if (authLen !== 16) {
    return { valid: false, reason: "Invalid auth secret." };
  }
  return { valid: true };
}

export function sanitizeNotificationRoute(route: unknown): AllowedNotificationRoute {
  if (
    typeof route === "string" &&
    (ALLOWED_NOTIFICATION_ROUTES as readonly string[]).includes(route)
  ) {
    return route as AllowedNotificationRoute;
  }
  return "/dashboard";
}

export function buildDiscreetPushPayload(
  template: NotificationTemplate,
  localDate: string,
): DiscreetPushPayload {
  return {
    title: template.title,
    body: template.body,
    route: sanitizeNotificationRoute(template.route),
    tag: `bloom-${template.category}-${localDate}`,
    category: template.category,
  };
}
