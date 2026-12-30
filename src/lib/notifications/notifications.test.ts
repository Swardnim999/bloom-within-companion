import { describe, it, expect } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import { NOTIFICATION_CATALOG, selectNotificationTemplate } from "./catalog";
import {
  evaluateNotificationDecision,
  MAX_DAILY_REMINDERS,
  MIN_SPACING_MINUTES,
  resolveLocalTimeParts,
} from "./decision-engine";
import {
  buildDiscreetPushPayload,
  sanitizeNotificationRoute,
  validatePushEndpointUrl,
  validatePushSubscriptionKeys,
} from "./security";
import { getServerConfig, normalizeEnvValue, parseNotificationCanaryAllowlist } from "@/lib/config.server";
import { registerPushSubscriptionForUser } from "@/lib/api/notifications.functions";
import {
  ALLOWED_NOTIFICATION_ROUTES,
  NOTIFICATION_CATEGORIES,
} from "./types";
import { sendWebPushNotification, validateVapidKeys } from "./web-push.server";
import { claimAndDispatchToUserDevices } from "./delivery-coordinator.server";
import { runScheduledNotificationBatch } from "./scheduler.server";
import {
  clearCachedGentleRemindersSnapshot,
  getCachedGentleRemindersSnapshot,
  LOADING_REMINDERS_SNAPSHOT,
  readGentleRemindersStatus,
  resolveGentleRemindersSnapshot,
  setCachedGentleRemindersSnapshot,
} from "./client";

function toBase64Url(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function createDisposableWebPushKeys() {
  const vapidPair = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  );
  const vapidPubRaw = new Uint8Array(await crypto.subtle.exportKey("raw", vapidPair.publicKey));
  const vapidPrivJwk = await crypto.subtle.exportKey("jwk", vapidPair.privateKey);

  const subPair = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveBits"],
  );
  const p256dhRaw = new Uint8Array(await crypto.subtle.exportKey("raw", subPair.publicKey));
  const authRaw = crypto.getRandomValues(new Uint8Array(16));

  return {
    vapidKeys: {
      subject: "mailto:test@bloom-within.example",
      publicKey: toBase64Url(vapidPubRaw),
      privateKey: vapidPrivJwk.d!,
    },
    subscription: {
      endpoint: "https://fcm.googleapis.com/fcm/send/test-device-token-123",
      expirationTime: null,
      keys: {
        p256dh: toBase64Url(p256dhRaw),
        auth: toBase64Url(authRaw),
      },
    },
  };
}

