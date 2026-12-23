import {
  getNotificationStateServerFn,
  registerPushSubscriptionServerFn,
  revokePushSubscriptionServerFn,
  sendTestNotificationServerFn,
  setGentleRemindersPreferenceServerFn,
} from "@/lib/api/notifications.functions";
import { getCachedUserId, getLastKnownUserId } from "@/lib/session";

export type NotificationDeviceState =
  | "loading"
  | "unsupported"
  | "not_configured"
  | "denied"
  | "permission_needed"
  | "disabled"
  | "enabled";

export interface GentleRemindersSnapshot {
  deviceState: NotificationDeviceState;
  enabled: boolean;
  serverEnabled: boolean;
  permission: NotificationPermission | "unsupported";
  hasLocalSubscription: boolean;
  statusMessage: string;
}

export const LOADING_REMINDERS_SNAPSHOT: GentleRemindersSnapshot = {
  deviceState: "loading",
  enabled: false,
  serverEnabled: false,
  permission: "default",
  hasLocalSubscription: false,
  statusMessage: "Checking reminder status…",
};

let cachedRemindersEntry: { userId: string; snapshot: GentleRemindersSnapshot } | null = null;

function resolveActiveSnapshotUserId(explicitUserId?: string | null): string | null {
  return explicitUserId ?? getCachedUserId() ?? getLastKnownUserId() ?? null;
}

export function getCachedGentleRemindersSnapshot(
  userId?: string | null,
): GentleRemindersSnapshot | null {
  const uid = resolveActiveSnapshotUserId(userId);
  if (!uid || !cachedRemindersEntry || cachedRemindersEntry.userId !== uid) {
    return null;
  }
  return cachedRemindersEntry.snapshot;
}

export function setCachedGentleRemindersSnapshot(
  snapshot: GentleRemindersSnapshot,
  userId?: string | null,
): void {
  const uid = resolveActiveSnapshotUserId(userId);
  if (!uid || snapshot.deviceState === "loading") return;
  cachedRemindersEntry = { userId: uid, snapshot };
}

export function clearCachedGentleRemindersSnapshot(): void {
  cachedRemindersEntry = null;
}

export interface GentleRemindersActionResult {
  ok: boolean;
  snapshot: GentleRemindersSnapshot;
  message: string;
}

export function getLocalIanaTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

export function isWebPushSupported(): boolean {
  if (typeof window === "undefined") return false;
  return (
    Boolean(window.isSecureContext) &&
    "Notification" in window &&
    "serviceWorker" in navigator &&
    "PushManager" in window
  );
}

export function getConfiguredVapidPublicKey(): string {
  const key = import.meta.env.VITE_VAPID_PUBLIC_KEY;
  return typeof key === "string" ? key.trim() : "";
}

