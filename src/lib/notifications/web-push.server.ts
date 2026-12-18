import { buildPushPayload, type PushSubscription, type VapidKeys } from "@block65/webcrypto-web-push";
import { getServerConfig } from "@/lib/config.server";
import { validatePushEndpointUrl } from "./security";
import type { DiscreetPushPayload } from "./types";

export interface WebPushSendResult {
  ok: boolean;
  status: number;
  expired: boolean;
  retryable?: boolean;
  ambiguous?: boolean;
  error?: string;
}

export type FetchLike = typeof fetch;

const BASE64URL_RE = /^[A-Za-z0-9_-]+={0,2}$/;

function decodeBase64UrlLength(value: string): number | null {
  if (!BASE64URL_RE.test(value)) return null;
  const padded = value.replace(/-/g, "+").replace(/_/g, "/");
  const mod = padded.length % 4;
  const normalized = mod === 0 ? padded : padded + "=".repeat(4 - mod);
  try {
    return atob(normalized).length;
  } catch {
    return null;
  }
}

export function validateVapidKeys(vapid: VapidKeys | null | undefined): {
  valid: boolean;
  reason?: string;
} {
  if (!vapid || !vapid.publicKey || !vapid.privateKey || !vapid.subject) {
    return { valid: false, reason: "Missing VAPID configuration." };
  }
  const subject = vapid.subject.trim();
  if (!subject.startsWith("mailto:") && !subject.startsWith("https://")) {
    return { valid: false, reason: "Invalid VAPID subject." };
  }
  const pubLen = decodeBase64UrlLength(vapid.publicKey.trim());
  if (pubLen !== 65) {
    return { valid: false, reason: "Invalid VAPID public key." };
  }
  const privLen = decodeBase64UrlLength(vapid.privateKey.trim());
  if (privLen !== 32) {
    return { valid: false, reason: "Invalid VAPID private key." };
  }
  return { valid: true };
}

export function isTransientPushStatus(status: number): boolean {
  // Only 429 and 503 explicitly indicate the push service rejected the request before accepting delivery.
  return status === 429 || status === 503;
}

export function isAmbiguousPushStatus(status: number): boolean {
  // 408/500/502/504 may occur after the push service already accepted the message.
  return status === 408 || status === 500 || status === 502 || status === 504;
}

export function getServerVapidKeys(): VapidKeys | null {
  const cfg = getServerConfig();
  if (!cfg.vapidPublicKey || !cfg.vapidPrivateKey || !cfg.vapidSubject) {
    return null;
  }
  const candidate: VapidKeys = {
    publicKey: cfg.vapidPublicKey,
    privateKey: cfg.vapidPrivateKey,
    subject: cfg.vapidSubject,
  };
  if (!validateVapidKeys(candidate).valid) {
    return null;
  }
  return candidate;
}

/**
 * Cloudflare Worker compatible Web Push delivery adapter using Web Crypto (RFC 8291 + RFC 8292).
 *
 * Security invariants:
 * - Re-validates push endpoint against SSRF/host allowlist before every send.
 * - Uses `redirect: "manual"` and rejects 3xx responses to prevent redirect-based SSRF.
 * - Never logs subscription keys, endpoints, or VAPID private keys.
 */
export async function sendWebPushNotification(params: {
  subscription: PushSubscription;
  payload: DiscreetPushPayload;
  vapidKeys?: VapidKeys | null;
  fetchImpl?: FetchLike;
}): Promise<WebPushSendResult> {
  const endpointCheck = validatePushEndpointUrl(params.subscription.endpoint);
  if (!endpointCheck.valid) {
    return {
      ok: false,
      status: 400,
      expired: false,
      error: endpointCheck.reason || "Invalid push endpoint.",
    };
  }

  const vapid = params.vapidKeys ?? getServerVapidKeys();
  const vapidCheck = validateVapidKeys(vapid);
  if (!vapid || !vapidCheck.valid) {
    return {
      ok: false,
      status: 503,
      expired: false,
      retryable: false,
      error: vapidCheck.reason || "Web Push VAPID credentials are not configured.",
    };
  }

  try {
    const built = await buildPushPayload(
      {
        data: JSON.stringify(params.payload),
        options: {
          ttl: 3600,
          urgency: "normal",
          topic: params.payload.tag,
        },
      },
      params.subscription,
      vapid,
    );

    const doFetch = params.fetchImpl ?? fetch;
    const response = await doFetch(params.subscription.endpoint, {
      method: "POST",
      headers: built.headers,
      body: built.body as BodyInit,
      redirect: "manual",
    });

    if (response.status >= 200 && response.status < 300) {
      return { ok: true, status: response.status, expired: false };
    }

    if (response.status === 404 || response.status === 410) {
      return {
        ok: false,
        status: response.status,
        expired: true,
        error: "Push subscription expired.",
      };
    }

    if (response.status >= 300 && response.status < 400) {
      return {
        ok: false,
        status: response.status,
        expired: false,
        retryable: false,
        error: "Push endpoint redirect rejected.",
      };
    }

    const retryable = isTransientPushStatus(response.status);
    const ambiguous = isAmbiguousPushStatus(response.status);
    return {
      ok: false,
      status: response.status,
      expired: false,
      retryable,
      ambiguous,
      error: ambiguous
        ? `Push delivery outcome is ambiguous (HTTP ${response.status}); not retrying to avoid duplicates.`
        : `Push delivery failed with HTTP ${response.status}.`,
    };
  } catch {
    return {
      ok: false,
      status: 502,
      expired: false,
      retryable: false,
      ambiguous: true,
      error: "Unable to confirm push delivery outcome due to network error.",
    };
  }
}
