import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { MotionConfig } from "motion/react";
import { SignatureBloom } from "./SignatureBloom";
import { MoveCompletion } from "@/components/move/MoveCompletion";
import { MOVE_ACTIVITY_CATALOG } from "@/lib/move";
import {
  ORGANIC_EASE,
  SIGNATURE_BLOOM_TIMING,
  readDomReducedMotion,
} from "@/lib/motion/bloom-motion";

describe("Organic Bloom — SignatureBloom & Completion Polish", () => {
  const sampleActivity = MOVE_ACTIVITY_CATALOG[0];

  describe("1. Botanical SVG Geometry & Theme Tokens", () => {
    it("renders curved botanical SVG petals (zero ellipses) in 6 outer + 6 inner 30-deg offset layers", () => {
      const html = renderToStaticMarkup(React.createElement(SignatureBloom, { size: 150 }));

      expect(html).toContain('aria-hidden="true"');
      expect(html).toContain('viewBox="0 0 120 120"');
      expect(html).toContain("width:150px;height:150px");
      expect(html).toContain("max-width:42vw");
      expect(html).not.toContain("<ellipse");
      expect(html).toContain('data-bloom-layer="outer-petals"');
      expect(html).toContain('data-bloom-layer="inner-petals"');
      expect(html).toContain('data-bloom-layer="flower-centre"');

      // 6 outer petals (60° spacing) & 6 inner petals (30° offset) via nested SVG positioning groups
      for (const angle of [0, 60, 120, 180, 240, 300]) {
        expect(html).toContain(`transform="rotate(${angle}, 60, 60)"`);
      }
      for (const angle of [30, 90, 150, 210, 270, 330]) {
        expect(html).toContain(`transform="rotate(${angle}, 60, 60)"`);
      }

      // Theme design tokens & light/dark contrast classes preserved
      expect(html).toContain("var(--petal)");
      expect(html).toContain("var(--lavender)");
      expect(html).toContain("var(--blush)");
      expect(html).toContain("var(--peach)");
      expect(html).toContain("var(--primary)");
      expect(html).toContain("dark:[--sb-outer-mid:var(--lavender)]");
      expect(html).not.toContain("animate-pulse");

      // Central flower bud & aura are subtly visible immediately on frame 0 (SVG opacity attributes)
      expect(html).toContain('opacity="0.78"');
      expect(html).toContain('opacity="0.45"');
    });

    it("generates distinct SSR-safe SVG gradient IDs across multiple instances via useId()", () => {
      const html = renderToStaticMarkup(
        React.createElement(
          React.Fragment,
          null,
          React.createElement(SignatureBloom, { key: "a" }),
          React.createElement(SignatureBloom, { key: "b" }),
        ),
      );

      const auraMatches = [...html.matchAll(/id="([^"]+-bloom-aura)"/g)].map((m) => m[1]);
      expect(auraMatches.length).toBe(2);
      expect(auraMatches[0]).not.toBe(auraMatches[1]);
      expect(html).toContain(`url(#${auraMatches[0]})`);
      expect(html).toContain(`url(#${auraMatches[1]})`);
    });

    it("completes decorative choreography within the 1.8s–2.2s Organic Bloom budget", () => {
      const outerEnd =
        SIGNATURE_BLOOM_TIMING.outerPetalBaseDelay +
        5 * SIGNATURE_BLOOM_TIMING.outerPetalStagger +
        SIGNATURE_BLOOM_TIMING.outerPetalDuration;
      const innerEnd =
        SIGNATURE_BLOOM_TIMING.innerPetalBaseDelay +
        5 * SIGNATURE_BLOOM_TIMING.innerPetalStagger +
        SIGNATURE_BLOOM_TIMING.innerPetalDuration;
      const summaryEnd =
        SIGNATURE_BLOOM_TIMING.summaryCardDelay + SIGNATURE_BLOOM_TIMING.summaryCardDuration;

      expect(ORGANIC_EASE).toEqual([0.22, 1, 0.36, 1]);
      expect(outerEnd).toBeGreaterThanOrEqual(1.2);
      expect(outerEnd).toBeLessThanOrEqual(1.6);
      expect(innerEnd).toBeGreaterThanOrEqual(1.3);
      expect(innerEnd).toBeLessThanOrEqual(1.8);
      expect(summaryEnd).toBeGreaterThanOrEqual(1.8);
      expect(summaryEnd).toBeLessThanOrEqual(2.2);
    });
  });

  describe("2. Reduced Motion & OS Preference Support", () => {
    let origDocument: typeof globalThis.document;
    let origWindow: typeof globalThis.window;

    beforeEach(() => {
      origDocument = globalThis.document;
      origWindow = globalThis.window;
    });

    afterEach(() => {
      globalThis.document = origDocument;
      globalThis.window = origWindow;
    });

    it("renders static fully open blossom when reducedMotion prop override is true", () => {
      const html = renderToStaticMarkup(
        React.createElement(SignatureBloom, { reducedMotion: true }),
      );

      expect(html).toContain('data-signature-bloom="static"');
      expect(html).not.toContain('data-signature-bloom="animated"');
      expect(html).toContain('data-bloom-layer="outer-petals"');
      expect(html).toContain('data-bloom-layer="inner-petals"');
      expect(html).toContain('data-bloom-layer="flower-centre"');
    });

    it("renders static blossom via MotionConfig reducedMotion='always' (in-app setting parity)", () => {
      const html = renderToStaticMarkup(
        React.createElement(
          MotionConfig,
          { reducedMotion: "always" },
          React.createElement(SignatureBloom),
        ),
      );

      expect(html).toContain('data-signature-bloom="static"');
      expect(html).not.toContain('data-signature-bloom="animated"');
    });

    it("safely resolves readDomReducedMotion() in SSR, classList, and matchMedia environments", () => {
      // Pure SSR (neither document nor window defined)
      // @ts-expect-error test SSR global simulation
      globalThis.document = undefined;
      // @ts-expect-error test SSR global simulation
      globalThis.window = undefined;
      expect(readDomReducedMotion()).toBe(false);

      // In-app class toggle: html.bloom-reduced-motion
      globalThis.document = {
        documentElement: {
          classList: {
            contains: (cls: string) => cls === "bloom-reduced-motion",
          },
        },
      } as unknown as Document;
      expect(readDomReducedMotion()).toBe(true);

      // OS prefers-reduced-motion: reduce without in-app class
      globalThis.document = {
        documentElement: {
          classList: {
            contains: () => false,
          },
        },
      } as unknown as Document;
      globalThis.window = {
        matchMedia: (query: string) => ({
          matches: query === "(prefers-reduced-motion: reduce)",
        }),
      } as unknown as Window & typeof globalThis;
      expect(readDomReducedMotion()).toBe(true);
    });

    it("root layout uses MotionConfig='user' when app toggle is off and styles.css includes prefers-reduced-motion", () => {
      const rootSrc = readFileSync(resolve(process.cwd(), "src/routes/__root.tsx"), "utf8");
      const cssSrc = readFileSync(resolve(process.cwd(), "src/styles.css"), "utf8");

      expect(rootSrc).toContain(
        '<MotionConfig reducedMotion={settings.reducedMotion ? "always" : "user"}>',
      );
      expect(rootSrc).not.toContain('? "always" : "never"');
      expect(cssSrc).toContain("@media (prefers-reduced-motion: reduce)");
    });
  });

  describe("3. MoveCompletion Integration & Immediate Control Accessibility", () => {
    it("renders SignatureBloom alongside preserved completion copy and immediately interactive controls", () => {
      const html = renderToStaticMarkup(
        React.createElement(MoveCompletion, {
          activity: sampleActivity,
          onDone: () => {},
          onTryAnother: () => {},
        }),
      );

      expect(html).toContain('data-signature-bloom="animated"');
      expect(html).not.toContain("animate-pulse");
      expect(html).toContain("Flow complete 🌸");
      expect(html).toContain("Take a moment to notice how your body feels.");
      expect(html).toContain("Session Summary");
      expect(html).toContain(sampleActivity.name.replace(/'/g, "&#x27;"));
      expect(html).toContain("Gentle care for your day");

      // Interactive action controls stay visible and non-disabled from frame 0
      expect(html).toContain('aria-label="Done with flow and return home"');
      expect(html).toContain('aria-label="Try another flow"');
      expect(html).not.toContain('disabled=""');
    });

    it("renders settled text cleanly without hidden opacity when reduced motion is active via MotionConfig", () => {
      const html = renderToStaticMarkup(
        React.createElement(
          MotionConfig,
          { reducedMotion: "always" },
          React.createElement(MoveCompletion, {
            activity: sampleActivity,
            onDone: () => {},
            onTryAnother: () => {},
          }),
        ),
      );

      expect(html).toContain('data-signature-bloom="static"');
      expect(html).not.toContain("opacity:0");
      expect(html).toContain("Flow complete 🌸");
      expect(html).toContain("Done");
      expect(html).toContain("Try another flow");
    });
  });
});
