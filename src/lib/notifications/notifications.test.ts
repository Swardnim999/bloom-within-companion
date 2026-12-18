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
import { getServerConfig } from "@/lib/config.server";
import { registerPushSubscriptionForUser } from "@/lib/api/notifications.functions";
import {
  ALLOWED_NOTIFICATION_ROUTES,
  NOTIFICATION_CATEGORIES,
} from "./types";
import { sendWebPushNotification } from "./web-push.server";
import { claimAndDispatchToUserDevices } from "./delivery-coordinator.server";
import { resolveGentleRemindersSnapshot } from "./client";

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

    it("keeps public/sw.js strictly push-only with zero fetch interception or Cache Storage", () => {
      const swPath = path.resolve(process.cwd(), "public/sw.js");
      const swSource = fs.readFileSync(swPath, "utf8");

      expect(swSource).toContain('addEventListener("push"');
      expect(swSource).toContain('addEventListener("notificationclick"');
      expect(swSource).toContain("ALLOWED_ROUTES");
      expect(swSource).not.toContain('addEventListener("fetch"');
      expect(swSource).not.toContain("caches.");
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
});
