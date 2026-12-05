/**
 * Move & Flow Media Storage Abstraction
 *
 * Prepared storage path contracts and URL resolver abstractions for Move media.
 * Designed to integrate with Supabase Storage without hardcoding URLs, bucket
 * provisioning, or external network requests.
 *
 * Canonical Path Pattern:
 *   move-media/{activityId}/v{version}/{filename}
 *
 * Examples:
 *   move-media/move-cat-cow/v1/demo.mp4
 *   move-media/move-cat-cow/v1/poster.webp
 */

export const MOVE_MEDIA_BUCKET = "move-media";

export interface MoveMediaPathParams {
  readonly activityId: string;
  readonly version?: number;
  readonly filename: string;
  readonly bucket?: string;
}

export interface ParsedMoveMediaPath {
  readonly bucket: string;
  readonly activityId: string;
  readonly version: number;
  readonly filename: string;
}

/**
 * Builds a standardized canonical storage path for Move media assets.
 */
export function buildMoveMediaPath({
  activityId,
  version = 1,
  filename,
  bucket = MOVE_MEDIA_BUCKET,
}: MoveMediaPathParams): string {
  // Strip path traversal sequences and slashes from activityId
  const sanitizedActivityId = activityId
    .trim()
    .replace(/\\/g, "/")
    .replace(/\.\./g, "")
    .replace(/^\/+|\/+$/g, "")
    .replace(/\/+/g, "-");

  // Ensure filename is strictly a basename without path components or traversal
  const rawFilename = filename.trim().replace(/\\/g, "/");
  const baseFilename = rawFilename.substring(rawFilename.lastIndexOf("/") + 1);
  const sanitizedFilename = baseFilename.replace(/\.\./g, "");

  const v = Math.max(1, Math.floor(version));
  return `${bucket}/${sanitizedActivityId}/v${v}/${sanitizedFilename}`;
}

/**
 * Parses a canonical storage path into its constituent components.
 */
export function parseMoveMediaPath(path: string): ParsedMoveMediaPath | null {
  if (!path || typeof path !== "string") return null;

  // Disallow directory traversal sequences
  if (path.includes("..")) return null;

  const parts = path
    .trim()
    .replace(/^\/+|\/+$/g, "")
    .split("/");
  if (parts.length !== 4) return null;

  const [bucket, activityId, versionSegment, filename] = parts;
  if (!bucket || !activityId || !versionSegment || !filename) return null;

  // Validate activityId is a clean slug (no slashes or special directory chars)
  if (!/^[a-zA-Z0-9_-]+$/.test(activityId)) return null;

  // Validate filename is a clean single file name
  if (!/^[a-zA-Z0-9_.-]+$/.test(filename)) return null;

  const vMatch = versionSegment.match(/^v(\d+)$/i);
  if (!vMatch) return null;

  const version = parseInt(vMatch[1], 10);
  if (isNaN(version) || version < 1) return null;

  return {
    bucket,
    activityId,
    version,
    filename,
  };
}

/**
 * Standard asset file paths for an activity version.
 */
export function buildStandardAssetPaths(activityId: string, version = 1) {
  return {
    videoPath: buildMoveMediaPath({ activityId, version, filename: "demo.mp4" }),
    posterPath: buildMoveMediaPath({ activityId, version, filename: "poster.webp" }),
    thumbnailPath: buildMoveMediaPath({ activityId, version, filename: "thumbnail.webp" }),
  };
}

/**
 * Approved local public video files in public/move-media/
 */
export const APPROVED_PUBLIC_MOVE_MEDIA_FILES = Object.freeze([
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
] as const);

export type ApprovedPublicMoveMediaFile = (typeof APPROVED_PUBLIC_MOVE_MEDIA_FILES)[number];

export interface PublicMediaUrlResolverOptions {
  /** Base public web path prefix for Move media. Defaults to "/move-media" */
  readonly basePath?: string;
  /**
   * Restrict resolution only to known/approved local media files.
   * Defaults to true to avoid generating 404 URLs for non-existent assets.
   */
  readonly requireKnownAsset?: boolean;
}

/**
 * Function signature for resolving a storage path to a usable URL.
 * Allows injection of Supabase Storage public URL generators or mock resolvers in tests.
 */
