/**
 * Bloom Within — Push-Only Service Worker (Phase 1)
 *
 * Strict security & privacy boundaries:
 * - ZERO fetch interception (no offline caching of HTML, APIs, or wellness data).
 * - ZERO Cache Storage usage.
 * - ZERO auth tokens or Supabase credentials stored here.
 * - Validates notification click routes against a strict same-origin allowlist.
 */

const ALLOWED_ROUTES = [
  "/dashboard",
  "/cycle",
  "/move",
  "/nourish",
  "/journal",
  "/companion",
];

function resolveSafeRoute(route) {
  if (typeof route === "string" && ALLOWED_ROUTES.includes(route)) {
    return route;
  }
  return "/dashboard";
}

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", (event) => {
  let payload = {};
  if (event.data) {
    try {
      payload = event.data.json() || {};
    } catch {
      payload = {};
    }
  }

  const title =
    typeof payload.title === "string" && payload.title.trim()
      ? payload.title.trim().slice(0, 64)
      : "Bloom Within";
  const body =
    typeof payload.body === "string" && payload.body.trim()
      ? payload.body.trim().slice(0, 200)
      : "A gentle check-in is waiting for you.";
  const route = resolveSafeRoute(payload.route);
  const tag =
    typeof payload.tag === "string" && /^[a-z0-9_-]{1,64}$/i.test(payload.tag)
      ? payload.tag
      : "bloom-gentle-reminder";

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      tag,
      data: { route },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();

  const rawRoute =
    event.notification && event.notification.data
      ? event.notification.data.route
      : "/dashboard";
  const safeRoute = resolveSafeRoute(rawRoute);
  const targetUrl = new URL(safeRoute, self.location.origin).href;

  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((windowClients) => {
        for (const client of windowClients) {
          if (client.url && client.url.startsWith(self.location.origin)) {
            const currentUrl = new URL(client.url);
            if (currentUrl.pathname !== safeRoute && typeof client.navigate === "function") {
              return client.navigate(targetUrl).then((navigated) => {
                if (navigated && typeof navigated.focus === "function") {
                  return navigated.focus();
                }
                return client.focus();
              });
            }
            if (typeof client.focus === "function") {
              return client.focus();
            }
          }
        }
        return self.clients.openWindow(targetUrl);
      }),
  );
});
