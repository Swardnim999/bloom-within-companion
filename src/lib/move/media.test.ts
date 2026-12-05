/**
 * Move & Flow Media Architecture Test Suite
 *
 * Validates:
 * 1. Placeholder media works cleanly with serene visual fallbacks.
 * 2. Image media renders with meaningful, accessible alt text.
 * 3. Video media supports poster images.
 * 4. Video media defaults to silent / muted playback (never autoplays with sound).
 * 5. Unknown, unapproved, or missing media safely falls back to placeholder.
 * 6. Media source values remain strictly provider-independent.
 * 7. Storage path abstraction and URL resolver functions operate deterministically.
 * 8. Review state gating prevents unapproved media from rendering as active instructional content.
 * 9. Catalog backward compatibility is preserved.
 */

import { describe, it, expect } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  type Activity,
  type MoveMediaAsset,
  type MoveMediaSource,
  type MoveMediaType,
  type MoveMediaStatus,
  isMoveMediaAsset,
  isMediaApproved,
  buildMoveMediaPath,
  parseMoveMediaPath,
  buildStandardAssetPaths,
  createSupabaseStorageUrlResolver,
  createPublicMediaUrlResolver,
  defaultPublicMediaUrlResolver,
  APPROVED_PUBLIC_MOVE_MEDIA_FILES,
  resolveMediaUrl,
  resolveActivityMedia,
  MOVE_ACTIVITY_CATALOG,
} from "./index";
import { MoveMedia } from "@/components/move/MoveMedia";

