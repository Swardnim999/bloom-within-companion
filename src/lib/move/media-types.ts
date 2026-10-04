/**
 * Move & Flow Media Architecture Contract
 *
 * Provider-agnostic domain contracts for Move & Flow exercise media.
 * Designed to cleanly support:
 * 1. AI-generated instructional media (e.g., generated exercise demonstrations)
 * 2. Bloom-owned curated media
 * 3. Licensed stock instructional media
 * 4. Static images and video posters
 * 5. Silent demonstration video loops
 * 6. Tranquil fallback placeholders
 *
 * INVARIANTS:
 * - Completely provider-independent: No AI provider or vendor coupling.
 * - Instruction safety: Media requires review state ("approved") before user-facing playback.
 * - Silent by default: Video media defaults to muted playback.
 * - Accessibility: Meaningful alt text is required on all media assets.
 */

export type MoveMediaSource = "placeholder" | "bloom_ai" | "bloom_owned" | "licensed_stock";

export type MoveMediaType = "video" | "image";

export type MoveMediaStatus = "draft" | "approved" | "archived";

/**
 * Strongly typed media asset record.
 * Represents stored media metadata independent of generation source or storage provider.
 */
export interface MoveMediaAsset {
  readonly id: string;
  readonly activityId: string;
  readonly source: MoveMediaSource;
  readonly type: MoveMediaType;
  /** Storage path relative to the Move media bucket (e.g., "move-media/move-cat-cow/v1/demo.mp4") */
  readonly storagePath: string;
  /** Optional poster image reference for video assets */
  readonly posterPath?: string;
  /** Optional video or animation duration in seconds */
  readonly durationSeconds?: number;
  /** MIME type when known (e.g., "video/mp4", "image/webp") */
  readonly mimeType?: string;
  /** Descriptive, accessible visual description of the movement */
  readonly altText: string;
  /** Indicates if this is the primary demonstration asset for the activity */
  readonly isPrimary: boolean;
  /** Asset schema or content version */
  readonly version: number;
  /** Clinical/instructional review and approval status */
  readonly status: MoveMediaStatus;
  /** Creation ISO timestamp */
  readonly createdAt?: string;
}

/**
 * Backward-compatible placeholder media representation used in initial catalogs.
 */
export interface ActivityPlaceholderMedia {
  readonly type: "placeholder";
  readonly source?: "placeholder";
  readonly thumbnailUrl?: string;
  readonly altText?: string;
}

/**
 * Union media contract accepted by Activity domain entities.
 */
export type ActivityMedia = ActivityPlaceholderMedia | MoveMediaAsset;

/**
 * Type guard to check if an object is a full MoveMediaAsset.
 */
export function isMoveMediaAsset(media: unknown): media is MoveMediaAsset {
  if (!media || typeof media !== "object") return false;
  const m = media as Record<string, unknown>;
  return (
    typeof m.id === "string" &&
    m.id.trim().length > 0 &&
    typeof m.activityId === "string" &&
    m.activityId.trim().length > 0 &&
    typeof m.storagePath === "string" &&
    m.storagePath.trim().length > 0 &&
    (m.type === "video" || m.type === "image") &&
    (m.source === "bloom_ai" ||
      m.source === "bloom_owned" ||
      m.source === "licensed_stock" ||
      m.source === "placeholder") &&
    (m.status === "draft" || m.status === "approved" || m.status === "archived")
  );
}

/**
 * Evaluates whether a media asset is approved for user-facing instructional display.
 */
export function isMediaApproved(media: unknown): boolean {
  if (!media || typeof media !== "object") return false;
  if (!isMoveMediaAsset(media)) {
    // Plain placeholder is considered approved by default
    return (media as ActivityPlaceholderMedia).type === "placeholder";
  }
  return media.status === "approved";
}

/**
 * Resolves the primary active media asset for an activity.
 * If activity.media is already a MoveMediaAsset, returns it.
 * If activity.media is a placeholder but activity.mediaAssets has approved assets,
 * resolves the primary approved asset.
 * Otherwise returns activity.media (placeholder) or undefined.
 */
export function resolveActivityMedia(
  activity?: {
    media?: ActivityMedia;
    mediaAssets?: readonly MoveMediaAsset[];
  } | null,
): ActivityMedia | undefined {
  if (!activity) return undefined;
  if (activity.media && isMoveMediaAsset(activity.media)) {
    return activity.media;
  }
  if (activity.mediaAssets && activity.mediaAssets.length > 0) {
    const primaryApproved =
      activity.mediaAssets.find((a) => a.isPrimary && a.status === "approved") ??
      activity.mediaAssets.find((a) => a.status === "approved") ??
      activity.mediaAssets.find((a) => a.isPrimary) ??
      activity.mediaAssets[0];
    if (primaryApproved) return primaryApproved;
  }
  return activity.media;
}
