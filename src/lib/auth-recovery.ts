/**
 * Production URL and recovery flow helpers for Supabase Auth.
 */

export const PRODUCTION_APP_URL =
  "https://swardnim999-bloom-within-companion.bloom-within-companion.workers.dev";

export const PRODUCTION_RESET_REDIRECT_URL = `${PRODUCTION_APP_URL}/reset-password`;

/**
 * Computes the redirectTo URL for resetPasswordForEmail.
 * Strictly uses the production app's /reset-password URL in production / preview,
 * while allowing localhost origin during local development.
 */
export function getResetPasswordRedirectUrl(
  currentOrigin?: string,
  currentHostname?: string,
): string {
  const origin =
    currentOrigin ?? (typeof window !== "undefined" ? window.location.origin : undefined);
  const hostname =
    currentHostname ?? (typeof window !== "undefined" ? window.location.hostname : undefined);

  const isLocal =
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    (hostname !== undefined && hostname.endsWith(".local"));

  if (isLocal && origin) {
    return `${origin}/reset-password`;
  }

  return PRODUCTION_RESET_REDIRECT_URL;
}

/**
 * Extracts error details from URL hash fragment (implicit flow) or query string (PKCE / error redirect).
 */
export function extractAuthErrorFromUrl(
  search: { error?: string; error_description?: string },
  hash?: string,
): string | null {
  if (search.error_description) {
    return decodeURIComponent(search.error_description.replace(/\+/g, " "));
  }
  if (search.error) {
    return decodeURIComponent(search.error.replace(/\+/g, " "));
  }

  const rawHash = hash ?? (typeof window !== "undefined" ? window.location.hash : "");
  if (rawHash) {
    try {
      const hashParams = new URLSearchParams(rawHash.replace(/^#/, "?"));
      const desc = hashParams.get("error_description");
      if (desc) return decodeURIComponent(desc.replace(/\+/g, " "));
      const err = hashParams.get("error");
      if (err) return decodeURIComponent(err.replace(/\+/g, " "));
    } catch {
      return null;
    }
  }

  return null;
}