export function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i++) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function arrayBufferToBase64Url(buffer: ArrayBuffer | null): string {
  if (!buffer) return "";
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function buildDeviceLabel(): string {
  if (typeof navigator === "undefined") return "Web browser";
  const ua = navigator.userAgent || "";
  if (/Android/i.test(ua)) return "Android browser";
  if (/iPhone|iPad|iPod/i.test(ua)) return "iOS browser";
  return "Desktop browser";
}

async function getExistingBrowserSubscription(): Promise<PushSubscription | null> {
  if (!isWebPushSupported()) return null;
  try {
    const reg = await navigator.serviceWorker.getRegistration("/");
    if (!reg) return null;
    return await reg.pushManager.getSubscription();
  } catch {
    return null;
  }
}

export function resolveGentleRemindersSnapshot(params: {
  supported: boolean;
  vapidConfigured: boolean;
  permission: NotificationPermission | "unsupported";
  hasLocalSubscription: boolean;
  serverEnabled: boolean;
}): GentleRemindersSnapshot {
  if (!params.supported) {
    return {
      deviceState: "unsupported",
      enabled: false,
      serverEnabled: params.serverEnabled,
      permission: "unsupported",
      hasLocalSubscription: false,
      statusMessage: "Notifications aren't supported on this browser or device.",
    };
  }

  if (params.permission === "denied") {
    return {
      deviceState: "denied",
      enabled: false,
      serverEnabled: params.serverEnabled,
      permission: "denied",
      hasLocalSubscription: false,
      statusMessage:
        "Notifications are blocked in your browser settings. Allow them there to turn on Gentle reminders.",
    };
  }

  if (!params.vapidConfigured) {
    return {
      deviceState: "not_configured",
      enabled: false,
      serverEnabled: params.serverEnabled,
      permission: params.permission,
      hasLocalSubscription: params.hasLocalSubscription,
      statusMessage: "Push notifications are not configured on this environment yet.",
    };
  }

  if (params.serverEnabled && params.permission === "granted" && params.hasLocalSubscription) {
    return {
      deviceState: "enabled",
      enabled: true,
      serverEnabled: true,
      permission: "granted",
      hasLocalSubscription: true,
      statusMessage: "Active on this device. Quiet hours pause reminders from 9:30 PM to 8:00 AM.",
    };
  }

  if (params.permission !== "granted") {
    return {
      deviceState: "permission_needed",
      enabled: false,
      serverEnabled: params.serverEnabled,
      permission: params.permission,
      hasLocalSubscription: false,
      statusMessage: "Off. Turn on to allow gentle, discreet check-in reminders.",
    };
  }

  return {
    deviceState: "disabled",
    enabled: false,
    serverEnabled: params.serverEnabled,
    permission: params.permission,
    hasLocalSubscription: params.hasLocalSubscription,
    statusMessage: "Off on this device.",
  };
}

/**
 * Reads current notification capability, browser permission, local push subscription,
 * and server preference strictly read-only. Never triggers permission prompts,
 * subscription mutations, or preference writes during hydration.
 */
export async function readGentleRemindersStatus(deps?: {
  fetchServerState?: () => Promise<{ gentleRemindersEnabled: boolean }>;
  checkLocalSubscription?: () => Promise<boolean>;
  userId?: string | null;
}): Promise<GentleRemindersSnapshot> {
  const supported = isWebPushSupported();
  const vapidConfigured = Boolean(getConfiguredVapidPublicKey());
  const permission: NotificationPermission | "unsupported" = supported
    ? Notification.permission
    : "unsupported";

  const hasLocalSubscription = deps?.checkLocalSubscription
    ? await deps.checkLocalSubscription()
    : Boolean(await getExistingBrowserSubscription());

  let serverEnabled = false;
  let fetchSucceeded = false;
  try {
    const serverState = deps?.fetchServerState
      ? await deps.fetchServerState()
      : await getNotificationStateServerFn();
    serverEnabled = serverState.gentleRemindersEnabled;
    fetchSucceeded = true;
  } catch {
    serverEnabled = false;
  }

  const snapshot = resolveGentleRemindersSnapshot({
    supported,
    vapidConfigured,
    permission,
    hasLocalSubscription,
    serverEnabled,
  });

  if (fetchSucceeded) {
    setCachedGentleRemindersSnapshot(snapshot, deps?.userId);
  }

  return snapshot;
}

/**
 * Requests browser permission following a direct user click, registers `/sw.js`,
 * subscribes via PushManager, and persists the subscription to Supabase.
 */
export async function enableGentleReminders(): Promise<GentleRemindersActionResult> {
  if (!isWebPushSupported()) {
    const snapshot = resolveGentleRemindersSnapshot({
      supported: false,
      vapidConfigured: Boolean(getConfiguredVapidPublicKey()),
      permission: "unsupported",
      hasLocalSubscription: false,
      serverEnabled: false,
    });
    return { ok: false, snapshot, message: snapshot.statusMessage };
  }

  const vapidKey = getConfiguredVapidPublicKey();
  if (!vapidKey) {
    const snapshot = resolveGentleRemindersSnapshot({
      supported: true,
      vapidConfigured: false,
      permission: Notification.permission,
      hasLocalSubscription: false,
      serverEnabled: false,
    });
    return { ok: false, snapshot, message: snapshot.statusMessage };
  }

  let permission: NotificationPermission;
  try {
    permission = await Notification.requestPermission();
  } catch {
    permission = Notification.permission;
  }

  if (permission !== "granted") {
    await setGentleRemindersPreferenceServerFn({
      data: { enabled: false, timezone: getLocalIanaTimezone() },
    }).catch(() => {});
    const snapshot = resolveGentleRemindersSnapshot({
      supported: true,
      vapidConfigured: true,
      permission,
      hasLocalSubscription: false,
      serverEnabled: false,
    });
    return {
      ok: false,
      snapshot,
      message:
        permission === "denied"
          ? "Notifications are blocked in your browser settings."
          : "Notification permission was not granted.",
    };
  }

  let subscription: PushSubscription | null = null;
  try {
    const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
    await navigator.serviceWorker.ready;

    subscription = await reg.pushManager.getSubscription();
    if (!subscription) {
      subscription = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidKey),
      });
    }

    const p256dh = arrayBufferToBase64Url(subscription.getKey("p256dh"));
    const auth = arrayBufferToBase64Url(subscription.getKey("auth"));

    if (!p256dh || !auth) {
      throw new Error("Missing subscription encryption keys.");
    }

    await registerPushSubscriptionServerFn({
      data: {
        endpoint: subscription.endpoint,
        keys: { p256dh, auth },
        deviceLabel: buildDeviceLabel(),
        timezone: getLocalIanaTimezone(),
      },
    });

    const snapshot = resolveGentleRemindersSnapshot({
      supported: true,
      vapidConfigured: true,
      permission: "granted",
      hasLocalSubscription: true,
      serverEnabled: true,
    });
    setCachedGentleRemindersSnapshot(snapshot);

    return {
      ok: true,
      snapshot,
      message: "Gentle reminders are enabled for this device.",
    };
  } catch (err) {
    // Roll back local subscription if server registration failed
    if (subscription) {
      await subscription.unsubscribe().catch(() => {});
    }
    const snapshot = resolveGentleRemindersSnapshot({
      supported: true,
      vapidConfigured: true,
      permission: Notification.permission,
      hasLocalSubscription: false,
      serverEnabled: false,
    });
    return {
      ok: false,
      snapshot,
      message:
        err instanceof Error && err.message
          ? err.message
          : "Unable to enable Gentle reminders right now.",
    };
  }
}

