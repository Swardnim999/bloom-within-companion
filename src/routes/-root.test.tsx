import { describe, expect, it } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

describe("RootShell theme hydration guard & PWA metadata", () => {
  it("scopes suppressHydrationWarning strictly to the root html element", () => {
    const src = readFileSync(resolve(process.cwd(), "src/routes/__root.tsx"), "utf8");
    expect(src).toContain('<html lang="en" className="dark" suppressHydrationWarning>');
    const matches = src.match(/suppressHydrationWarning/g) ?? [];
    expect(matches.length).toBe(1);
    expect(src).toContain("localStorage.getItem('bloom-theme')");
    expect(src).toContain("d.classList.remove('dark')");
  });

  it("declares PWA manifest, icons, favicon, viewport-fit=cover, and theme-color metadata", () => {
    const src = readFileSync(resolve(process.cwd(), "src/routes/__root.tsx"), "utf8");
    expect(src).toContain("viewport-fit=cover");
    expect(src).toContain('rel: "manifest", href: "/manifest.webmanifest"');
    expect(src).toContain('rel: "icon", href: "/favicon.ico"');
    expect(src).toContain('rel: "apple-touch-icon"');
    expect(src).toContain('name="theme-color" content="#21141e" media="(prefers-color-scheme: dark)"');
    expect(src).toContain('name="theme-color" content="#fcf5f4" media="(prefers-color-scheme: light)"');
    expect(src).toContain('name: "apple-mobile-web-app-title", content: "Bloom Within"');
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

    // Push-only service worker: permitted for Web Push, must NEVER intercept fetch or use Cache Storage
    const swPath = resolve(process.cwd(), "public/sw.js");
    expect(existsSync(swPath)).toBe(true);
    const swSource = readFileSync(swPath, "utf8");
    expect(swSource).not.toContain('addEventListener("fetch"');
    expect(swSource).not.toContain("caches.");
  });
});
