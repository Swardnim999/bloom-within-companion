import { buildPushPayload, type PushSubscription, type VapidKeys } from "@block65/webcrypto-web-push";
import { getServerConfig } from "@/lib/config.server";
import { validatePushEndpointUrl } from "./security";
import type { DiscreetPushPayload } from "./types";

export interface WebPushSendResult {
  ok: boolean;
  status: number;
  expired: boolean;
  error?: string;
}

export type FetchLike = typeof fetch;

export function getServerVapidKeys(): VapidKeys | null {
  const cfg = getServerConfig();
  if (!cfg.vapidPublicKey || !cfg.vapidPrivateKey || !cfg.vapidSubject) {
    return null;
  }
  return {
    publicKey: cfg.vapidPublicKey,
    privateKey: cfg.vapidPrivateKey,
    subject: cfg.vapidSubject,
  };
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
  if (!vapid) {
    return {
      ok: false,
      status: 503,
      expired: false,
      error: "Web Push VAPID credentials are not configured.",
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
        error: "Push endpoint redirect rejected.",
      };
    }

    return {
      ok: false,
      status: response.status,
      expired: false,
      error: `Push delivery failed with HTTP ${response.status}.`,
    };
  } catch {
    return {
      ok: false,
      status: 502,
      expired: false,
      error: "Unable to reach push service.",
    };
  }
}