export type MediaUrlResolver = (storagePath: string) => string | null;

/**
 * Factory for creating a local/public static media URL resolver.
 * Maps canonical storage paths (e.g. "move-media/move-gentle-cat-cow/v1/cat-cow-v3.mp4")
 * or bucket-relative paths to web-accessible public URLs (e.g. "/move-media/cat-cow-v3.mp4").
 */
export function createPublicMediaUrlResolver(
  options?: PublicMediaUrlResolverOptions,
): MediaUrlResolver {
  const basePath = (options?.basePath ?? "/move-media").replace(/\/+$/, "");
  const requireKnownAsset = options?.requireKnownAsset ?? true;

  return (storagePath: string): string | null => {
    if (!storagePath || typeof storagePath !== "string") return null;
    if (storagePath.includes("..")) return null;

    const trimmed = storagePath.trim().replace(/\\/g, "/");

    // Check if it is already a direct public relative path starting with basePath
    if (trimmed.startsWith(`${basePath}/`)) {
      const filename = trimmed.slice(basePath.length + 1);
      if (!/^[a-zA-Z0-9_.-]+$/.test(filename)) return null;
      if (
        requireKnownAsset &&
        !APPROVED_PUBLIC_MOVE_MEDIA_FILES.includes(filename as ApprovedPublicMoveMediaFile)
      ) {
        return null;
      }
      return trimmed;
    }

    // 1. Try parsing canonical Move storage path:
    //    move-media/{activityId}/v{version}/{filename}
    const parsed = parseMoveMediaPath(trimmed);
    if (parsed) {
      if (
        requireKnownAsset &&
        !APPROVED_PUBLIC_MOVE_MEDIA_FILES.includes(parsed.filename as ApprovedPublicMoveMediaFile)
      ) {
        return null;
      }
      return `${basePath}/${parsed.filename}`;
    }

    // 2. Try parsing bucket-prefixed flat path:
    //    move-media/{filename}
    const cleanPath = trimmed.replace(/^\/+/, "");
    if (cleanPath.startsWith(`${MOVE_MEDIA_BUCKET}/`)) {
      const filename = cleanPath.slice(MOVE_MEDIA_BUCKET.length + 1);
      if (/^[a-zA-Z0-9_.-]+$/.test(filename)) {
        if (
          requireKnownAsset &&
          !APPROVED_PUBLIC_MOVE_MEDIA_FILES.includes(filename as ApprovedPublicMoveMediaFile)
        ) {
          return null;
        }
        return `${basePath}/${filename}`;
      }
    }

    return null;
  };
}

/**
 * Default resolver instance for local public Move media assets.
 */
export const defaultPublicMediaUrlResolver: MediaUrlResolver = createPublicMediaUrlResolver();

/**
 * Factory for creating a Supabase Storage URL resolver.
 * Does NOT hardcode URLs or create network requests.
 * Safely returns null if no base URL is provided.
 */
export function createSupabaseStorageUrlResolver(options?: {
  supabaseUrl?: string;
  bucket?: string;
}): MediaUrlResolver {
  const baseUrl = options?.supabaseUrl?.trim().replace(/\/+$/, "");
  const defaultBucket = options?.bucket || MOVE_MEDIA_BUCKET;

  return (storagePath: string): string | null => {
    if (!storagePath) return null;
    if (!baseUrl) return null;
    if (storagePath.includes("..")) return null;

    // Remove bucket prefix if storagePath already includes it
    const cleanPath = storagePath.trim().replace(/^\/+/, "");
    const pathWithoutBucket = cleanPath.startsWith(`${defaultBucket}/`)
      ? cleanPath.slice(defaultBucket.length + 1)
      : cleanPath;

    return `${baseUrl}/storage/v1/object/public/${defaultBucket}/${pathWithoutBucket}`;
  };
}

/**
 * Resolves a storage path using an optional custom resolver or falls back to
 * the default local/public media resolver.
 */
export function resolveMediaUrl(
  storagePath?: string | null,
  customResolver?: MediaUrlResolver,
): string | null {
  if (!storagePath) return null;
  if (customResolver) {
    return customResolver(storagePath);
  }
  return defaultPublicMediaUrlResolver(storagePath);
}
