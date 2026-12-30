import { describe, expect, it } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

// Restore the complete descriptor, including writable/getter state, or remove
// a global that did not exist. Restoring just a value can leave a readonly
// browser mock in the shared Bun process and break other test files.
function restoreGlobal(key: string, descriptor: PropertyDescriptor | undefined) {
  if (descriptor) Object.defineProperty(globalThis, key, descriptor);
  else Reflect.deleteProperty(globalThis, key);
}

describe("RootShell theme hydration guard & PWA metadata", () => {
  it("scopes suppressHydrationWarning strictly to the root html element", () => {
    const src = readFileSync(resolve(process.cwd(), "src/routes/__root.tsx"), "utf8");
    expect(src).toContain('<html lang="en" className="dark" suppressHydrationWarning>');
    const matches = src.match(/suppressHydrationWarning/g) ?? [];
    expect(matches.length).toBe(1);
    expect(src).toContain("localStorage.getItem('bloom-theme')");
    expect(src).toContain("d.classList.remove('dark')");
  });

  it("declares PWA manifest, icons, favicon, viewport-fit=cover, safe-area top, and dynamic theme-color", () => {
    const src = readFileSync(resolve(process.cwd(), "src/routes/__root.tsx"), "utf8");
    expect(src).toContain("viewport-fit=cover");
    expect(src).toContain("pt-[env(safe-area-inset-top,0px)]");
    expect(src).toContain('rel: "manifest", href: "/manifest.webmanifest"');
    expect(src).toContain('rel: "icon", href: "/favicon.ico"');
    expect(src).toContain('rel: "apple-touch-icon"');
    expect(src).toContain('<meta name="theme-color" content="#21141e" />');
    expect(src).toContain("meta[name=\"theme-color\"]");
    expect(src).toContain("t==='dark'?'#21141e':'#fcf5f4'");
    expect(src).toContain('name: "apple-mobile-web-app-title", content: "Bloom Within"');

    const settingsSrc = readFileSync(
      resolve(process.cwd(), "src/routes/_authenticated/settings.tsx"),
      "utf8",
    );
    expect(settingsSrc).toContain("syncThemeColorMeta");
    expect(settingsSrc).toContain('"#21141e" : "#fcf5f4"');
  });

  it("ships valid manifest.webmanifest with matching PNG icons, favicon, and no service worker cache", () => {
    const manifestPath = resolve(process.cwd(), "public/manifest.webmanifest");
    expect(existsSync(manifestPath)).toBe(true);
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as {
      id: string;
      name: string;
      short_name: string;
      start_url: string;
      scope: string;
      display: string;
      background_color: string;
      theme_color: string;
      icons: Array<{ src: string; sizes: string; type: string; purpose?: string }>;
    };

    expect(manifest.id).toBe("/");
    expect(manifest.name).toBe("Bloom Within");
    expect(manifest.short_name).toBe("Bloom Within");
    expect(manifest.start_url).toBe("/");
    expect(manifest.scope).toBe("/");
    expect(manifest.display).toBe("standalone");
    expect(manifest.background_color).toBe("#21141e");
    expect(manifest.theme_color).toBe("#21141e");

    const any192 = manifest.icons.find((i) => i.sizes === "192x192" && i.purpose === "any");
    const any512 = manifest.icons.find((i) => i.sizes === "512x512" && i.purpose === "any");
    const maskable512 = manifest.icons.find(
      (i) => i.sizes === "512x512" && i.purpose === "maskable",
    );
    expect(any192).toBeDefined();
    expect(any512).toBeDefined();
    expect(maskable512).toBeDefined();

    for (const icon of manifest.icons) {
      const filePath = resolve(process.cwd(), "public", icon.src.replace(/^\//, ""));
      expect(existsSync(filePath)).toBe(true);
      const buf = readFileSync(filePath);
      const [w, h] = icon.sizes.split("x").map(Number);
      expect(buf.readUInt32BE(16)).toBe(w);
      expect(buf.readUInt32BE(20)).toBe(h);
    }

    expect(existsSync(resolve(process.cwd(), "public/favicon.ico"))).toBe(true);
    expect(existsSync(resolve(process.cwd(), "public/icons/icon-32.png"))).toBe(true);
    expect(existsSync(resolve(process.cwd(), "public/icons/apple-touch-icon.png"))).toBe(true);

    // Branded static offline fallback page with retry and zero external dependencies
    const offlinePath = resolve(process.cwd(), "public/offline.html");
    expect(existsSync(offlinePath)).toBe(true);
    const offlineHtml = readFileSync(offlinePath, "utf8");
    expect(offlineHtml).toContain("You're offline right now");
    expect(offlineHtml).toContain("window.location.reload()");
    expect(offlineHtml).not.toContain("supabase");
    expect(/https?:\/\//i.test(offlineHtml)).toBe(false);

    // Service worker: precaches ONLY /offline.html, network-first for navigations, never caches responses
    const swPath = resolve(process.cwd(), "public/sw.js");
    expect(existsSync(swPath)).toBe(true);
    const swSource = readFileSync(swPath, "utf8");
    expect(swSource).toContain('const OFFLINE_CACHE = "bloom-static-offline-v1";');
    expect(swSource).toContain('const OFFLINE_FALLBACK_URL = "/offline.html";');
    expect(swSource).toContain('event.request.mode !== "navigate"');
    expect(swSource).toContain('event.request.method !== "GET"');
    expect(swSource).not.toContain("cache.put(event.request");
    expect(swSource).toContain('redirect: "follow"');
    expect(swSource).toContain("ALLOWED_ROUTES");
  });

  it("throttles passive service worker update checks and never registers when absent", async () => {
    const { checkForServiceWorkerUpdate, resetSwUpdateCheckThrottleForTest } = await import(
      "@/lib/notifications/client"
    );
    resetSwUpdateCheckThrottleForTest();

    const originalNav = Object.getOwnPropertyDescriptor(globalThis, "navigator");
    const originalWin = Object.getOwnPropertyDescriptor(globalThis, "window");
    let updateCalls = 0;
    const getRegistration = async () => ({
      update: async () => {
        updateCalls += 1;
      },
    });

    Object.defineProperty(globalThis, "window", { value: {}, configurable: true });
    Object.defineProperty(globalThis, "navigator", {
      value: { serviceWorker: { getRegistration } },
      configurable: true,
    });

    try {
      expect(await checkForServiceWorkerUpdate(60_000)).toBe(true);
      expect(updateCalls).toBe(1);
      // Immediate second call is throttled
      expect(await checkForServiceWorkerUpdate(60_000)).toBe(false);
      expect(updateCalls).toBe(1);
    } finally {
      restoreGlobal("navigator", originalNav);
      restoreGlobal("window", originalWin);
      resetSwUpdateCheckThrottleForTest();
    }
  });

  it("registers /sw.js independently of notification consent without requesting permission", async () => {
    const { registerServiceWorkerForOffline, resetSwUpdateCheckThrottleForTest } = await import(
      "@/lib/notifications/client"
    );
    resetSwUpdateCheckThrottleForTest();

    const originalNav = Object.getOwnPropertyDescriptor(globalThis, "navigator");
    const originalWin = Object.getOwnPropertyDescriptor(globalThis, "window");
    let registerArgs: [string, RegistrationOptions | undefined] | null = null;
    let permissionRequested = false;

    Object.defineProperty(globalThis, "window", {
      value: { isSecureContext: true },
      configurable: true,
    });
    Object.defineProperty(globalThis, "navigator", {
      value: {
        serviceWorker: {
          getRegistration: async () => undefined,
          register: async (url: string, opts?: RegistrationOptions) => {
            registerArgs = [url, opts];
            return {};
          },
        },
      },
      configurable: true,
    });
    const originalNotif = Object.getOwnPropertyDescriptor(globalThis, "Notification");
    Object.defineProperty(globalThis, "Notification", {
      value: {
        requestPermission: async () => {
          permissionRequested = true;
          return "granted";
        },
      },
      configurable: true,
    });

    try {
      expect(await registerServiceWorkerForOffline(60_000)).toBe(true);
      expect(registerArgs).toEqual(["/sw.js", { scope: "/" }]);
      expect(permissionRequested).toBe(false);
    } finally {
      restoreGlobal("navigator", originalNav);
      restoreGlobal("window", originalWin);
      restoreGlobal("Notification", originalNotif);
      resetSwUpdateCheckThrottleForTest();
    }
  });
});