/**
 * Disables Gentle reminders for the user and unsubscribes this device cleanly.
 */
export async function disableGentleReminders(): Promise<GentleRemindersActionResult> {
  const localSub = await getExistingBrowserSubscription();
  if (localSub) {
    await localSub.unsubscribe().catch(() => {});
  }

  try {
    await setGentleRemindersPreferenceServerFn({
      data: { enabled: false, timezone: getLocalIanaTimezone() },
    });
    const snapshot = resolveGentleRemindersSnapshot({
      supported: isWebPushSupported(),
      vapidConfigured: Boolean(getConfiguredVapidPublicKey()),
      permission: isWebPushSupported() ? Notification.permission : "unsupported",
      hasLocalSubscription: false,
      serverEnabled: false,
    });
    setCachedGentleRemindersSnapshot(snapshot);
    return { ok: true, snapshot, message: "Gentle reminders turned off." };
  } catch {
    const snapshot = await readGentleRemindersStatus();
    return {
      ok: false,
      snapshot,
      message: "Could not update your preference online. Local device subscription was removed.",
    };
  }
}

/**
 * Best-effort cleanup of this browser's push subscription on sign-out or account switch
 * so a subsequent user on the same device never receives the previous user's reminders.
 */
export async function cleanupPushSubscriptionOnSignOut(): Promise<void> {
  clearCachedGentleRemindersSnapshot();
  const localSub = await getExistingBrowserSubscription();
  if (!localSub) return;

  const endpoint = localSub.endpoint;
  await revokePushSubscriptionServerFn({ data: { endpoint } }).catch(() => {});
  await localSub.unsubscribe().catch(() => {});
}

/**
 * Synchronous-safe best-effort local browser PushManager unsubscribe on cache clear / user switch.
 */
export function unsubscribeLocalPushBestEffort(): void {
  if (typeof window === "undefined" || typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
    return;
  }
  void navigator.serviceWorker
    .getRegistration("/")
    .then((reg) => reg?.pushManager?.getSubscription())
    .then((sub) => sub?.unsubscribe())
    .catch(() => {});
}

let lastSwUpdateCheckAt = 0;

/**
 * Registers /sw.js independently of notification consent so the static /offline.html
 * fallback works for all users. Never requests Notification permission or creates a
 * PushManager subscription. Falls back to a passive, throttled update check when
 * already registered.
 */
export async function registerServiceWorkerForOffline(
  minIntervalMs = 30 * 60 * 1000,
): Promise<boolean> {
  if (
    typeof window === "undefined" ||
    !window.isSecureContext ||
    typeof navigator === "undefined" ||
    !("serviceWorker" in navigator)
  ) {
    return false;
  }
  try {
    const existing = await navigator.serviceWorker.getRegistration("/");
    if (existing) {
      return await checkForServiceWorkerUpdate(minIntervalMs);
    }
    await navigator.serviceWorker.register("/sw.js", { scope: "/" });
    lastSwUpdateCheckAt = Date.now();
    return true;
  } catch {
    return false;
  }
}

/**
 * Passive, throttled update check for an already-registered service worker.
 * Never registers a new SW for users who haven't enabled notifications and never
 * touches active push subscriptions.
 */
export async function checkForServiceWorkerUpdate(
  minIntervalMs = 30 * 60 * 1000,
): Promise<boolean> {
  if (typeof window === "undefined" || typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
    return false;
  }
  const now = Date.now();
  if (now - lastSwUpdateCheckAt < minIntervalMs) {
    return false;
  }
  lastSwUpdateCheckAt = now;
  try {
    const reg = await navigator.serviceWorker.getRegistration("/");
    if (!reg || typeof reg.update !== "function") return false;
    await reg.update();
    return true;
  } catch {
    return false;
  }
}

export function resetSwUpdateCheckThrottleForTest(): void {
  lastSwUpdateCheckAt = 0;
}

export async function sendDevTestPushNotification(): Promise<{
  ok: boolean;
  sentCount: number;
  error?: string;
}> {
  return await sendTestNotificationServerFn({ data: { category: "morning_checkin" } });
}