describe("Move & Flow — Media Architecture & Contracts", () => {
  const samplePlaceholderActivity: Activity = {
    ...MOVE_ACTIVITY_CATALOG[0],
    id: "move-synthetic-placeholder",
    name: "Synthetic Placeholder Activity",
    media: {
      type: "placeholder",
      altText: "Synthetic serene placeholder illustration",
    },
    mediaAssets: undefined,
  };
  const sampleActivity = samplePlaceholderActivity;

  const sampleApprovedVideoAsset: MoveMediaAsset = {
    id: "media-cat-cow-vid-1",
    activityId: "move-gentle-cat-cow",
    source: "bloom_ai",
    type: "video",
    storagePath: "move-media/move-gentle-cat-cow/v1/demo.mp4",
    posterPath: "move-media/move-gentle-cat-cow/v1/poster.webp",
    durationSeconds: 12,
    mimeType: "video/mp4",
    altText: "Instructor gently moving through spinal extension and flexion on all fours",
    isPrimary: true,
    version: 1,
    status: "approved",
    createdAt: "2026-03-01T00:00:00Z",
  };

  const sampleApprovedImageAsset: MoveMediaAsset = {
    id: "media-childs-pose-img-1",
    activityId: "move-restorative-childs-pose",
    source: "bloom_owned",
    type: "image",
    storagePath: "move-media/move-restorative-childs-pose/v1/hero.webp",
    altText: "Restorative child's pose supported with soft cushions and bolster",
    isPrimary: true,
    version: 1,
    status: "approved",
    createdAt: "2026-03-01T00:00:00Z",
  };

  /* ─── 1. Placeholder Media ───────────────────────────────────────────────── */
  describe("1. Placeholder media works", () => {
    it("renders tranquil placeholder by default without external media URLs or media tags", () => {
      const html = renderToStaticMarkup(
        React.createElement(MoveMedia, {
          activity: samplePlaceholderActivity,
          aspectRatio: "video",
        }),
      );

      expect(html).toContain('data-media-type="placeholder"');
      expect(html).toContain('role="img"');
      expect(html).toContain(samplePlaceholderActivity.name);
      expect(html).not.toContain("<video");
      expect(html).not.toContain("<img");
      expect(html).not.toContain('src="');
      expect(html).not.toContain("https://");
    });

    it("renders decorative calm SVG waves and category badge in placeholder", () => {
      const html = renderToStaticMarkup(
        React.createElement(MoveMedia, {
          title: "Gentle Flow",
          category: "yoga",
          durationMinutes: 5,
        }),
      );

      expect(html).toContain("<svg");
      expect(html).toContain("yoga");
      expect(html).toContain("5 min");
    });
  });

  /* ─── 2. Image Media & Accessibility ─────────────────────────────────────── */
  describe("2. Image media has alt text", () => {
    it("renders img tag with descriptive alt text when image URL is resolved", () => {
      const mockResolver = (path: string) => `https://storage.bloom.internal/${path}`;

      const html = renderToStaticMarkup(
        React.createElement(MoveMedia, {
          media: sampleApprovedImageAsset,
          urlResolver: mockResolver,
        }),
      );

      expect(html).toContain('data-media-type="image"');
      expect(html).toContain("<img");
      expect(html).toContain("Restorative child");
      expect(html).toContain("supported with soft cushions and bolster");
      expect(html).toContain(
        'src="https://storage.bloom.internal/move-media/move-restorative-childs-pose/v1/hero.webp"',
      );
    });

    it("supports direct mediaUrl and explicit altText for static images", () => {
      const html = renderToStaticMarkup(
        React.createElement(MoveMedia, {
          mediaType: "image",
          mediaUrl: "/assets/move/sample-pose.webp",
          altText: "Supported reclining pose on yoga mat",
          title: "Reclining Pose",
        }),
      );

      expect(html).toContain("<img");
      expect(html).toContain('src="/assets/move/sample-pose.webp"');
      expect(html).toContain('alt="Supported reclining pose on yoga mat"');
    });
  });

  /* ─── 3. Video Media & Poster ────────────────────────────────────────────── */
  describe("3. Video media can specify a poster", () => {
    it("renders video element with poster attribute when poster URL is resolved", () => {
      const mockResolver = (path: string) => `https://storage.bloom.internal/${path}`;

      const html = renderToStaticMarkup(
        React.createElement(MoveMedia, {
          media: sampleApprovedVideoAsset,
          urlResolver: mockResolver,
        }),
      );

      expect(html).toContain('data-media-type="video"');
      expect(html).toContain("<video");
      expect(html).toContain(
        'src="https://storage.bloom.internal/move-media/move-gentle-cat-cow/v1/demo.mp4"',
      );
      expect(html).toContain(
        'poster="https://storage.bloom.internal/move-media/move-gentle-cat-cow/v1/poster.webp"',
      );
    });

    it("supports direct mediaUrl and posterUrl props", () => {
      const html = renderToStaticMarkup(
        React.createElement(MoveMedia, {
          mediaType: "video",
          mediaUrl: "/media/demo.mp4",
          posterUrl: "/media/poster.webp",
          title: "Cat Cow Demo",
        }),
      );

      expect(html).toContain("<video");
      expect(html).toContain('src="/media/demo.mp4"');
      expect(html).toContain('poster="/media/poster.webp"');
    });
  });

  /* ─── 4. Silent Video Defaults ───────────────────────────────────────────── */
  describe("4. Video defaults to muted/silent behavior", () => {
    it("renders video with muted and playsInline attributes by default", () => {
      const html = renderToStaticMarkup(
        React.createElement(MoveMedia, {
          mediaType: "video",
          mediaUrl: "/media/demo.mp4",
        }),
      );

      expect(html).toContain("<video");
      expect(html.toLowerCase()).toContain("muted");
      expect(html.toLowerCase()).toContain("playsinline");
    });

    it("strictly preserves muted when autoPlay is enabled", () => {
      const html = renderToStaticMarkup(
        React.createElement(MoveMedia, {
          mediaType: "video",
          mediaUrl: "/media/demo.mp4",
          autoPlay: true,
          muted: false, // Attempt to unmute with autoplay
        }),
      );

      // AutoPlay invariant: never autoplay with sound
      expect(html.toLowerCase()).toContain("muted");
      expect(html.toLowerCase()).toContain("autoplay");
    });
  });

  /* ─── 5. Safe Fallbacks ──────────────────────────────────────────────────── */
  describe("5. Unknown/missing media falls back safely", () => {
    it("falls back to placeholder when video has no URL and no resolver", () => {
      const html = renderToStaticMarkup(
        React.createElement(MoveMedia, {
          media: sampleApprovedVideoAsset,
          // No urlResolver provided, storage path unresolved
        }),
      );

      expect(html).toContain('data-media-type="placeholder"');
      expect(html).not.toContain("<video");
    });

    it("falls back to placeholder when media is unapproved draft", () => {
      const draftAsset: MoveMediaAsset = {
        ...sampleApprovedVideoAsset,
        status: "draft",
      };

      const mockResolver = (path: string) => `https://storage.bloom.internal/${path}`;
      const html = renderToStaticMarkup(
        React.createElement(MoveMedia, {
          media: draftAsset,
          urlResolver: mockResolver,
        }),
      );

      // Draft must NOT be shown as live video
      expect(html).toContain('data-media-type="placeholder"');
      expect(html).not.toContain("<video");
    });

    it("falls back to placeholder when media is archived", () => {
      const archivedAsset: MoveMediaAsset = {
        ...sampleApprovedVideoAsset,
        status: "archived",
      };

      const mockResolver = (path: string) => `https://storage.bloom.internal/${path}`;
      const html = renderToStaticMarkup(
        React.createElement(MoveMedia, {
          media: archivedAsset,
          urlResolver: mockResolver,
        }),
      );

      expect(html).toContain('data-media-type="placeholder"');
      expect(html).not.toContain("<video");
    });
  });

  /* ─── 6. Provider-Independent Architecture ───────────────────────────────── */
  describe("6. Media source values remain provider-independent", () => {
    it("supports all required domain sources cleanly", () => {
      const validSources: MoveMediaSource[] = [
        "placeholder",
        "bloom_ai",
        "bloom_owned",
        "licensed_stock",
      ];

      for (const source of validSources) {
        const asset: MoveMediaAsset = {
          id: `asset-${source}`,
          activityId: "move-test",
          source,
          type: "video",
          storagePath: `move-media/move-test/v1/demo.mp4`,
          altText: "Test movement",
          isPrimary: true,
          version: 1,
          status: "approved",
        };

        expect(isMoveMediaAsset(asset)).toBe(true);
        expect(asset.source).toBe(source);
      }
    });

    it("distinguishes bloom_ai from bloom_owned without vendor coupling", () => {
      const aiAsset: MoveMediaAsset = {
        ...sampleApprovedVideoAsset,
        source: "bloom_ai",
      };
      const ownedAsset: MoveMediaAsset = {
        ...sampleApprovedVideoAsset,
        source: "bloom_owned",
      };
      const stockAsset: MoveMediaAsset = {
        ...sampleApprovedVideoAsset,
        source: "licensed_stock",
      };

      expect(aiAsset.source).toBe("bloom_ai");
      expect(ownedAsset.source).toBe("bloom_owned");
      expect(stockAsset.source).toBe("licensed_stock");

      // Verify no provider specific properties exist on MoveMediaAsset
      const record = aiAsset as unknown as Record<string, unknown>;
      expect(record.provider).toBeUndefined();
      expect(record.model).toBeUndefined();
    });

    it("reflects media source in data attribute on container", () => {
      const mockResolver = (p: string) => `https://storage.bloom.internal/${p}`;

      const htmlAi = renderToStaticMarkup(
        React.createElement(MoveMedia, {
          media: sampleApprovedVideoAsset,
          urlResolver: mockResolver,
        }),
      );
      expect(htmlAi).toContain('data-media-source="bloom_ai"');

      const htmlOwned = renderToStaticMarkup(
        React.createElement(MoveMedia, {
          media: sampleApprovedImageAsset,
          urlResolver: mockResolver,
        }),
      );
      expect(htmlOwned).toContain('data-media-source="bloom_owned"');
    });
  });

  /* ─── 7. Storage Path & URL Resolvers ────────────────────────────────────── */
  describe("7. Storage Path & URL Resolvers", () => {
    it("builds canonical storage paths correctly", () => {
      const path = buildMoveMediaPath({
        activityId: "move-cat-cow",
        version: 1,
        filename: "demo.mp4",
      });
      expect(path).toBe("move-media/move-cat-cow/v1/demo.mp4");
    });

    it("parses canonical storage paths accurately", () => {
      const parsed = parseMoveMediaPath("move-media/move-cat-cow/v2/poster.webp");
      expect(parsed).toEqual({
        bucket: "move-media",
        activityId: "move-cat-cow",
        version: 2,
        filename: "poster.webp",
      });
    });

    it("returns null for malformed storage paths", () => {
      expect(parseMoveMediaPath("")).toBeNull();
      expect(parseMoveMediaPath("invalid/path")).toBeNull();
      expect(parseMoveMediaPath("move-media/move-cat-cow/no-version/demo.mp4")).toBeNull();
    });

    it("provides standard asset paths for an activity version", () => {
      const paths = buildStandardAssetPaths("move-butterfly", 1);
      expect(paths.videoPath).toBe("move-media/move-butterfly/v1/demo.mp4");
      expect(paths.posterPath).toBe("move-media/move-butterfly/v1/poster.webp");
      expect(paths.thumbnailPath).toBe("move-media/move-butterfly/v1/thumbnail.webp");
    });

    it("createSupabaseStorageUrlResolver resolves public storage URLs safely", () => {
      const resolver = createSupabaseStorageUrlResolver({
        supabaseUrl: "https://project-id.supabase.co",
      });

      const url = resolver("move-media/move-cat-cow/v1/demo.mp4");
      expect(url).toBe(
        "https://project-id.supabase.co/storage/v1/object/public/move-media/move-cat-cow/v1/demo.mp4",
      );
    });

    it("createSupabaseStorageUrlResolver safely returns null when supabaseUrl is not configured", () => {
      const resolver = createSupabaseStorageUrlResolver({});
      expect(resolver("move-media/move-cat-cow/v1/demo.mp4")).toBeNull();
    });

    it("resolveMediaUrl safely falls back to null without resolver", () => {
      expect(resolveMediaUrl("move-media/move-cat-cow/v1/demo.mp4")).toBeNull();
      expect(resolveMediaUrl(null)).toBeNull();
    });

    it("sanitizes path traversal sequences in buildMoveMediaPath", () => {
      const pathWithTraversal = buildMoveMediaPath({
        activityId: "../../etc/shadow",
        version: 1,
        filename: "../../malicious.mp4",
      });
      expect(pathWithTraversal).toBe("move-media/etc-shadow/v1/malicious.mp4");
      expect(pathWithTraversal).not.toContain("..");
    });

    it("rejects path traversal in parseMoveMediaPath", () => {
      expect(parseMoveMediaPath("move-media/../v1/demo.mp4")).toBeNull();
      expect(parseMoveMediaPath("move-media/move-cat-cow/v1/../secret.mp4")).toBeNull();
      expect(parseMoveMediaPath("move-media/move-cat-cow/v1/demo.mp4/extra")).toBeNull();
    });

    it("createSupabaseStorageUrlResolver rejects paths containing traversal", () => {
      const resolver = createSupabaseStorageUrlResolver({
        supabaseUrl: "https://project-id.supabase.co",
      });
      expect(resolver("move-media/../../etc/passwd")).toBeNull();
    });
  });

  /* ─── 8. Review State / Approval Contract ────────────────────────────────── */
  describe("8. Review State / Approval Contract", () => {
    it("isMediaApproved verifies approved status correctly", () => {
      expect(isMediaApproved(sampleApprovedVideoAsset)).toBe(true);
      expect(isMediaApproved({ ...sampleApprovedVideoAsset, status: "draft" })).toBe(false);
      expect(isMediaApproved({ ...sampleApprovedVideoAsset, status: "archived" })).toBe(false);
    });

    it("isMediaApproved accepts catalog placeholder by default", () => {
      expect(isMediaApproved({ type: "placeholder" })).toBe(true);
    });
  });

  /* ─── 9. URL Scheme Security & Malformed Metadata ────────────────────────── */
  describe("9. URL Scheme Security & Validation", () => {
    it("rejects unsafe javascript: or data: URL schemes and falls back to placeholder", () => {
      const htmlJs = renderToStaticMarkup(
        React.createElement(MoveMedia, {
          mediaType: "video",
          mediaUrl: "javascript:alert('xss')",
          title: "XSS Attempt",
        }),
      );
      expect(htmlJs).toContain('data-media-type="placeholder"');
      expect(htmlJs).not.toContain("<video");
      expect(htmlJs).not.toContain("javascript:");

      const htmlImg = renderToStaticMarkup(
        React.createElement(MoveMedia, {
          mediaType: "image",
          mediaUrl: "data:text/html,<script>alert(1)</script>",
          title: "Data URL Attempt",
        }),
      );
      expect(htmlImg).toContain('data-media-type="placeholder"');
      expect(htmlImg).not.toContain("<img");
    });

    it("rejects empty string metadata in isMoveMediaAsset", () => {
      expect(isMoveMediaAsset({ ...sampleApprovedVideoAsset, id: "" })).toBe(false);
      expect(isMoveMediaAsset({ ...sampleApprovedVideoAsset, activityId: "   " })).toBe(false);
      expect(isMoveMediaAsset({ ...sampleApprovedVideoAsset, storagePath: "" })).toBe(false);
    });
  });

  /* ─── 10. Multi-Asset & Consistency Resolution ───────────────────────────── */
  describe("10. Multi-Asset & Consistency Resolution", () => {
    it("resolveActivityMedia resolves approved primary asset from mediaAssets when media is placeholder", () => {
      const activityWithAssets = {
        ...sampleActivity,
        media: { type: "placeholder" as const, altText: "Placeholder" },
        mediaAssets: [sampleApprovedVideoAsset],
      };

      const resolved = resolveActivityMedia(activityWithAssets);
      expect(resolved).toBeDefined();
      expect(resolved?.type).toBe("video");
      expect((resolved as MoveMediaAsset).id).toBe(sampleApprovedVideoAsset.id);
    });

    it("resolveActivityMedia handles null or undefined activity safely", () => {
      expect(resolveActivityMedia(null)).toBeUndefined();
      expect(resolveActivityMedia(undefined)).toBeUndefined();
    });

    it("MoveMedia renders approved video from activity.mediaAssets", () => {
      const mockResolver = (p: string) => `https://storage.bloom.internal/${p}`;
      const activityWithAssets = {
        ...sampleActivity,
        media: { type: "placeholder" as const, altText: "Placeholder" },
        mediaAssets: [sampleApprovedVideoAsset],
      };

      const html = renderToStaticMarkup(
        React.createElement(MoveMedia, {
          activity: activityWithAssets,
          urlResolver: mockResolver,
        }),
      );

      expect(html).toContain('data-media-type="video"');
      expect(html).toContain("<video");
      expect(html).toContain(sampleApprovedVideoAsset.storagePath);
    });
  });

  /* ─── 11. Existing Catalog Compatibility ─────────────────────────────────── */
  describe("11. Catalog compatibility is preserved", () => {
    it("every catalog item satisfies ActivityMedia contract", () => {
      for (const activity of MOVE_ACTIVITY_CATALOG) {
        expect(activity.media.type).toBe("placeholder");
        expect(typeof activity.media.altText).toBe("string");
      }
    });
  });

  /* ─── 12. Five Approved Move & Flow Video Assets ─────────────────────────── */
  describe("12. Approved Move & Flow Media Assets (Videos & Infographic Integration)", () => {
    const approvedVideoMappings = [
      {
        activityId: "move-gentle-cat-cow",
        activityName: "Gentle Cat-Cow Flow",
        filename: "cat-cow-v3.mp4",
        expectedStoragePath: "move-media/move-gentle-cat-cow/v1/cat-cow-v3.mp4",
        expectedUrl: "/move-media/cat-cow-v3.mp4",
      },
      {
        activityId: "move-restorative-childs-pose",
        activityName: "Restorative Child's Pose with Cushion",
        filename: "childs-pose.mp4",
        expectedStoragePath: "move-media/move-restorative-childs-pose/v1/childs-pose.mp4",
        expectedUrl: "/move-media/childs-pose.mp4",
      },
      {
        activityId: "move-chair-sit-to-stand",
        activityName: "Chair Sit-to-Stand Squats",
        filename: "chair-sit-to-stand.mp4",
        expectedStoragePath: "move-media/move-chair-sit-to-stand/v1/chair-sit-to-stand.mp4",
        expectedUrl: "/move-media/chair-sit-to-stand.mp4",
      },
      {
        activityId: "move-wall-pushups",
        activityName: "Wall Push-Ups & Chest Expansion",
        filename: "wall-push-ups.mp4",
        expectedStoragePath: "move-media/move-wall-pushups/v1/wall-push-ups.mp4",
        expectedUrl: "/move-media/wall-push-ups.mp4",
      },
      {
        activityId: "move-supine-glute-bridges",
        activityName: "Supine Gentle Glute Bridges",
        filename: "glute-bridges.mp4",
        expectedStoragePath: "move-media/move-supine-glute-bridges/v1/glute-bridges.mp4",
        expectedUrl: "/move-media/glute-bridges.mp4",
      },
      {
        activityId: "move-legs-up-the-wall",
        activityName: "Legs Up the Wall (Viparita Karani)",
        filename: "legs-up-the-wall.mp4",
        expectedStoragePath: "move-media/move-legs-up-the-wall/v1/legs-up-the-wall.mp4",
        expectedUrl: "/move-media/legs-up-the-wall.mp4",
      },
      {
        activityId: "move-reclining-butterfly",
        activityName: "Reclining Butterfly with Support",
        filename: "reclining-butterfly.mp4",
        expectedStoragePath: "move-media/move-reclining-butterfly/v1/reclining-butterfly.mp4",
        expectedUrl: "/move-media/reclining-butterfly.mp4",
      },
      {
        activityId: "move-mindful-breathing-stroll",
        activityName: "Mindful Gentle Walk",
        filename: "mindful-gentle-walk.mp4",
        expectedStoragePath: "move-media/move-mindful-breathing-stroll/v1/mindful-gentle-walk.mp4",
        expectedUrl: "/move-media/mindful-gentle-walk.mp4",
      },
      {
        activityId: "move-seated-torso-twists",
        activityName: "Seated Gentle Torso Twists",
        filename: "seated-gentle-torso-twists.mp4",
        expectedStoragePath: "move-media/move-seated-torso-twists/v1/seated-gentle-torso-twists.mp4",
        expectedUrl: "/move-media/seated-gentle-torso-twists.mp4",
      },
      {
        activityId: "move-low-lunge-hip-opener",
        activityName: "Low Lunge Gentle Hip Stretch",
        filename: "low-lunge-gentle-hip-stretch.mp4",
        expectedStoragePath: "move-media/move-low-lunge-hip-opener/v1/low-lunge-gentle-hip-stretch.mp4",
        expectedUrl: "/move-media/low-lunge-gentle-hip-stretch.mp4",
      },
      {
        activityId: "move-crescent-side-stretch",
        activityName: "Standing Crescent Side Bend",
        filename: "standing-crescent-side-bend.mp4",
        expectedStoragePath: "move-media/move-crescent-side-stretch/v1/standing-crescent-side-bend.mp4",
        expectedUrl: "/move-media/standing-crescent-side-bend.mp4",
      },
      {
        activityId: "move-supported-tree-pose",
        activityName: "Supported Tree Pose (Vrksasana)",
        filename: "supported-tree-pose.mp4",
        expectedStoragePath: "move-media/move-supported-tree-pose/v1/supported-tree-pose.mp4",
        expectedUrl: "/move-media/supported-tree-pose.mp4",
      },
      {
        activityId: "move-classical-sun-flow-slow",
        activityName: "Slow-Paced Classical Sun Flow",
        filename: "slow-paced-classical-sun-flow.mp4",
        expectedStoragePath: "move-media/move-classical-sun-flow-slow/v1/slow-paced-classical-sun-flow.mp4",
        expectedUrl: "/move-media/slow-paced-classical-sun-flow.mp4",
      },
      {
        activityId: "move-morning-mobility-flow",
        activityName: "Energizing Morning Mobility Flow",
        filename: "energizing-morning-mobility-flow.mp4",
        expectedStoragePath: "move-media/move-morning-mobility-flow/v1/energizing-morning-mobility-flow.mp4",
        expectedUrl: "/move-media/energizing-morning-mobility-flow.mp4",
      },
      {
        activityId: "move-neck-shoulder-unwind",
        activityName: "Neck & Shoulder Gentle Unwind",
        filename: "neck-shoulder-gentle-unwind.mp4",
        expectedStoragePath: "move-media/move-neck-shoulder-unwind/v1/neck-shoulder-gentle-unwind.mp4",
        expectedUrl: "/move-media/neck-shoulder-gentle-unwind.mp4",
      },
      {
        activityId: "move-chair-gentle-reset",
        activityName: "Desk & Chair Gentle Reset",
        filename: "desk-chair-gentle-reset.mp4",
        expectedStoragePath: "move-media/move-chair-gentle-reset/v1/desk-chair-gentle-reset.mp4",
        expectedUrl: "/move-media/desk-chair-gentle-reset.mp4",
      },
      {
        activityId: "move-breath-body-grounding",
        activityName: "Breath & Body Grounding",
        filename: "breath-body-grounding.mp4",
        expectedStoragePath: "move-media/move-breath-body-grounding/v1/breath-body-grounding.mp4",
        expectedUrl: "/move-media/breath-body-grounding.mp4",
      },
      {
        activityId: "move-ankle-calf-mobility",
        activityName: "Ankle Circles & Calf Pumps",
        filename: "ankle-circles-calf-pumps.mp4",
        expectedStoragePath: "move-media/move-ankle-calf-mobility/v1/ankle-circles-calf-pumps.mp4",
        expectedUrl: "/move-media/ankle-circles-calf-pumps.mp4",
      },
      {
        activityId: "move-supported-bird-dog",
        activityName: "Supported Bird-Dog Extension",
        filename: "supported-bird-dog-extension.mp4",
        expectedStoragePath: "move-media/move-supported-bird-dog/v1/supported-bird-dog-extension.mp4",
        expectedUrl: "/move-media/supported-bird-dog-extension.mp4",
      },
    ] as const;

    const approvedImageMappings = [
      {
        activityId: "move-pelvic-clock-tilts",
        activityName: "Supine Pelvic Tilts",
        filename: "supine-pelvic-tilts.png",
        expectedStoragePath: "move-media/move-pelvic-clock-tilts/v1/supine-pelvic-tilts.png",
        expectedUrl: "/move-media/supine-pelvic-tilts.png",
      },
    ] as const;

    it("verifies all approved filenames exist in APPROVED_PUBLIC_MOVE_MEDIA_FILES while preserving the initial 8", () => {
      expect(APPROVED_PUBLIC_MOVE_MEDIA_FILES).toEqual([
        "cat-cow-v3.mp4",
        "childs-pose.mp4",
        "chair-sit-to-stand.mp4",
        "wall-push-ups.mp4",
        "glute-bridges.mp4",
        "legs-up-the-wall.mp4",
        "reclining-butterfly.mp4",
        "supine-pelvic-tilts.png",
        "mindful-gentle-walk.mp4",
        "seated-gentle-torso-twists.mp4",
        "standing-crescent-side-bend.mp4",
        "supported-tree-pose.mp4",
        "low-lunge-gentle-hip-stretch.mp4",
        "neck-shoulder-gentle-unwind.mp4",
        "ankle-circles-calf-pumps.mp4",
        "breath-body-grounding.mp4",
        "desk-chair-gentle-reset.mp4",
        "energizing-morning-mobility-flow.mp4",
        "slow-paced-classical-sun-flow.mp4",
        "supported-bird-dog-extension.mp4",
      ]);
      expect(APPROVED_PUBLIC_MOVE_MEDIA_FILES.length).toBe(20);
    });

    it("covers all 20 unique catalog activities with 19 approved videos, 1 infographic, valid public files, and zero duplicates", () => {
      expect(MOVE_ACTIVITY_CATALOG.length).toBe(20);
      expect(approvedVideoMappings.length).toBe(19);
      expect(approvedImageMappings.length).toBe(1);

      const resolvedUrls = new Set<string>();
      const storagePaths = new Set<string>();
      const activityIds = new Set<string>();
      const publicMoveMediaDir = path.resolve(process.cwd(), "public", "move-media");

      for (const activity of MOVE_ACTIVITY_CATALOG) {
        expect(activityIds.has(activity.id)).toBe(false);
        activityIds.add(activity.id);

        const resolved = resolveActivityMedia(activity);
        expect(resolved).toBeDefined();
        expect(isMoveMediaAsset(resolved)).toBe(true);
        if (!isMoveMediaAsset(resolved)) continue;

        expect(resolved.status).toBe("approved");
        expect(storagePaths.has(resolved.storagePath)).toBe(false);
        storagePaths.add(resolved.storagePath);

        const url = resolveMediaUrl(resolved.storagePath);
        expect(typeof url).toBe("string");
        expect(url!.length).toBeGreaterThan(0);
        expect(url!.startsWith("/move-media/")).toBe(true);
        expect(resolvedUrls.has(url!)).toBe(false);
        resolvedUrls.add(url!);

        const filename = url!.replace("/move-media/", "");
        expect(fs.existsSync(path.join(publicMoveMediaDir, filename))).toBe(true);
      }

      expect(activityIds.size).toBe(20);
      expect(resolvedUrls.size).toBe(20);
    });

    it("verifies all approved video and image activities exist in MOVE_ACTIVITY_CATALOG with exact IDs", () => {
      for (const mapping of [...approvedVideoMappings, ...approvedImageMappings]) {
        const activity = MOVE_ACTIVITY_CATALOG.find((a) => a.id === mapping.activityId);
        expect(activity).toBeDefined();
        expect(activity?.name).toBe(mapping.activityName);
      }
    });

    it("verifies each of the approved video activities has valid MoveMediaAsset metadata", () => {
      for (const mapping of approvedVideoMappings) {
        const activity = MOVE_ACTIVITY_CATALOG.find((a) => a.id === mapping.activityId)!;
        expect(activity.mediaAssets).toBeDefined();
        expect(activity.mediaAssets!.length).toBeGreaterThanOrEqual(1);

        const asset = activity.mediaAssets![0];
        expect(isMoveMediaAsset(asset)).toBe(true);
        expect(asset.activityId).toBe(mapping.activityId);
        expect(asset.source).toBe("bloom_ai");
        expect(asset.type).toBe("video");
        expect(asset.status).toBe("approved");
        expect(asset.mimeType).toBe("video/mp4");
        expect(asset.version).toBe(1);
        expect(asset.isPrimary).toBe(true);
        expect(asset.storagePath).toBe(mapping.expectedStoragePath);
        expect(typeof asset.altText).toBe("string");
        expect(asset.altText.length).toBeGreaterThan(0);
      }
    });

    it("verifies the Supine Pelvic Tilts infographic has approved image MoveMediaAsset metadata", () => {
      for (const mapping of approvedImageMappings) {
        const activity = MOVE_ACTIVITY_CATALOG.find((a) => a.id === mapping.activityId)!;
        expect(activity.mediaAssets).toBeDefined();
        expect(activity.mediaAssets!.length).toBeGreaterThanOrEqual(1);

        const asset = activity.mediaAssets![0];
        expect(isMoveMediaAsset(asset)).toBe(true);
        expect(asset.activityId).toBe(mapping.activityId);
        expect(asset.source).toBe("bloom_owned");
        expect(asset.type).toBe("image");
        expect(asset.status).toBe("approved");
        expect(asset.mimeType).toBe("image/png");
        expect(asset.version).toBe(1);
        expect(asset.isPrimary).toBe(true);
        expect(asset.storagePath).toBe(mapping.expectedStoragePath);
        expect(typeof asset.altText).toBe("string");
        expect(asset.altText.length).toBeGreaterThan(0);
      }
    });

    it("resolves primary approved media asset via resolveActivityMedia for all approved activities", () => {
      for (const mapping of approvedVideoMappings) {
        const activity = MOVE_ACTIVITY_CATALOG.find((a) => a.id === mapping.activityId)!;
        const resolved = resolveActivityMedia(activity);

        expect(resolved).toBeDefined();
        expect(isMoveMediaAsset(resolved)).toBe(true);
        if (isMoveMediaAsset(resolved)) {
          expect(resolved.type).toBe("video");
          expect(resolved.status).toBe("approved");
          expect(resolved.source).toBe("bloom_ai");
          expect(resolved.storagePath).toBe(mapping.expectedStoragePath);
        }
      }

      for (const mapping of approvedImageMappings) {
        const activity = MOVE_ACTIVITY_CATALOG.find((a) => a.id === mapping.activityId)!;
        const resolved = resolveActivityMedia(activity);

        expect(resolved).toBeDefined();
        expect(isMoveMediaAsset(resolved)).toBe(true);
        if (isMoveMediaAsset(resolved)) {
          expect(resolved.type).toBe("image");
          expect(resolved.status).toBe("approved");
          expect(resolved.source).toBe("bloom_owned");
          expect(resolved.storagePath).toBe(mapping.expectedStoragePath);
        }
      }
    });

    it("resolves clean public/local URLs via createPublicMediaUrlResolver", () => {
      const resolver = createPublicMediaUrlResolver();

      for (const mapping of [...approvedVideoMappings, ...approvedImageMappings]) {
        const url = resolver(mapping.expectedStoragePath);
        expect(url).toBe(mapping.expectedUrl);
      }
    });

    it("resolves public URLs by default via resolveMediaUrl without custom resolver", () => {
      for (const mapping of [...approvedVideoMappings, ...approvedImageMappings]) {
        const url = resolveMediaUrl(mapping.expectedStoragePath);
        expect(url).toBe(mapping.expectedUrl);
      }
    });

    it("supports flat bucket paths in createPublicMediaUrlResolver", () => {
      const resolver = createPublicMediaUrlResolver();
      for (const mapping of [...approvedVideoMappings, ...approvedImageMappings]) {
        const flatPath = `move-media/${mapping.filename}`;
        expect(resolver(flatPath)).toBe(mapping.expectedUrl);
      }
    });

    it("supports custom basePath in createPublicMediaUrlResolver", () => {
      const resolver = createPublicMediaUrlResolver({ basePath: "/custom-media" });
      const url = resolver("move-media/move-gentle-cat-cow/v1/cat-cow-v3.mp4");
      expect(url).toBe("/custom-media/cat-cow-v3.mp4");
    });

    it("safely returns null for unknown files when requireKnownAsset is true", () => {
      const resolver = createPublicMediaUrlResolver({ requireKnownAsset: true });
      expect(resolver("move-media/move-unknown/v1/unknown.mp4")).toBeNull();
      expect(resolver("move-media/unknown.mp4")).toBeNull();
    });

    it("safely returns null for path traversal attempts in public resolver", () => {
      const resolver = createPublicMediaUrlResolver();
      expect(resolver("move-media/../../cat-cow-v3.mp4")).toBeNull();
      expect(resolver("/move-media/../secret.mp4")).toBeNull();
    });

    it("renders real video element in MoveMedia for each of the approved video activities", () => {
      for (const mapping of approvedVideoMappings) {
        const activity = MOVE_ACTIVITY_CATALOG.find((a) => a.id === mapping.activityId)!;
        const html = renderToStaticMarkup(
          React.createElement(MoveMedia, {
            activity,
            aspectRatio: "video",
          }),
        );

        // Real video loads
        expect(html).toContain('data-media-type="video"');
        expect(html).toContain('data-media-source="bloom_ai"');
        expect(html).toContain("<video");
        expect(html).toContain(`src="${mapping.expectedUrl}"`);
        expect(html.toLowerCase()).toContain("muted");
        expect(html.toLowerCase()).toContain("playsinline");

        // Placeholder is NOT shown when real video exists
        expect(html).not.toContain('data-media-type="placeholder"');
      }
    });

    it("renders infographic image in MoveMedia with object-contain responsive sizing and accessible alt text", () => {
      for (const mapping of approvedImageMappings) {
        const activity = MOVE_ACTIVITY_CATALOG.find((a) => a.id === mapping.activityId)!;
        const html = renderToStaticMarkup(
          React.createElement(MoveMedia, {
            activity,
            aspectRatio: "video",
          }),
        );

        // Real image loads
        expect(html).toContain('data-media-type="image"');
        expect(html).toContain('data-media-source="bloom_owned"');
        expect(html).toContain("<img");
        expect(html).toContain(`src="${mapping.expectedUrl}"`);
        expect(html).toContain("object-contain");
        expect(html).toContain(
          'alt="Instructional guide for Supine Pelvic Tilts showing starting position, tilting pelvis, holding briefly, and returning to neutral"',
        );

        // Does not render video tag or play button
        expect(html).not.toContain("<video");
        expect(html).not.toContain("lucide-play");

        // Placeholder is NOT shown
        expect(html).not.toContain('data-media-type="placeholder"');
      }
    });

    it("gracefully falls back to placeholder for a synthetic activity without approved media", () => {
      const noMediaHtml = renderToStaticMarkup(
        React.createElement(MoveMedia, {
          activity: samplePlaceholderActivity,
          aspectRatio: "video",
        }),
      );

      expect(noMediaHtml).toContain('data-media-type="placeholder"');
      expect(noMediaHtml).not.toContain("<video");
      expect(noMediaHtml).not.toContain("<img");

      const unapprovedSyntheticActivity: Activity = {
        ...samplePlaceholderActivity,
        id: "move-synthetic-draft",
        mediaAssets: [
          {
            ...sampleApprovedVideoAsset,
            id: "media-synthetic-draft-v1",
            activityId: "move-synthetic-draft",
            status: "draft",
          },
        ],
      };

      const draftMediaHtml = renderToStaticMarkup(
        React.createElement(MoveMedia, {
          activity: unapprovedSyntheticActivity,
          aspectRatio: "video",
        }),
      );

      expect(draftMediaHtml).toContain('data-media-type="placeholder"');
      expect(draftMediaHtml).not.toContain("<video");
      expect(draftMediaHtml).not.toContain("<img");
    });
  });
});
