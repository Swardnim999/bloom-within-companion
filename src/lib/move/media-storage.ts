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
 * Function signature for resolving a storage path to a usable URL.
 * Allows injection of Supabase Storage public URL generators or mock resolvers in tests.
 */
export type MediaUrlResolver = (storagePath: string) => string | null;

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
 * Resolves a storage path using an optional resolver.
 * Falls back safely to null if no resolver is available.
 */
export function resolveMediaUrl(
  storagePath?: string | null,
  customResolver?: MediaUrlResolver,
): string | null {
  if (!storagePath) return null;
  if (customResolver) {
    return customResolver(storagePath);
  }
  return null;
}
