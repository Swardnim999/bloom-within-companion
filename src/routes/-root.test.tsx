import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

describe("RootShell theme hydration guard", () => {
  it("scopes suppressHydrationWarning strictly to the root html element", () => {
    const src = readFileSync(resolve(process.cwd(), "src/routes/__root.tsx"), "utf8");
    expect(src).toContain('<html lang="en" className="dark" suppressHydrationWarning>');
    const matches = src.match(/suppressHydrationWarning/g) ?? [];
    expect(matches.length).toBe(1);
    expect(src).toContain("localStorage.getItem('bloom-theme')");
    expect(src).toContain("d.classList.remove('dark')");
  });
});
