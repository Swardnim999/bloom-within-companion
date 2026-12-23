/**
 * Bloom Within — Push + Static Offline Fallback Service Worker
 *
 * Strict security & privacy boundaries:
 * - ZERO caching of authenticated HTML, API responses, credentials, or wellness data.
 * - Precaches ONLY the static, zero-user-data /offline.html shell.
 * - Navigation requests are ALWAYS network-first; /offline.html is served ONLY when offline.
 * - Validates notification click routes against a strict same-origin allowlist.
 */

const OFFLINE_CACHE = "bloom-static-offline-v1";
const OFFLINE_FALLBACK_URL = "/offline.html";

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

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(OFFLINE_CACHE)
      .then(async (cache) => {
        // Cloudflare Workers Static Assets redirects /offline.html -> /offline (307).
        // Rebuild a clean non-redirected 200 Response so Chromium accepts it for navigate fallback.
        const response = await fetch(OFFLINE_FALLBACK_URL, {
          cache: "reload",
          redirect: "follow",
        });
        if (!response.ok) return;
        const body = await response.text();
        await cache.put(
          OFFLINE_FALLBACK_URL,
          new Response(body, {
            status: 200,
            headers: { "Content-Type": "text/html; charset=utf-8" },
          }),
        );
      })
      .catch(() => {})
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith("bloom-static-offline-") && k !== OFFLINE_CACHE)
            .map((k) => caches.delete(k)),
        ),
      )
      .catch(() => {})
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  // Strictly network-first for document navigations only; never cache any response.
  if (event.request.mode !== "navigate" || event.request.method !== "GET") {
    return;
  }
  event.respondWith(
    fetch(event.request).catch(async () => {
      const cache = await caches.open(OFFLINE_CACHE);
      const fallback = await cache.match(OFFLINE_FALLBACK_URL);
      return (
        fallback ||
        new Response("You are offline. Please reconnect and try again.", {
          status: 503,
          headers: { "Content-Type": "text/plain; charset=utf-8" },
        })
      );
    }),
  );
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
