import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import { AsyncLocalStorage } from "node:async_hooks";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { runWithStartContext } from "@tanstack/start-storage-context";
import {
  deleteUserAccountInputSchema,
  deleteUserAccountServerFn,
  executeAccountDeletion,
  type SupabaseAdminClientLike,
} from "./account-deletion.functions";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

describe("Account Deletion — Server Function (Phase 1)", () => {
  const originalEnv = { ...process.env };
  const originalConsoleError = console.error;

  beforeEach(() => {
    process.env = { ...originalEnv };
    console.error = (() => {}) as typeof console.error;
  });

  afterEach(() => {
    process.env = originalEnv;
    console.error = originalConsoleError;
  });

  describe("1. Input Validation and Identity Boundary", () => {
    it("accepts an empty object or undefined payload", () => {
      expect(deleteUserAccountInputSchema.safeParse(undefined).success).toBe(true);
      expect(deleteUserAccountInputSchema.safeParse({}).success).toBe(true);
    });

    it("strictly rejects any caller-supplied target user ID", () => {
      const maliciousPayload = { userId: "victim-user-id-999" };
      const result = deleteUserAccountInputSchema.safeParse(maliciousPayload);

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0]?.message).toContain("Unrecognized key");
      }
    });

    it("strictly rejects any caller-supplied email or identifier", () => {
      expect(
        deleteUserAccountInputSchema.safeParse({ email: "victim@example.com" }).success,
      ).toBe(false);
      expect(
        deleteUserAccountInputSchema.safeParse({ targetId: "victim-id" }).success,
      ).toBe(false);
      expect(
        deleteUserAccountInputSchema.safeParse({ id: "victim-id" }).success,
      ).toBe(false);
    });
  });

  describe("2. Authentication Middleware Enforcement", () => {
    const EVENT_STORAGE_KEY = Symbol.for("tanstack-start:event-storage");

    function runWithRequest(req: Request, fn: () => Promise<void>) {
      const globalObj = globalThis as unknown as Record<
        symbol,
        AsyncLocalStorage<{ h3Event: { req: Request } }>
      >;
      if (!globalObj[EVENT_STORAGE_KEY]) {
        globalObj[EVENT_STORAGE_KEY] = new AsyncLocalStorage();
      }
      return globalObj[EVENT_STORAGE_KEY]!.run({ h3Event: { req } }, fn);
    }

    it("rejects requests without request headers", async () => {
      const serverMw = (
        requireSupabaseAuth as unknown as {
          options: {
            server: (opts: { next: () => Promise<unknown> }) => Promise<unknown>;
          };
        }
      ).options.server;
      process.env.SUPABASE_URL = "https://mock.supabase.co";
      process.env.SUPABASE_PUBLISHABLE_KEY = "mock-pub-key";

      const fakeReq = {} as unknown as Request;
      let caughtErrorMessage = "";
      await runWithRequest(fakeReq, async () => {
        try {
          await serverMw({ next: async () => ({}) });
        } catch (err: unknown) {
          caughtErrorMessage = err instanceof Error ? err.message : String(err);
        }
      });

      expect(caughtErrorMessage).toContain("Unauthorized: No request headers available");
    });

    it("rejects requests missing the Authorization header", async () => {
      const serverMw = (
        requireSupabaseAuth as unknown as {
          options: {
            server: (opts: { next: () => Promise<unknown> }) => Promise<unknown>;
          };
        }
      ).options.server;
      process.env.SUPABASE_URL = "https://mock.supabase.co";
      process.env.SUPABASE_PUBLISHABLE_KEY = "mock-pub-key";

      const req = new Request("http://localhost/api/test");
      let caughtErrorMessage = "";
      await runWithRequest(req, async () => {
        try {
          await serverMw({ next: async () => ({}) });
        } catch (err: unknown) {
          caughtErrorMessage = err instanceof Error ? err.message : String(err);
        }
      });

      expect(caughtErrorMessage).toContain("Unauthorized: No authorization header provided");
    });

    it("rejects requests with non-Bearer authorization schemes", async () => {
      const serverMw = (
        requireSupabaseAuth as unknown as {
          options: {
            server: (opts: { next: () => Promise<unknown> }) => Promise<unknown>;
          };
        }
      ).options.server;
      process.env.SUPABASE_URL = "https://mock.supabase.co";
      process.env.SUPABASE_PUBLISHABLE_KEY = "mock-pub-key";

      const req = new Request("http://localhost/api/test", {
        headers: { authorization: "Basic dXNlcjpwYXNz" },
      });
      let caughtErrorMessage = "";
      await runWithRequest(req, async () => {
        try {
          await serverMw({ next: async () => ({}) });
        } catch (err: unknown) {
          caughtErrorMessage = err instanceof Error ? err.message : String(err);
        }
      });

      expect(caughtErrorMessage).toContain("Unauthorized: Only Bearer tokens are supported");
    });

    it("rejects requests with an empty or malformed Bearer token", async () => {
      const serverMw = (
        requireSupabaseAuth as unknown as {
          options: {
            server: (opts: { next: () => Promise<unknown> }) => Promise<unknown>;
          };
        }
      ).options.server;
      process.env.SUPABASE_URL = "https://mock.supabase.co";
      process.env.SUPABASE_PUBLISHABLE_KEY = "mock-pub-key";

      const req = new Request("http://localhost/api/test", {
        headers: { authorization: "Bearer" },
      });
      let caughtErrorMessage = "";
      await runWithRequest(req, async () => {
        try {
          await serverMw({ next: async () => ({}) });
        } catch (err: unknown) {
          caughtErrorMessage = err instanceof Error ? err.message : String(err);
        }
      });

      expect(caughtErrorMessage).toContain("Unauthorized: Only Bearer tokens are supported");
    });
  });

  describe("3. Account Deletion Execution Handler (executeAccountDeletion)", () => {
    it("rejects execution if context.userId is missing or empty", async () => {
      let callCount = 0;
      const mockAdmin: SupabaseAdminClientLike = {
        auth: {
          admin: {
            deleteUser: async () => {
              callCount++;
              return { data: { user: null }, error: null };
            },
          },
        },
      };

      const resultMissing = await executeAccountDeletion({}, mockAdmin);
      expect(resultMissing).toEqual({
        success: false,
        error: "Authentication required.",
      });

      const resultEmpty = await executeAccountDeletion({ userId: "" }, mockAdmin);
      expect(resultEmpty).toEqual({
        success: false,
        error: "Authentication required.",
      });

      const resultWhitespace = await executeAccountDeletion({ userId: "   " }, mockAdmin);
      expect(resultWhitespace).toEqual({
        success: false,
        error: "Authentication required.",
      });

      expect(callCount).toBe(0);
    });

    it("calls deleteUser strictly with verified context.userId", async () => {
      const verifiedUserId = "verified-owner-uuid-42";
      let targetedId: string | null = null;
      let callCount = 0;

      const mockAdmin: SupabaseAdminClientLike = {
        auth: {
          admin: {
            deleteUser: async (id: string) => {
              callCount++;
              targetedId = id;
              return { data: { user: { id } }, error: null };
            },
          },
        },
      };

      const result = await executeAccountDeletion({ userId: verifiedUserId }, mockAdmin);

      expect(result).toEqual({ success: true });
      expect(targetedId).toBe(verifiedUserId);
      expect(callCount).toBe(1);
    });

    it("handles Supabase Admin API failure gracefully and sanitizes errors", async () => {
      const mockAdmin: SupabaseAdminClientLike = {
        auth: {
          admin: {
            deleteUser: async () => ({
              data: { user: null },
              error: {
                message:
                  "Internal server error: pq: foreign key constraint violation on private_table",
                status: 500,
              },
            }),
          },
        },
      };

      const result = await executeAccountDeletion(
        { userId: "user-with-admin-error" },
        mockAdmin,
      );

      expect(result.success).toBe(false);
      expect(result.error).toBe(
        "Unable to delete account at this time. Please try again later.",
      );
      // Ensure raw database error is NOT leaked in the response
      expect(result.error).not.toContain("foreign key");
      expect(result.error).not.toContain("private_table");
    });

    it("handles unexpected thrown exceptions safely without leaking internals", async () => {
      const mockAdmin: SupabaseAdminClientLike = {
        auth: {
          admin: {
            deleteUser: async () => {
              throw new Error(
                "TCP connect timeout to db.internal.supabase.co:5432 with token=eyJhbGciOi...",
              );
            },
          },
        },
      };

      const result = await executeAccountDeletion(
        { userId: "user-with-exception" },
        mockAdmin,
      );

      expect(result.success).toBe(false);
      expect(result.error).toBe(
        "An unexpected error occurred while deleting your account. Please try again later.",
      );
      // Ensure sensitive credentials or network hosts are NOT leaked
      expect(result.error).not.toContain("TCP");
      expect(result.error).not.toContain("supabase.co");
      expect(result.error).not.toContain("token");
    });
  });

  describe("4. Architecture and Client Bundle Isolation", () => {
    it("configures the server function as a POST endpoint", () => {
      const serverFn = deleteUserAccountServerFn as unknown as {
        method?: string;
        __executeServer?: unknown;
      };

      expect(serverFn.method).toBe("POST");
      expect(typeof serverFn.__executeServer).toBe("function");
    });

    it("executes through TanStack Start server pipeline with auth rejection on unauthorized requests", async () => {
      process.env.SUPABASE_URL = "https://mock.supabase.co";
      process.env.SUPABASE_PUBLISHABLE_KEY = "mock-pub-key";

      const EVENT_STORAGE_KEY = Symbol.for("tanstack-start:event-storage");
      const globalObj = globalThis as unknown as Record<
        symbol,
        AsyncLocalStorage<{ h3Event: { req: Request } }>
      >;
      if (!globalObj[EVENT_STORAGE_KEY]) {
        globalObj[EVENT_STORAGE_KEY] = new AsyncLocalStorage();
      }

      const req = new Request("http://localhost/api/test", {
        headers: { authorization: "Basic invalid" },
      });

      const serverFn = deleteUserAccountServerFn as unknown as {
        __executeServer: (args: { data?: unknown }) => Promise<{
          result?: unknown;
          error?: unknown;
        }>;
      };

      await globalObj[EVENT_STORAGE_KEY]!.run({ h3Event: { req } }, async () => {
        await runWithStartContext({ request: req } as unknown as Parameters<typeof runWithStartContext>[0], async () => {
          const res = await serverFn.__executeServer({ data: {} });
          expect(res.error).toBeDefined();
          expect(String(res.error)).toContain("Unauthorized: Only Bearer tokens are supported");
        });
      });
    });

    it("does NOT statically import client.server.ts at the module level", () => {
      const filePath = resolve(__dirname, "account-deletion.functions.ts");
      const fileContent = readFileSync(filePath, "utf-8");

      // Verify that no static top-level import exists for client.server
      const staticImportPattern = /^import\s+.*from\s+["'].*client\.server["']/m;
      expect(staticImportPattern.test(fileContent)).toBe(false);

      // Verify dynamic import inside function
      const dynamicImportPattern =
        /import\(\s*["']@\/integrations\/supabase\/client\.server["']\s*\)/;
      expect(dynamicImportPattern.test(fileContent)).toBe(true);
    });

    it("can be imported in client-like environment without requiring SUPABASE_SERVICE_ROLE_KEY", () => {
      delete process.env.SUPABASE_SERVICE_ROLE_KEY;
      delete process.env.SUPABASE_URL;

      // Importing and accessing the server function definitions should not throw
      expect(typeof deleteUserAccountServerFn).toBe("function");
      expect(typeof deleteUserAccountInputSchema.parse).toBe("function");
      expect(typeof executeAccountDeletion).toBe("function");
    });
  });
});
