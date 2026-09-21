import { describe, expect, it } from "bun:test";
import {
  PRODUCTION_APP_URL,
  PRODUCTION_RESET_REDIRECT_URL,
  getResetPasswordRedirectUrl,
  extractAuthErrorFromUrl,
} from "./auth-recovery";

describe("Password Recovery Flow Helpers", () => {
  describe("getResetPasswordRedirectUrl", () => {
    it("targets the production /reset-password URL for production worker host", () => {
      const url = getResetPasswordRedirectUrl(
        "https://swardnim999-bloom-within-companion.bloom-within-companion.workers.dev",
        "swardnim999-bloom-within-companion.bloom-within-companion.workers.dev",
      );
      expect(url).toBe(
        "https://swardnim999-bloom-within-companion.bloom-within-companion.workers.dev/reset-password",
      );
    });

    it("explicitly redirects to production /reset-password even when invoked from a Lovable preview host", () => {
      const url = getResetPasswordRedirectUrl(
        "https://id-preview-1de55fcb--b8dc440d-18f7-4c6b-ae5f-da3a494b5d9d.lovable.app",
        "id-preview-1de55fcb--b8dc440d-18f7-4c6b-ae5f-da3a494b5d9d.lovable.app",
      );
      expect(url).toBe(PRODUCTION_RESET_REDIRECT_URL);
    });

    it("allows localhost origin during local development", () => {
      const url = getResetPasswordRedirectUrl("http://localhost:5173", "localhost");
      expect(url).toBe("http://localhost:5173/reset-password");
    });

    it("allows 127.0.0.1 origin during local development", () => {
      const url = getResetPasswordRedirectUrl("http://127.0.0.1:3000", "127.0.0.1");
      expect(url).toBe("http://127.0.0.1:3000/reset-password");
    });

    it("defaults safely to PRODUCTION_RESET_REDIRECT_URL when undefined", () => {
      const url = getResetPasswordRedirectUrl(undefined, undefined);
      expect(url).toBe(PRODUCTION_RESET_REDIRECT_URL);
    });
  });

  describe("extractAuthErrorFromUrl", () => {
    it("extracts error_description from query search params", () => {
      const error = extractAuthErrorFromUrl({
        error_description: "Email+link+is+invalid+or+has+expired",
      });
      expect(error).toBe("Email link is invalid or has expired");
    });

    it("extracts error code when error_description is absent", () => {
      const error = extractAuthErrorFromUrl({
        error: "access_denied",
      });
      expect(error).toBe("access_denied");
    });

    it("extracts error_description from URL hash fragment (Supabase implicit grant)", () => {
      const hash =
        "#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired";
      const error = extractAuthErrorFromUrl({}, hash);
      expect(error).toBe("Email link is invalid or has expired");
    });

    it("returns null when no error parameters exist", () => {
      const error = extractAuthErrorFromUrl(
        {},
        "#access_token=test-token&refresh_token=test-refresh&type=recovery",
      );
      expect(error).toBeNull();
    });
  });
});
