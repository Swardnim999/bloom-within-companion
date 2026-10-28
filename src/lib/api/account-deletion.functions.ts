import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/**
 * Strict schema for account deletion RPC payload.
 *
 * Rejects any caller-supplied keys (e.g. userId, email, targetId).
 * Accepts either undefined or an empty object {}.
 */
export const deleteUserAccountInputSchema = z
  .object({})
  .strict()
  .optional();

export type DeleteUserAccountInput = z.infer<typeof deleteUserAccountInputSchema>;

export type DeleteUserAccountResult = {
  success: boolean;
  error?: string;
};

export type SupabaseAdminClientLike = {
  auth: {
    admin: {
      deleteUser: (
        id: string,
        shouldSoftDelete?: boolean,
      ) => Promise<{
        data: { user: unknown } | { user: null };
        error: { message?: string; status?: number } | null;
      }>;
    };
  };
};

/**
 * Isolated account deletion execution handler.
 *
 * Enforces:
 * 1. Identity is strictly derived from verified middleware context.
 * 2. Caller-supplied user IDs or parameters cannot influence target user.
 * 3. Supabase admin client is loaded only inside the server execution boundary.
 * 4. Error messages returned to clients are strictly sanitized.
 * 5. Sensitive credentials or database details are never logged or leaked.
 */
export async function executeAccountDeletion(
  context: { userId?: string },
  adminClientOverride?: SupabaseAdminClientLike,
): Promise<DeleteUserAccountResult> {
  const { userId } = context;

  if (!userId || typeof userId !== "string" || !userId.trim()) {
    return {
      success: false,
      error: "Authentication required.",
    };
  }

  try {
    const admin =
      adminClientOverride ??
      (await import("@/integrations/supabase/client.server")).supabaseAdmin;

    const { error } = await admin.auth.admin.deleteUser(userId);

    if (error) {
      console.error(
        `[AccountDeletion] Supabase auth admin error: status=${error.status ?? "unknown"}`,
      );
      return {
        success: false,
        error: "Unable to delete account at this time. Please try again later.",
      };
    }

    return { success: true };
  } catch (_err: unknown) {
    console.error("[AccountDeletion] Unexpected server error during account deletion");
    return {
      success: false,
      error: "An unexpected error occurred while deleting your account. Please try again later.",
    };
  }
}

/**
 * Server function for permanent account deletion.
 *
 * Accessible via POST RPC from client with bearer token attached by startMiddleware.
 * Middleware verifies token validity with Supabase auth and populates context.userId.
 */
export const deleteUserAccountServerFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(deleteUserAccountInputSchema)
  .handler(async ({ context }): Promise<DeleteUserAccountResult> => {
    return executeAccountDeletion(context);
  });