describe("Intelligent Wellness Notifications — Phase 1", () => {
  describe("1. Curated Message Catalog & Discreet Lock-Screen Copy", () => {
    it("covers all 8 required notification categories with valid same-origin routes", () => {
      for (const cat of NOTIFICATION_CATEGORIES) {
        const items = NOTIFICATION_CATALOG.filter((t) => t.category === cat);
        expect(items.length).toBeGreaterThanOrEqual(3);
        for (const item of items) {
          expect(ALLOWED_NOTIFICATION_ROUTES).toContain(item.route);
        }
      }
    });

    it("keeps all cycle notifications generic and routed to /cycle without medical/sensitive terms", () => {
      const cycleItems = NOTIFICATION_CATALOG.filter((t) => t.category === "cycle_awareness");
      expect(cycleItems.length).toBeGreaterThan(0);
      for (const item of cycleItems) {
        expect(item.route).toBe("/cycle");
        const lower = `${item.title} ${item.body}`.toLowerCase();
        expect(lower).not.toContain("period started");
        expect(lower).not.toContain("fertile");
        expect(lower).not.toContain("ovulation");
        expect(lower).not.toContain("symptom");
      }
    });

    it("avoids compulsory hydration amounts, guilt language, and PII across entire catalog", () => {
      for (const item of NOTIFICATION_CATALOG) {
        const lower = `${item.title} ${item.body}`.toLowerCase();
        expect(lower).not.toContain("8 glasses");
        expect(lower).not.toContain("streak");
        expect(lower).not.toContain("forgot");
        expect(lower).not.toContain("missed");
        expect(lower).not.toContain("diagnos");
      }
    });

    it("rotates templates when recentMessageIds are provided", () => {
      const first = selectNotificationTemplate("hydration", "2026-12-18");
      const second = selectNotificationTemplate("hydration", "2026-12-18", [first.id]);
      expect(second.id).not.toBe(first.id);
    });
  });

  describe("2. Deterministic Decision Engine", () => {
    const emptyActivity = {
      todayWaterGlasses: 0,
      hasLoggedMoodToday: false,
      hasLoggedJournalToday: false,
      hasLoggedCycleOrSymptomsToday: false,
      hasCompletedMoveToday: false,
      hasPlannedNourishToday: false,
    };

    it("suppresses when disabled or missing active subscription", () => {
      const now = new Date("2026-12-18T10:00:00Z");
      const disabled = evaluateNotificationDecision({
        now,
        timeZone: "UTC",
        gentleRemindersEnabled: false,
        hasActiveSubscription: true,
        profile: null,
        activity: emptyActivity,
        deliveriesToday: [],
      });
      expect(disabled).toEqual({ action: "suppress", localDate: "2026-12-18", reason: "disabled" });

      const noSub = evaluateNotificationDecision({
        now,
        timeZone: "UTC",
        gentleRemindersEnabled: true,
        hasActiveSubscription: false,
        profile: null,
        activity: emptyActivity,
        deliveriesToday: [],
      });
      expect(noSub).toEqual({ action: "suppress", localDate: "2026-12-18", reason: "no_subscription" });
    });

    it("enforces quiet hours (21:30–08:00) in the user's local timezone including midnight rollover", () => {
      // 16:01Z = 21:31 in Asia/Kolkata (+05:30) -> inside quiet hours
      const kolkataQuiet = evaluateNotificationDecision({
        now: new Date("2026-12-18T16:01:00Z"),
        timeZone: "Asia/Kolkata",
        gentleRemindersEnabled: true,
        hasActiveSubscription: true,
        profile: null,
        activity: emptyActivity,
        deliveriesToday: [],
      });
      expect(kolkataQuiet).toEqual({
        action: "suppress",
        localDate: "2026-12-18",
        reason: "quiet_hours",
      });

      // 02:30Z = 08:00 in Asia/Kolkata -> active window opens
      const kolkataMorning = evaluateNotificationDecision({
        now: new Date("2026-12-18T02:30:00Z"),
        timeZone: "Asia/Kolkata",
        gentleRemindersEnabled: true,
        hasActiveSubscription: true,
        profile: null,
        activity: emptyActivity,
        deliveriesToday: [],
      });
      expect(kolkataMorning.action).toBe("send");
      expect(kolkataMorning.localDate).toBe("2026-12-18");

      // Local midnight rollover: 19:00Z = 00:30 next day in Asia/Kolkata
      const parts = resolveLocalTimeParts(new Date("2026-12-18T19:00:00Z"), "Asia/Kolkata");
      expect(parts.localDate).toBe("2026-12-19");
      expect(parts.hour).toBe(0);
    });

    it("handles DST transitions cleanly in America/New_York", () => {
      // March 8, 2026 13:00Z = 09:00 EDT (post spring-forward)
      const spring = resolveLocalTimeParts(new Date("2026-03-08T13:00:00Z"), "America/New_York");
      expect(spring.localDate).toBe("2026-03-08");
      expect(spring.hour).toBe(9);
    });

    it("enforces minimum 90-minute spacing and daily cap of 5", () => {
      const now = new Date("2026-12-18T14:00:00Z");
      const tooSoon = evaluateNotificationDecision({
        now,
        timeZone: "UTC",
        gentleRemindersEnabled: true,
        hasActiveSubscription: true,
        profile: null,
        activity: emptyActivity,
        deliveriesToday: [
          {
            localDate: "2026-12-18",
            category: "morning_checkin",
            sentAt: new Date(now.getTime() - (MIN_SPACING_MINUTES - 5) * 60_000),
            status: "sent",
          },
        ],
      });
      expect(tooSoon).toEqual({
        action: "suppress",
        localDate: "2026-12-18",
        reason: "min_spacing",
      });

      const fiveDeliveries = Array.from({ length: MAX_DAILY_REMINDERS }, (_, idx) => ({
        localDate: "2026-12-18",
        category: NOTIFICATION_CATEGORIES[idx],
        sentAt: new Date("2026-12-18T08:00:00Z"),
        status: "sent" as const,
      }));
      const capped = evaluateNotificationDecision({
        now: new Date("2026-12-18T18:00:00Z"),
        timeZone: "UTC",
        gentleRemindersEnabled: true,
        hasActiveSubscription: true,
        profile: null,
        activity: emptyActivity,
        deliveriesToday: fiveDeliveries,
      });
      expect(capped).toEqual({
        action: "suppress",
        localDate: "2026-12-18",
        reason: "daily_cap_reached",
      });
    });

    it("prioritizes timely cycle awareness and suppresses completed activities", () => {
      const decision = evaluateNotificationDecision({
        now: new Date("2026-12-18T10:00:00Z"),
        timeZone: "UTC",
        gentleRemindersEnabled: true,
        hasActiveSubscription: true,
        profile: {
          name: "Aria",
          lastPeriod: new Date(2026, 11, 18), // Period day 1 on 2026-12-18
          cycleLength: "28 days",
          periodLength: "4–5 days",
          goals: [],
        },
        activity: emptyActivity,
        deliveriesToday: [],
      });
      expect(decision.action).toBe("send");
      if (decision.action === "send") {
        expect(decision.category).toBe("cycle_awareness");
        expect(decision.template.route).toBe("/cycle");
      }

      // Suppresses morning & hydration & nourish if user already completed them
      const afternoonSuppressed = evaluateNotificationDecision({
        now: new Date("2026-12-18T13:00:00Z"),
        timeZone: "UTC",
        gentleRemindersEnabled: true,
        hasActiveSubscription: true,
        profile: null,
        activity: {
          todayWaterGlasses: 5,
          hasLoggedMoodToday: true,
          hasLoggedJournalToday: true,
          hasLoggedCycleOrSymptomsToday: true,
          hasCompletedMoveToday: true,
          hasPlannedNourishToday: true,
        },
        deliveriesToday: [],
      });
      expect(afternoonSuppressed).toEqual({
        action: "suppress",
        localDate: "2026-12-18",
        reason: "nothing_relevant",
      });
    });
  });

  describe("3. Security, SSRF Prevention & Discreet Payloads", () => {
    it("accepts standard HTTPS push providers and blocks arbitrary/internal SSRF targets", () => {
      expect(
        validatePushEndpointUrl("https://fcm.googleapis.com/fcm/send/abc").valid,
      ).toBe(true);
      expect(
        validatePushEndpointUrl("https://updates.push.services.mozilla.com/wpush/v2/abc").valid,
      ).toBe(true);
      expect(
        validatePushEndpointUrl("https://web.push.apple.com/Q123").valid,
      ).toBe(true);
      expect(
        validatePushEndpointUrl("https://wns2-bl2p.notify.windows.com/w/?token=123").valid,
      ).toBe(true);

      // SSRF & unsafe targets
      expect(validatePushEndpointUrl("http://fcm.googleapis.com/fcm/send/abc").valid).toBe(false);
      expect(validatePushEndpointUrl("https://127.0.0.1:8080/hook").valid).toBe(false);
      expect(validatePushEndpointUrl("https://169.254.169.254/latest/meta-data").valid).toBe(false);
      expect(validatePushEndpointUrl("https://localhost/push").valid).toBe(false);
      expect(validatePushEndpointUrl("https://evil.example.com/steal").valid).toBe(false);
      expect(
        validatePushEndpointUrl("https://user:pass@fcm.googleapis.com/fcm/send/abc").valid,
      ).toBe(false);
      expect(
        validatePushEndpointUrl("https://fcm.googleapis.com:8443/fcm/send/abc").valid,
      ).toBe(false);
    });

    it("validates p256dh/auth key byte lengths and sanitizes notification routes", async () => {
      const { subscription } = await createDisposableWebPushKeys();
      expect(validatePushSubscriptionKeys(subscription.keys).valid).toBe(true);
      expect(
        validatePushSubscriptionKeys({ p256dh: "short", auth: subscription.keys.auth }).valid,
      ).toBe(false);

      expect(sanitizeNotificationRoute("/cycle")).toBe("/cycle");
      expect(sanitizeNotificationRoute("https://evil.com")).toBe("/dashboard");
      expect(sanitizeNotificationRoute("/sign-in")).toBe("/dashboard");

      const payload = buildDiscreetPushPayload(NOTIFICATION_CATALOG[0], "2026-12-18");
      expect(payload.route).toBe("/dashboard");
      expect(payload.tag).toBe("bloom-morning_checkin-2026-12-18");
    });
  });

  describe("4. Cloudflare WebCrypto Adapter & Multi-Device Delivery Coordinator", () => {
    it("encrypts payload (RFC 8291), signs VAPID JWT (RFC 8292), and handles 201 / 410 / 302", async () => {
      const { vapidKeys, subscription } = await createDisposableWebPushKeys();
      const payload = buildDiscreetPushPayload(NOTIFICATION_CATALOG[0], "2026-12-18");

      let capturedInit: RequestInit | undefined;
      const okRes = await sendWebPushNotification({
        subscription,
        payload,
        vapidKeys,
        fetchImpl: (async (_url, init) => {
          capturedInit = init;
          return new Response(null, { status: 201 });
        }) as typeof fetch,
      });

      expect(okRes).toEqual({ ok: true, status: 201, expired: false });
      expect(capturedInit?.redirect).toBe("manual");
      const headers = capturedInit?.headers as Record<string, string>;
      expect(headers["content-encoding"] || headers["Content-Encoding"]).toBe("aes128gcm");
      expect(headers.authorization || headers.Authorization).toContain("vapid t=");

      // Expired 410 Gone
      const goneRes = await sendWebPushNotification({
        subscription,
        payload,
        vapidKeys,
        fetchImpl: (async () => new Response(null, { status: 410 })) as typeof fetch,
      });
      expect(goneRes.ok).toBe(false);
      expect(goneRes.expired).toBe(true);
      expect(goneRes.status).toBe(410);

      // Redirect 302 rejected
      const redirRes = await sendWebPushNotification({
        subscription,
        payload,
        vapidKeys,
        fetchImpl: (async () => new Response(null, { status: 302 })) as typeof fetch,
      });
      expect(redirRes.ok).toBe(false);
      expect(redirRes.error).toContain("redirect");
    });

    it("deduplicates claims across retries, fans out across user devices, and expires 410 endpoints", async () => {
      const { vapidKeys, subscription } = await createDisposableWebPushKeys();
      const payload = buildDiscreetPushPayload(NOTIFICATION_CATALOG[0], "2026-12-18");

      const claimedKeys = new Set<string>();
      const updatedStatuses: Array<{ id: string; status?: string }> = [];
      const deliveryUpdates: Array<Record<string, unknown>> = [];

      const mockSupabase = {
        from(table: string) {
          if (table === "notification_deliveries") {
            return {
              insert(row: { user_id: string; dedup_key: string }) {
                const composite = `${row.user_id}:${row.dedup_key}`;
                return {
                  select() {
                    return {
                      async single() {
                        if (claimedKeys.has(composite)) {
                          return { data: null, error: { code: "23505" } };
                        }
                        claimedKeys.add(composite);
                        return { data: { id: "deliv-1" }, error: null };
                      },
                    };
                  },
                };
              },
              update(vals: Record<string, unknown>) {
                deliveryUpdates.push(vals);
                return {
                  eq() {
                    return {
                      async eq() {
                        return { error: null };
                      },
                    };
                  },
                };
              },
            };
          }
          if (table === "push_subscriptions") {
            return {
              update(vals: { status?: string }) {
                return {
                  eq(col: string, val: string) {
                    if (col === "id") updatedStatuses.push({ id: val, status: vals.status });
                    return {
                      async eq() {
                        return { error: null };
                      },
                    };
                  },
                };
              },
            };
          }
          throw new Error(`Unexpected table ${table}`);
        },
      };

      const subs = [
        {
          id: "sub-phone",
          user_id: "user-1",
          endpoint: "https://fcm.googleapis.com/fcm/send/phone",
          p256dh: subscription.keys.p256dh,
          auth: subscription.keys.auth,
          status: "active",
        },
        {
          id: "sub-desktop",
          user_id: "user-1",
          endpoint: "https://fcm.googleapis.com/fcm/send/expired-desktop",
          p256dh: subscription.keys.p256dh,
          auth: subscription.keys.auth,
          status: "active",
        },
      ];

      const fetchImpl = (async (url: string | URL | Request) => {
        const s = String(url);
        if (s.endsWith("expired-desktop")) {
          return new Response(null, { status: 410 });
        }
        return new Response(null, { status: 201 });
      }) as typeof fetch;

      const first = await claimAndDispatchToUserDevices({
        canaryMode: false,
        supabase: mockSupabase as never,
        userId: "user-1",
        localDate: "2026-12-18",
        category: "morning_checkin",
        dedupKey: "2026-12-18:morning_checkin",
        payload,
        subscriptions: subs,
        vapidKeys,
        fetchImpl,
      });

      expect(first.claimed).toBe(true);
      expect(first.sentCount).toBe(1);
      expect(first.expiredIds).toEqual(["sub-desktop"]);
      expect(updatedStatuses).toEqual([{ id: "sub-desktop", status: "expired" }]);
      expect(deliveryUpdates[0]?.status).toBe("sent");

      // Duplicate claim for same dedupKey is blocked
      const duplicate = await claimAndDispatchToUserDevices({
        canaryMode: false,
        supabase: mockSupabase as never,
        userId: "user-1",
        localDate: "2026-12-18",
        category: "morning_checkin",
        dedupKey: "2026-12-18:morning_checkin",
        payload,
        subscriptions: subs,
        vapidKeys,
        fetchImpl,
      });
      expect(duplicate.claimed).toBe(false);
      expect(duplicate.reason).toBe("duplicate_claim");
    });
  });

  describe("5. Device State Resolution & Push-Only Service Worker Boundaries", () => {
    it("never reports enabled when unsupported, denied, unsubscribed, or unconfigured", () => {
      expect(
        resolveGentleRemindersSnapshot({
          supported: false,
          vapidConfigured: true,
          permission: "unsupported",
          hasLocalSubscription: false,
          serverEnabled: true,
        }).enabled,
      ).toBe(false);

      expect(
        resolveGentleRemindersSnapshot({
          supported: true,
          vapidConfigured: true,
          permission: "denied",
          hasLocalSubscription: true,
          serverEnabled: true,
        }).enabled,
      ).toBe(false);

      expect(
        resolveGentleRemindersSnapshot({
          supported: true,
          vapidConfigured: true,
          permission: "granted",
          hasLocalSubscription: false,
          serverEnabled: true,
        }).enabled,
      ).toBe(false);

      expect(
        resolveGentleRemindersSnapshot({
          supported: true,
          vapidConfigured: true,
          permission: "granted",
          hasLocalSubscription: true,
          serverEnabled: true,
        }).enabled,
      ).toBe(true);
    });

    it("limits public/sw.js to push + static /offline.html fallback with zero dynamic response caching", () => {
      const swPath = path.resolve(process.cwd(), "public/sw.js");
      const swSource = fs.readFileSync(swPath, "utf8");

      expect(swSource).toContain('addEventListener("push"');
      expect(swSource).toContain('addEventListener("notificationclick"');
      expect(swSource).toContain("ALLOWED_ROUTES");
      expect(swSource).toContain('const OFFLINE_FALLBACK_URL = "/offline.html";');
      expect(swSource).toContain('event.request.mode !== "navigate"');
      expect(swSource).not.toContain("cache.put(event.request");
      expect(swSource).toContain('redirect: "follow"');
      expect(swSource).not.toContain("supabase");
      expect(swSource).not.toContain("localStorage");
    });
  });

  describe("6. Phase 1 Security Audit — Ledger Isolation, Shared-Device Endpoint Claim & Production Guards", () => {
    it("restricts notification_deliveries writes to service_role and enforces single active endpoint owner in SQL migration", () => {
      const sqlPath = path.resolve(
        process.cwd(),
        "supabase/migrations/20261218000000_gentle_reminders_push.sql",
      );
      const sql = fs.readFileSync(sqlPath, "utf8");

      expect(sql).toContain("uq_push_subscriptions_active_endpoint");
      expect(sql).toContain("WHERE status = 'active'");
      expect(sql).toContain("REVOKE INSERT, UPDATE, DELETE ON public.push_subscriptions FROM authenticated");
      expect(sql).toContain("GRANT SELECT ON public.push_subscriptions TO authenticated");
      expect(sql).toContain("claim_push_subscription");
      expect(sql).toContain("pg_advisory_xact_lock");
      expect(sql).toContain("REVOKE INSERT, UPDATE, DELETE ON public.notification_deliveries FROM authenticated");
      expect(sql).toContain("GRANT SELECT ON public.notification_deliveries TO authenticated");
      expect(sql).toContain("GRANT SELECT, INSERT, UPDATE, DELETE ON public.notification_deliveries TO service_role");
      expect(sql).not.toContain("GRANT SELECT, INSERT, UPDATE, DELETE ON public.notification_deliveries TO authenticated");
    });

    it("claims push endpoint atomically via claim_push_subscription RPC when available", async () => {
      const { subscription } = await createDisposableWebPushKeys();
      const rpcCalls: Array<{ fn: string; args: Record<string, unknown> }> = [];
      const mockAdminWithRpc = {
        from() {
          throw new Error("Should not fall back to non-atomic from() when rpc is available");
        },
        async rpc(fn: string, args: Record<string, unknown>) {
          rpcCalls.push({ fn, args });
          return { error: null };
        },
      };

      const res = await registerPushSubscriptionForUser({
        supabase: {
          from() {
            throw new Error("Should not call user-scoped from() when claim_push_subscription RPC is used");
          },
        },
        adminSupabase: mockAdminWithRpc,
        userId: "user-b",
        endpoint: subscription.endpoint,
        keys: subscription.keys,
        deviceLabel: "Android browser",
        timezone: "Asia/Kolkata",
      });

      expect(res.ok).toBe(true);
      expect(rpcCalls.length).toBe(1);
      expect(rpcCalls[0]?.fn).toBe("claim_push_subscription");
      expect(rpcCalls[0]?.args.p_user_id).toBe("user-b");
      expect(rpcCalls[0]?.args.p_endpoint).toBe(subscription.endpoint);
    });

    it("revokes another user's active subscription on the same endpoint when registering on a shared device", async () => {
      const { subscription } = await createDisposableWebPushKeys();
      const rows = [
        {
          user_id: "user-a",
          endpoint: subscription.endpoint,
          p256dh: subscription.keys.p256dh,
          auth: subscription.keys.auth,
          status: "active",
        },
      ];

      const mockAdminSupabase = {
        from(table: string) {
          expect(table).toBe("push_subscriptions");
          return {
            async upsert(payload: { user_id: string; endpoint: string; p256dh: string; auth: string; status: string }) {
              const existing = rows.find((r) => r.user_id === payload.user_id && r.endpoint === payload.endpoint);
              if (existing) {
                existing.status = payload.status;
              } else {
                rows.push({
                  user_id: payload.user_id,
                  endpoint: payload.endpoint,
                  p256dh: payload.p256dh,
                  auth: payload.auth,
                  status: payload.status,
                });
              }
              return { error: null };
            },
            update(values: { status: string }) {
              return {
                eq(col1: string, val1: string) {
                  return {
                    neq(col2: string, val2: string) {
                      return {
                        async eq(col3: string, val3: string) {
                          for (const r of rows) {
                            if (r[col1 as "endpoint"] === val1 && r[col2 as "user_id"] !== val2 && r[col3 as "status"] === val3) {
                              r.status = values.status;
                            }
                          }
                          return { error: null };
                        },
                      };
                    },
                  };
                },
              };
            },
          };
        },
      };

      const mockUserSupabase = {
        from(table: string) {
          if (table === "notification_preferences") {
            return {
              async upsert() {
                return { error: null };
              },
            };
          }
          if (table === "push_subscriptions") {
            return {
              async upsert(payload: { user_id: string; endpoint: string; p256dh: string; auth: string; status: string }) {
                const existing = rows.find((r) => r.user_id === payload.user_id && r.endpoint === payload.endpoint);
                if (existing) {
                  existing.status = payload.status;
                } else {
                  rows.push({
                    user_id: payload.user_id,
                    endpoint: payload.endpoint,
                    p256dh: payload.p256dh,
                    auth: payload.auth,
                    status: payload.status,
                  });
                }
                return { error: null };
              },
            };
          }
          throw new Error(`Unexpected table ${table}`);
        },
      };

      await registerPushSubscriptionForUser({
        supabase: mockUserSupabase,
        adminSupabase: mockAdminSupabase,
        userId: "user-b",
        endpoint: subscription.endpoint,
        keys: subscription.keys,
        timezone: "Asia/Kolkata",
      });

      const activeOwners = rows.filter((r) => r.status === "active").map((r) => r.user_id);
      expect(activeOwners).toEqual(["user-b"]);
      expect(rows.find((r) => r.user_id === "user-a")?.status).toBe("revoked");
    });

    it("rejects 3xx redirect responses from push endpoints and keeps Phase 2 scheduling disabled by default", async () => {
      const { vapidKeys, subscription } = await createDisposableWebPushKeys();
      const payload = buildDiscreetPushPayload(selectNotificationTemplate("morning_checkin", "2026-12-18"), "2026-12-18");

      const redirectRes = await sendWebPushNotification({
        subscription,
        payload,
        vapidKeys,
        fetchImpl: (async (_url, init) => {
          expect(init?.redirect).toBe("manual");
          return new Response(null, { status: 302, headers: { location: "https://internal.example.test" } });
        }) as typeof fetch,
      });

      expect(redirectRes.ok).toBe(false);
      expect(redirectRes.status).toBe(302);
      expect(redirectRes.error).toContain("redirect");

      const cfg = getServerConfig();
      expect(cfg.enableScheduledNotifications).toBe(false);
    });
  });

  describe("7. Phase 2 — Automated Scheduled Dispatcher, Bounded Retries & Concurrency", () => {
    it("remains disabled by default and skips cleanly when VAPID configuration is missing or invalid", async () => {
      const disabledResult = await runScheduledNotificationBatch();
      expect(disabledResult.enabled).toBe(false);
      expect(disabledResult.skipped).toBe(true);
      expect(disabledResult.reason).toBe("scheduled_notifications_disabled");
      expect(disabledResult.processedUsers).toBe(0);

      expect(validateVapidKeys(null).valid).toBe(false);
      expect(
        validateVapidKeys({ publicKey: "short", privateKey: "short", subject: "http://bad" }).valid,
      ).toBe(false);

      const missingVapidResult = await runScheduledNotificationBatch({
        canaryMode: false,
        enableScheduledNotifications: true,
        vapidKeys: null,
      });
      expect(missingVapidResult.enabled).toBe(true);
      expect(missingVapidResult.skipped).toBe(true);
      expect(missingVapidResult.reason).toBe("invalid_vapid_config");
    });

    it("enforces atomic cross-category spacing and daily ceilings across concurrent claims", async () => {
      const { vapidKeys, subscription } = await createDisposableWebPushKeys();
      const claims: Array<{ userId: string; localDate: string; category: string }> = [];
      let lockBusy = false;

      // Simulate claim_notification_delivery RPC with serialization + 90-min spacing + 5/day cap
      const mockSupabase = {
        async rpc(fn: string, args: Record<string, unknown>) {
          expect(fn).toBe("claim_notification_delivery");
          while (lockBusy) {
            await Promise.resolve();
          }
          lockBusy = true;
          try {
            const userId = String(args.p_user_id);
            const localDate = String(args.p_local_date);
            const category = String(args.p_category);
            const maxDaily = Number(args.p_max_daily);

            const sameDay = claims.filter((c) => c.userId === userId && c.localDate === localDate);
            if (sameDay.length >= maxDaily) {
              return { data: [{ claimed: false, delivery_id: null, reason: "daily_cap_reached" }], error: null };
            }
            if (sameDay.length > 0) {
              // Concurrent claim within the same 90-minute window for a different category
              return { data: [{ claimed: false, delivery_id: null, reason: "min_spacing" }], error: null };
            }
            claims.push({ userId, localDate, category });
            return { data: [{ claimed: true, delivery_id: `del-${claims.length}`, reason: "claimed" }], error: null };
          } finally {
            lockBusy = false;
          }
        },
        from() {
          return {
            update() {
              return {
                eq() {
                  return {
                    async eq() {
                      return { error: null };
                    },
                  };
                },
              };
            },
          };
        },
      };

      const subs = [
        {
          id: "sub-1",
          user_id: "user-concurrent",
          endpoint: subscription.endpoint,
          p256dh: subscription.keys.p256dh,
          auth: subscription.keys.auth,
          status: "active",
        },
      ];

      const fetchImpl = (async () => new Response(null, { status: 201 })) as typeof fetch;

      const [r1, r2] = await Promise.all([
        claimAndDispatchToUserDevices({
          canaryMode: false,
          supabase: mockSupabase as never,
          userId: "user-concurrent",
          localDate: "2026-12-18",
          category: "morning_checkin",
          dedupKey: "2026-12-18:morning_checkin",
          payload: buildDiscreetPushPayload(selectNotificationTemplate("morning_checkin", "2026-12-18"), "2026-12-18"),
          subscriptions: subs,
          vapidKeys,
          fetchImpl,
        }),
        claimAndDispatchToUserDevices({
          canaryMode: false,
          supabase: mockSupabase as never,
          userId: "user-concurrent",
          localDate: "2026-12-18",
          category: "hydration",
          dedupKey: "2026-12-18:hydration",
          payload: buildDiscreetPushPayload(selectNotificationTemplate("hydration", "2026-12-18"), "2026-12-18"),
          subscriptions: subs,
          vapidKeys,
          fetchImpl,
        }),
      ]);

      expect([r1.claimed, r2.claimed].filter(Boolean).length).toBe(1);
      expect([r1.reason, r2.reason]).toContain("min_spacing");
    });

    it("rechecks consent and subscription ownership before send, and retries transient failures with a bounded cap", async () => {
      const { vapidKeys, subscription } = await createDisposableWebPushKeys();
      const subs = [
        {
          id: "sub-ok",
          user_id: "user-retry",
          endpoint: "https://fcm.googleapis.com/fcm/send/ok-device",
          p256dh: subscription.keys.p256dh,
          auth: subscription.keys.auth,
          status: "active",
        },
        {
          id: "sub-flaky",
          user_id: "user-retry",
          endpoint: "https://fcm.googleapis.com/fcm/send/flaky-device",
          p256dh: subscription.keys.p256dh,
          auth: subscription.keys.auth,
          status: "active",
        },
      ];

      const deliveryUpdates: Array<{ status?: string }> = [];
      const mockSupabase = {
        from(table: string) {
          if (table === "notification_deliveries") {
            return {
              insert() {
                return {
                  select() {
                    return {
                      async single() {
                        return { data: { id: "del-retry-1" }, error: null };
                      },
                    };
                  },
                };
              },
              update(values: { status?: string }) {
                deliveryUpdates.push(values);
                return {
                  eq() {
                    return {
                      async eq() {
                        return { error: null };
                      },
                    };
                  },
                };
              },
            };
          }
          return {
            update() {
              return {
                eq() {
                  return {
                    async eq() {
                      return { error: null };
                    },
                  };
                },
              };
            },
          };
        },
      };

      // Opt-out immediately before send aborts without any network fetch
      let fetchCalls = 0;
      const optedOutResult = await claimAndDispatchToUserDevices({
        canaryMode: false,
        supabase: mockSupabase as never,
        userId: "user-retry",
        localDate: "2026-12-18",
        category: "hydration",
        dedupKey: "2026-12-18:hydration:optout",
        payload: buildDiscreetPushPayload(selectNotificationTemplate("hydration", "2026-12-18"), "2026-12-18"),
        subscriptions: subs,
        vapidKeys,
        recheckBeforeSend: async () => ({ enabled: false, activeSubscriptionIds: new Set(["sub-ok"]) }),
        fetchImpl: (async () => {
          fetchCalls += 1;
          return new Response(null, { status: 201 });
        }) as typeof fetch,
      });
      expect(optedOutResult.sentCount).toBe(0);
      expect(optedOutResult.reason).toBe("opted_out_before_send");
      expect(fetchCalls).toBe(0);
      expect(deliveryUpdates[0]?.status).toBe("suppressed");

      // Transient 503 on flaky-device retries and succeeds without duplicating ok-device
      const callsByEndpoint: Record<string, number> = {};
      const retryResult = await claimAndDispatchToUserDevices({
        canaryMode: false,
        supabase: mockSupabase as never,
        userId: "user-retry",
        localDate: "2026-12-18",
        category: "hydration",
        dedupKey: "2026-12-18:hydration:retry",
        payload: buildDiscreetPushPayload(selectNotificationTemplate("hydration", "2026-12-18"), "2026-12-18"),
        subscriptions: subs,
        vapidKeys,
        maxRetries: 2,
        retryDelaysMs: [1, 1],
        sleepImpl: async () => {},
        recheckBeforeSend: async () => ({
          enabled: true,
          activeSubscriptionIds: new Set(["sub-ok", "sub-flaky"]),
        }),
        fetchImpl: (async (url) => {
          const s = String(url);
          callsByEndpoint[s] = (callsByEndpoint[s] ?? 0) + 1;
          if (s.endsWith("flaky-device") && callsByEndpoint[s] === 1) {
            return new Response(null, { status: 503 });
          }
          return new Response(null, { status: 201 });
        }) as typeof fetch,
      });
      expect(retryResult.sentCount).toBe(2);
      expect(callsByEndpoint["https://fcm.googleapis.com/fcm/send/ok-device"]).toBe(1);
      expect(callsByEndpoint["https://fcm.googleapis.com/fcm/send/flaky-device"]).toBe(2);

      // Persistent 503 stops after bounded maxRetries=2 (3 total attempts)
      let persistentAttempts = 0;
      const boundedFail = await claimAndDispatchToUserDevices({
        canaryMode: false,
        supabase: mockSupabase as never,
        userId: "user-retry",
        localDate: "2026-12-18",
        category: "hydration",
        dedupKey: "2026-12-18:hydration:fail",
        payload: buildDiscreetPushPayload(selectNotificationTemplate("hydration", "2026-12-18"), "2026-12-18"),
        subscriptions: [subs[1]],
        vapidKeys,
        maxRetries: 2,
        retryDelaysMs: [1, 1],
        sleepImpl: async () => {},
        fetchImpl: (async () => {
          persistentAttempts += 1;
          return new Response(null, { status: 503 });
        }) as typeof fetch,
      });
      expect(boundedFail.sentCount).toBe(0);
      expect(boundedFail.failedCount).toBe(1);
      expect(persistentAttempts).toBe(3);
    });

    it("runs bounded scheduled batch across timezones, suppressing completed activity and dispatching relevant reminders", async () => {
      const { vapidKeys, subscription } = await createDisposableWebPushKeys();
      // 2026-12-18T03:30:00Z -> 09:00 AM in Asia/Kolkata (active window), 22:30 PM on 2026-12-17 in America/New_York (quiet hours!)
      const now = new Date("2026-12-18T03:30:00.000Z");

      const sentUrls: string[] = [];
      const mockSupabase = {
        async rpc() {
          return { data: [{ claimed: true, delivery_id: "batch-del-1", reason: "claimed" }], error: null };
        },
        from(table: string) {
          const state: Record<string, unknown> = { table };
          const chain: Record<string, unknown> = {
            select: () => chain,
            eq: (col: string, val: unknown) => {
              state[col] = val;
              return chain;
            },
            gt: () => chain,
            gte: () => chain,
            order: () => chain,
            limit: async () => {
              if (table === "notification_preferences") {
                return {
                  data: [
                    { user_id: "u-india", gentle_reminders_enabled: true, timezone: "Asia/Kolkata" },
                    { user_id: "u-ny-quiet", gentle_reminders_enabled: true, timezone: "America/New_York" },
                  ],
                  error: null,
                };
              }
              if (table === "journal_entries") {
                return { data: [], error: null };
              }
              return { data: [], error: null };
            },
            maybeSingle: async () => {
              if (table === "notification_preferences") {
                return { data: { gentle_reminders_enabled: true }, error: null };
              }
              if (table === "profiles") {
                return { data: { name: "Aria", goals: [], cycle_length: "28", period_length: "5" }, error: null };
              }
              if (table === "daily_logs") {
                return { data: { mood: null, water_glasses: 0, symptoms: [], period_status: null }, error: null };
              }
              return { data: null, error: null };
            },
            then: undefined as unknown,
          };

          // Handle awaited queries on push_subscriptions, movement_sessions, nourish_plans, notification_deliveries
          if (table === "push_subscriptions") {
            return {
              select: () => ({
                eq: (_c: string, uid: string) => ({
                  eq: async () => ({
                    data: [
                      {
                        id: `sub-${uid}`,
                        user_id: uid,
                        endpoint: `https://fcm.googleapis.com/fcm/send/${uid}`,
                        p256dh: subscription.keys.p256dh,
                        auth: subscription.keys.auth,
                        status: "active",
                      },
                    ],
                    error: null,
                  }),
                }),
              }),
              update: () => ({ eq: () => ({ eq: async () => ({ error: null }) }) }),
            };
          }
          if (table === "movement_sessions" || table === "nourish_plans") {
            return {
              select: () => ({
                eq: () => ({
                  eq: async () => ({ count: 0, error: null }),
                }),
              }),
            };
          }
          if (table === "notification_deliveries") {
            return {
              select: () => ({
                eq: () => ({
                  eq: async () => ({ data: [], error: null }),
                }),
              }),
              update: () => ({ eq: () => ({ eq: async () => ({ error: null }) }) }),
            };
          }
          return chain;
        },
      };

      const res = await runScheduledNotificationBatch({
        canaryMode: false,
        supabase: mockSupabase as never,
        enableScheduledNotifications: true,
        vapidKeys,
        now,
        batchSize: 10,
        fetchImpl: (async (url) => {
          sentUrls.push(String(url));
          return new Response(null, { status: 201 });
        }) as typeof fetch,
      });

      expect(res.enabled).toBe(true);
      expect(res.skipped).toBe(false);
      expect(res.processedUsers).toBe(2);
      expect(res.sentUsers).toBe(1);
      expect(res.suppressedUsers).toBe(1);
      expect(sentUrls).toEqual(["https://fcm.googleapis.com/fcm/send/u-india"]);
    });

    it("wires Cloudflare Workers scheduled hook via Nitro plugin while keeping production scheduling off by default", () => {
      const pluginPath = path.resolve(
        process.cwd(),
        "src/lib/notifications/cloudflare-scheduled-plugin.server.ts",
      );
      const pluginSource = fs.readFileSync(pluginPath, "utf8");
      expect(pluginSource).toContain('hook("cloudflare:scheduled"');
      expect(pluginSource).toContain("runScheduledNotificationBatch");
    });

    it("handles ambiguous push failures honestly without retrying or dropping spacing protection", async () => {
      const { vapidKeys, subscription } = await createDisposableWebPushKeys();
      const subs = [
        {
          id: "sub-ambig",
          user_id: "user-ambig",
          endpoint: "https://fcm.googleapis.com/fcm/send/ambig-device",
          p256dh: subscription.keys.p256dh,
          auth: subscription.keys.auth,
          status: "active",
        },
      ];

      const deliveryUpdates: Array<{ status?: string }> = [];
      const mockSupabase = {
        from(table: string) {
          if (table === "notification_deliveries") {
            return {
              insert: () => ({
                select: () => ({
                  single: async () => ({ data: { id: "del-ambig-1" }, error: null }),
                }),
              }),
              update: (values: { status?: string }) => {
                deliveryUpdates.push(values);
                return { eq: () => ({ eq: async () => ({ error: null }) }) };
              },
            };
          }
          return { update: () => ({ eq: () => ({ eq: async () => ({ error: null }) }) }) };
        },
      };

      let calls = 0;
      const netErrRes = await claimAndDispatchToUserDevices({
        canaryMode: false,
        supabase: mockSupabase as never,
        userId: "user-ambig",
        localDate: "2026-12-18",
        category: "hydration",
        dedupKey: "2026-12-18:hydration:ambig-net",
        payload: buildDiscreetPushPayload(selectNotificationTemplate("hydration", "2026-12-18"), "2026-12-18"),
        subscriptions: subs,
        vapidKeys,
        maxRetries: 2,
        sleepImpl: async () => {},
        fetchImpl: (async () => {
          calls += 1;
          throw new Error("socket hang up");
        }) as typeof fetch,
      });

      expect(calls).toBe(1);
      expect(netErrRes.sentCount).toBe(0);
      expect(netErrRes.ambiguousCount).toBe(1);
      expect(netErrRes.reason).toBe("delivery_ambiguous");
      expect(deliveryUpdates[0]?.status).toBe("claimed");

      let http504Calls = 0;
      const http504Res = await claimAndDispatchToUserDevices({
        canaryMode: false,
        supabase: mockSupabase as never,
        userId: "user-ambig",
        localDate: "2026-12-18",
        category: "hydration",
        dedupKey: "2026-12-18:hydration:ambig-504",
        payload: buildDiscreetPushPayload(selectNotificationTemplate("hydration", "2026-12-18"), "2026-12-18"),
        subscriptions: subs,
        vapidKeys,
        maxRetries: 2,
        sleepImpl: async () => {},
        fetchImpl: (async () => {
          http504Calls += 1;
          return new Response(null, { status: 504 });
        }) as typeof fetch,
      });

      expect(http504Calls).toBe(1);
      expect(http504Res.ambiguousCount).toBe(1);
      expect(http504Res.reason).toBe("delivery_ambiguous");
      expect(deliveryUpdates[1]?.status).toBe("claimed");
    });

    it("persists scheduler pagination cursor across restarts and progresses past 50 users", async () => {
      const { vapidKeys } = await createDisposableWebPushKeys();
      const users = Array.from({ length: 60 }, (_, idx) => ({
        user_id: `00000000-0000-4000-8000-${String(idx + 1).padStart(12, "0")}`,
        gentle_reminders_enabled: true,
        timezone: "UTC",
      }));

      let persistedCursor: string | null = null;
      const mockSupabase = {
        from(table: string) {
          if (table === "notification_scheduler_state") {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: persistedCursor ? { last_user_id: persistedCursor } : null,
                    error: null,
                  }),
                }),
              }),
              upsert: async (row: { last_user_id: string | null }) => {
                persistedCursor = row.last_user_id;
                return { error: null };
              },
            };
          }
          if (table === "notification_preferences") {
            let afterId: string | null = null;
            const chain = {
              select: () => chain,
              eq: () => chain,
              order: () => chain,
              gt: (_col: string, val: string) => {
                afterId = val;
                return chain;
              },
              limit: async (n: number) => {
                const filtered = afterId ? users.filter((u) => u.user_id > afterId!) : users;
                return { data: filtered.slice(0, n), error: null };
              },
            };
            return chain;
          }
          if (table === "push_subscriptions") {
            return {
              select: () => ({
                eq: () => ({
                  eq: async () => ({ data: [], error: null }),
                }),
              }),
            };
          }
          throw new Error(`Unexpected table ${table}`);
        },
      };

      const run1 = await runScheduledNotificationBatch({
        canaryMode: false,
        supabase: mockSupabase as never,
        enableScheduledNotifications: true,
        vapidKeys,
        batchSize: 50,
      });
      expect(run1.processedUsers).toBe(50);
      expect(run1.lastUserId).toBe(users[49].user_id);
      expect(persistedCursor).toBe(users[49].user_id);

      // Simulate Worker restart: new invocation reads persisted cursor from DB
      const run2 = await runScheduledNotificationBatch({
        canaryMode: false,
        supabase: mockSupabase as never,
        enableScheduledNotifications: true,
        vapidKeys,
        batchSize: 50,
      });
      expect(run2.processedUsers).toBe(10);
      expect(run2.lastUserId).toBe(users[59].user_id);
      expect(persistedCursor).toBeNull();
      expect(run2.nextCursorUserId).toBeNull();

      // Verify SQL migration defines durable cursor table restricted to service_role and global spacing check
      const sql = fs.readFileSync(
        path.resolve(
          process.cwd(),
          "supabase/migrations/20261219000000_scheduled_notification_claim_rpc.sql",
        ),
        "utf8",
      );
      expect(sql).toContain("CREATE TABLE IF NOT EXISTS public.notification_scheduler_state");
      expect(sql).toContain("REVOKE ALL ON public.notification_scheduler_state FROM PUBLIC, anon, authenticated");
      expect(sql).toContain("notif_user:");
      expect(sql).toContain("GRANT EXECUTE ON FUNCTION public.claim_notification_delivery");
    });
  });

  describe("8. Server-Enforced Canary Mode & Fail-Closed Allowlist", () => {
    const CANARY_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const OTHER_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

    it("blocks missing, blank and malformed modes before querying or claiming", async () => {
      const prev = process.env.NOTIFICATION_CANARY_MODE;
      const { vapidKeys } = await createDisposableWebPushKeys();
      const calls: PropertyKey[] = [];
      const failOnAccess = new Proxy({}, {
        get(_, key) {
          calls.push(key);
          throw new Error("Unexpected database access");
        },
      }) as never;
      try {
        for (const mode of [undefined, "", "  ", "\uFEFF\r\n", "yes", "0"]) {
          if (mode === undefined) delete process.env.NOTIFICATION_CANARY_MODE;
          else process.env.NOTIFICATION_CANARY_MODE = mode;
          expect(getServerConfig().notificationCanaryModeInvalid).toBe(true);
          const batch = await runScheduledNotificationBatch({
            enableScheduledNotifications: true,
            supabase: failOnAccess,
            vapidKeys,
            canaryAllowlistRaw: CANARY_ID,
          });
          expect(batch.skipped).toBe(true);
          expect(batch.reason).toBe("canary_allowlist_invalid");
          const dispatch = await claimAndDispatchToUserDevices({
            supabase: failOnAccess,
            userId: CANARY_ID,
            localDate: "2026-12-20",
            category: "morning_checkin",
            dedupKey: "2026-12-20:morning_checkin",
            subscriptions: [],
            payload: buildDiscreetPushPayload(
              selectNotificationTemplate("morning_checkin", "2026-12-20"), "2026-12-20",
            ),
            canaryUserIds: [CANARY_ID],
            vapidKeys,
          });
          expect(dispatch.claimed).toBe(false);
          expect(dispatch.reason).toBe("canary_allowlist_invalid");
          expect(calls).toEqual([]);
        }
        process.env.NOTIFICATION_CANARY_MODE = " false\r\n";
        expect(getServerConfig().notificationCanaryMode).toBe(false);
        expect(getServerConfig().notificationCanaryModeInvalid).toBe(false);
      } finally {
        if (prev === undefined) delete process.env.NOTIFICATION_CANARY_MODE;
        else process.env.NOTIFICATION_CANARY_MODE = prev;
      }
    });

    it("requires an explicit development or test runtime AND opt-in for test pushes", () => {
      const prev = {
        NODE_ENV: process.env.NODE_ENV,
        ALLOW_DEV_PUSH_TEST: process.env.ALLOW_DEV_PUSH_TEST,
      };
      try {
        for (const env of [undefined, "production", "preview", "development", "test"]) {
          if (env === undefined) delete process.env.NODE_ENV;
          else process.env.NODE_ENV = env;
          for (const flag of [undefined, "false", "bad", "true"]) {
            if (flag === undefined) delete process.env.ALLOW_DEV_PUSH_TEST;
            else process.env.ALLOW_DEV_PUSH_TEST = flag;
            expect(getServerConfig().allowDevPushTest).toBe(
              (env === "development" || env === "test") && flag === "true",
            );
          }
        }
      } finally {
        for (const [key, value] of Object.entries(prev)) {
          if (value === undefined) delete process.env[key];
          else process.env[key] = value;
        }
      }
    });

    it("fails closed when canary allowlist is missing, empty, whitespace, or contains invalid UUIDs", () => {
      expect(parseNotificationCanaryAllowlist(undefined).valid).toBe(false);
      expect(parseNotificationCanaryAllowlist("").valid).toBe(false);
      expect(parseNotificationCanaryAllowlist(`${CANARY_ID},`).valid).toBe(false);
      expect(parseNotificationCanaryAllowlist("   ,  ").valid).toBe(false);
      expect(parseNotificationCanaryAllowlist("not-a-uuid").valid).toBe(false);
      expect(parseNotificationCanaryAllowlist(`${CANARY_ID}, bad-id`).valid).toBe(false);

      const valid = parseNotificationCanaryAllowlist(` ${CANARY_ID.toUpperCase()} , ${CANARY_ID} `);
      expect(valid.valid).toBe(true);
      expect(valid.userIds).toEqual([CANARY_ID]);
    });

    it("skips entire scheduled batch when canaryMode is enabled with missing or invalid allowlist", async () => {
      const { vapidKeys } = await createDisposableWebPushKeys();
      const missingRes = await runScheduledNotificationBatch({
        enableScheduledNotifications: true,
        canaryMode: true,
        canaryAllowlistRaw: "",
        vapidKeys,
      });
      expect(missingRes.skipped).toBe(true);
      expect(missingRes.reason).toBe("canary_allowlist_invalid");
      expect(missingRes.processedUsers).toBe(0);

      const invalidRes = await runScheduledNotificationBatch({
        enableScheduledNotifications: true,
        canaryMode: true,
        canaryAllowlistRaw: `${CANARY_ID}, invalid`,
        vapidKeys,
      });
      expect(invalidRes.skipped).toBe(true);
      expect(invalidRes.reason).toBe("canary_allowlist_invalid");
      expect(invalidRes.processedUsers).toBe(0);
    });

    it("blocks non-canary users inside claimAndDispatchToUserDevices with zero DB writes or fetches", async () => {
      const { vapidKeys, subscription } = await createDisposableWebPushKeys();
      let dbTouched = false;
      let fetchCalls = 0;

      const mockSupabase = {
        rpc: async () => {
          dbTouched = true;
          return { data: [], error: null };
        },
        from: () => {
          dbTouched = true;
          throw new Error("DB should not be touched for non-canary user");
        },
      };

      const subs = [
        {
          id: "sub-other",
          user_id: OTHER_ID,
          endpoint: subscription.endpoint,
          p256dh: subscription.keys.p256dh,
          auth: subscription.keys.auth,
          status: "active",
        },
      ];

      const blocked = await claimAndDispatchToUserDevices({
        supabase: mockSupabase as never,
        userId: OTHER_ID,
        localDate: "2026-12-20",
        category: "morning_checkin",
        dedupKey: "2026-12-20:morning_checkin",
        payload: buildDiscreetPushPayload(selectNotificationTemplate("morning_checkin", "2026-12-20"), "2026-12-20"),
        subscriptions: subs,
        vapidKeys,
        canaryMode: true,
        canaryUserIds: [CANARY_ID],
        fetchImpl: (async () => {
          fetchCalls += 1;
          return new Response(null, { status: 201 });
        }) as typeof fetch,
      });

      expect(blocked.claimed).toBe(false);
      expect(blocked.sentCount).toBe(0);
      expect(blocked.reason).toBe("not_in_canary_allowlist");
      expect(dbTouched).toBe(false);
      expect(fetchCalls).toBe(0);

      const emptyAllowlist = await claimAndDispatchToUserDevices({
        supabase: mockSupabase as never,
        userId: CANARY_ID,
        localDate: "2026-12-20",
        category: "morning_checkin",
        dedupKey: "2026-12-20:morning_checkin",
        payload: buildDiscreetPushPayload(selectNotificationTemplate("morning_checkin", "2026-12-20"), "2026-12-20"),
        subscriptions: subs,
        vapidKeys,
        canaryMode: true,
        canaryUserIds: [],
      });
      expect(emptyAllowlist.claimed).toBe(false);
      expect(emptyAllowlist.reason).toBe("canary_allowlist_invalid");
      expect(dbTouched).toBe(false);
    });

    it("evaluates and notifies only allowlisted canary users in runScheduledNotificationBatch", async () => {
      const { vapidKeys, subscription } = await createDisposableWebPushKeys();
      const now = new Date("2026-12-20T10:00:00.000Z"); // 15:30 IST (active window)
      const inCalls: string[][] = [];
      const sentUrls: string[] = [];

      const mockSupabase = {
        async rpc() {
          return { data: [{ claimed: true, delivery_id: "canary-del-1", reason: "claimed" }], error: null };
        },
        from(table: string) {
          if (table === "notification_preferences") {
            const chain = {
              select: () => chain,
              eq: () => chain,
              order: () => chain,
              in: (_col: string, vals: string[]) => {
                inCalls.push(vals);
                return chain;
              },
              limit: async () => ({
                // Intentionally return BOTH canary and non-canary rows to also test defense-in-depth filter
                data: [
                  { user_id: CANARY_ID, gentle_reminders_enabled: true, timezone: "Asia/Kolkata" },
                  { user_id: OTHER_ID, gentle_reminders_enabled: true, timezone: "Asia/Kolkata" },
                ],
                error: null,
              }),
              maybeSingle: async () => ({ data: { gentle_reminders_enabled: true }, error: null }),
            };
            return chain;
          }
          if (table === "push_subscriptions") {
            return {
              select: () => ({
                eq: (_c: string, uid: string) => ({
                  eq: async () => ({
                    data: [
                      {
                        id: `sub-${uid}`,
                        user_id: uid,
                        endpoint: `https://fcm.googleapis.com/fcm/send/${uid}`,
                        p256dh: subscription.keys.p256dh,
                        auth: subscription.keys.auth,
                        status: "active",
                      },
                    ],
                    error: null,
                  }),
                }),
              }),
              update: () => ({ eq: () => ({ eq: async () => ({ error: null }) }) }),
            };
          }
          if (table === "profiles") {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: { name: "Canary", goals: [], cycle_length: "28", period_length: "5" },
                    error: null,
                  }),
                }),
              }),
            };
          }
          if (table === "daily_logs") {
            return {
              select: () => ({
                eq: () => ({
                  eq: () => ({
                    maybeSingle: async () => ({
                      data: { mood: null, water_glasses: 0, symptoms: [], period_status: null },
                      error: null,
                    }),
                  }),
                }),
              }),
            };
          }
          if (table === "movement_sessions" || table === "nourish_plans") {
            return {
              select: () => ({
                eq: () => ({
                  eq: async () => ({ count: 0, error: null }),
                }),
              }),
            };
          }
          if (table === "journal_entries") {
            return {
              select: () => ({
                eq: () => ({
                  gte: () => ({
                    limit: async () => ({ data: [], error: null }),
                  }),
                }),
              }),
            };
          }
          if (table === "notification_deliveries") {
            return {
              select: () => ({
                eq: () => ({
                  eq: async () => ({ data: [], error: null }),
                }),
              }),
              update: () => ({ eq: () => ({ eq: async () => ({ error: null }) }) }),
            };
          }
          throw new Error(`Unexpected table ${table}`);
        },
      };

      const res = await runScheduledNotificationBatch({
        supabase: mockSupabase as never,
        enableScheduledNotifications: true,
        canaryMode: true,
        canaryAllowlistRaw: CANARY_ID,
        vapidKeys,
        now,
        fetchImpl: (async (url) => {
          sentUrls.push(String(url));
          return new Response(null, { status: 201 });
        }) as typeof fetch,
      });

      expect(inCalls).toEqual([[CANARY_ID]]);
      expect(res.sentUsers).toBe(1);
      expect(res.suppressedUsers).toBe(1);
      expect(sentUrls).toEqual([`https://fcm.googleapis.com/fcm/send/${CANARY_ID}`]);
      expect(getServerConfig().enableScheduledNotifications).toBe(false);
    });

    it("normalizes UTF-8 BOM and CRLF in env config and fails closed on malformed NOTIFICATION_CANARY_MODE", () => {
      const prevEnv = {
        ENABLE_SCHEDULED_NOTIFICATIONS: process.env.ENABLE_SCHEDULED_NOTIFICATIONS,
        NOTIFICATION_CANARY_MODE: process.env.NOTIFICATION_CANARY_MODE,
        NOTIFICATION_CANARY_USER_IDS: process.env.NOTIFICATION_CANARY_USER_IDS,
      };
      try {
        expect(normalizeEnvValue("\uFEFFtrue\r\n")).toBe("true");
        expect(normalizeEnvValue("  \uFEFF  ")).toBeUndefined();

        process.env.ENABLE_SCHEDULED_NOTIFICATIONS = "\uFEFFtrue\r\n";
        process.env.NOTIFICATION_CANARY_MODE = "\uFEFFtrue\r\n";
        process.env.NOTIFICATION_CANARY_USER_IDS = `\uFEFF${CANARY_ID}\r\n`;

        const bomCfg = getServerConfig();
        expect(bomCfg.enableScheduledNotifications).toBe(true);
        expect(bomCfg.notificationCanaryMode).toBe(true);
        expect(bomCfg.notificationCanaryModeInvalid).toBe(false);
        expect(parseNotificationCanaryAllowlist(bomCfg.notificationCanaryUserIdsRaw).userIds).toEqual([
          CANARY_ID,
        ]);

        // Malformed NOTIFICATION_CANARY_MODE must fail closed
        process.env.NOTIFICATION_CANARY_MODE = "\uFEFFyes\r\n";
        const malformedCfg = getServerConfig();
        expect(malformedCfg.notificationCanaryMode).toBe(true);
        expect(malformedCfg.notificationCanaryModeInvalid).toBe(true);
      } finally {
        for (const [k, v] of Object.entries(prevEnv)) {
          if (v === undefined) delete process.env[k];
          else process.env[k] = v;
        }
      }
    });
  });

  describe("9. Notification Preference Hydration & Loading State", () => {
    it("distinguishes loading state from disabled, caches confirmed snapshot per user, and hydrates strictly read-only", async () => {
      expect(LOADING_REMINDERS_SNAPSHOT.deviceState).toBe("loading");
      expect(LOADING_REMINDERS_SNAPSHOT.enabled).toBe(false);
      expect(LOADING_REMINDERS_SNAPSHOT.statusMessage).toContain("Checking");

      clearCachedGentleRemindersSnapshot();
      expect(getCachedGentleRemindersSnapshot("user-1")).toBeNull();

      const confirmedOn = resolveGentleRemindersSnapshot({
        supported: true,
        vapidConfigured: true,
        permission: "granted",
        hasLocalSubscription: true,
        serverEnabled: true,
      });

      setCachedGentleRemindersSnapshot(confirmedOn, "user-1");
      expect(getCachedGentleRemindersSnapshot("user-1")?.enabled).toBe(true);
      expect(getCachedGentleRemindersSnapshot("user-1")?.deviceState).toBe("enabled");
      // Isolated per user: user-2 never sees user-1's cached preference
      expect(getCachedGentleRemindersSnapshot("user-2")).toBeNull();

      // Loading snapshot is never cached over a confirmed snapshot
      setCachedGentleRemindersSnapshot(LOADING_REMINDERS_SNAPSHOT, "user-1");
      expect(getCachedGentleRemindersSnapshot("user-1")?.enabled).toBe(true);

      // readGentleRemindersStatus hydrates strictly read-only with injected deps
      let serverReads = 0;
      const readSnap = await readGentleRemindersStatus({
        userId: "user-2",
        checkLocalSubscription: async () => true,
        fetchServerState: async () => {
          serverReads += 1;
          return { gentleRemindersEnabled: true };
        },
      });
      expect(serverReads).toBe(1);
      expect(readSnap.deviceState).toBe("unsupported"); // headless Bun has no window.PushManager
      expect(getCachedGentleRemindersSnapshot("user-2")?.serverEnabled).toBe(true);

      // Clearing cache resets state cleanly on sign-out
      clearCachedGentleRemindersSnapshot();
      expect(getCachedGentleRemindersSnapshot("user-1")).toBeNull();
      expect(getCachedGentleRemindersSnapshot("user-2")).toBeNull();
    });
  });
});
