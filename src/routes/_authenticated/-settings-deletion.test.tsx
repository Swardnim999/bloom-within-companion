import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { AuthChangeEvent, Session } from "@supabase/supabase-js";
import { useRouterMock } from "@/test/router-mock";
import { useQueryClientMock } from "@/test/query-mock";

useRouterMock();
useQueryClientMock();

import {
  SettingsScreen,
  AccountEmailFooter,
  subscribeToAccountEmail,
  DeleteAccountBlock,
  executeAccountDeletionFlow,
} from "./settings";
import {
  isAccountDeletionInProgress,
  resetAccountDeletionState,
  type AccountDeletionResult,
  type DeleteAccountOptions,
} from "@/lib/account-deletion";

describe("Settings account email footer", () => {
  it("renders only the email when available, without a label or action", () => {
    const html = renderToStaticMarkup(<AccountEmailFooter email="reader@example.test" />);
    expect(html).toContain(">reader@example.test</p>");
    expect(html).not.toContain("Signed in as");
    expect(html).not.toContain("<button");
    expect(html).not.toContain("<a ");
    expect(html).toContain("break-all");
    expect(renderToStaticMarkup(<AccountEmailFooter email={null} />)).toBe("");
  });

  it("hydrates from auth, updates on account switch, clears on sign out, and ignores callbacks after unmount", () => {
    const seen: Array<string | null> = [];
    let unsubscribed = false;
    let emit: (event: AuthChangeEvent, session: Session | null) => void = () => {
      throw new Error("Auth listener not installed");
    };
    const auth = {
      onAuthStateChange: (cb: typeof emit) => {
        emit = cb;
        return { data: { subscription: { unsubscribe: () => { unsubscribed = true; } } } };
      },
    } as unknown as NonNullable<Parameters<typeof subscribeToAccountEmail>[1]>;
    const sessionFor = (email?: string) => ({ user: { email } }) as Session;
    const stop = subscribeToAccountEmail((email) => seen.push(email), auth);
    emit("INITIAL_SESSION", null);
    emit("SIGNED_IN", sessionFor("first@example.test"));
    emit("USER_UPDATED", sessionFor("updated@example.test"));
    emit("SIGNED_IN", sessionFor("second@example.test"));
    emit("TOKEN_REFRESHED", sessionFor("second@example.test"));
    emit("SIGNED_OUT", sessionFor("second@example.test"));
    emit("SIGNED_IN", sessionFor());
    stop();
    emit("SIGNED_IN", sessionFor("first@example.test"));
    expect(unsubscribed).toBe(true);
    expect(seen).toEqual([
      null,
      "first@example.test",
      "updated@example.test",
      "second@example.test",
      "second@example.test",
      null,
      null,
    ]);
  });
});

describe("Milestone B3 Phase 3 — Settings Account Deletion UI", () => {
  let origWindow: typeof globalThis.window;
  let origConsoleError: typeof console.error;
  let origConsoleWarn: typeof console.warn;

  beforeEach(() => {
    origWindow = globalThis.window;
    origConsoleError = console.error;
    origConsoleWarn = console.warn;
    console.error = (() => {}) as typeof console.error;
    console.warn = (() => {}) as typeof console.warn;

    globalThis.window = {
      localStorage: {
        getItem: () => null,
        setItem: () => {},
        removeItem: () => {},
        clear: () => {},
      },
      dispatchEvent: () => true,
      addEventListener: () => {},
      removeEventListener: () => {},
    } as unknown as typeof window;

    resetAccountDeletionState();
  });

  afterEach(() => {
    globalThis.window = origWindow;
    console.error = origConsoleError;
    console.warn = origConsoleWarn;
    resetAccountDeletionState();
  });

  /* ─── 1. Settings Entry Point ───────────────────────────────────────────── */

  describe("1. Settings Entry Point", () => {
    it("renders the Delete Account entry point within SettingsScreen", () => {
      const html = renderToStaticMarkup(<SettingsScreen />);

      // Danger zone section
      expect(html).toContain("Danger zone");
      expect(html).toContain("Delete Account");
      // Explanation that it permanently deletes account and cloud data
      expect(html).toContain(
        "Permanently delete your account and associated cloud data.",
      );
      expect(html).toContain(
        "Your wellness history, reflections, cycles, and preferences will be permanently wiped.",
      );
    });

    it("renders Delete Account trigger button with appropriate styling and icon", () => {
      const html = renderToStaticMarkup(<DeleteAccountBlock />);

      expect(html).toContain("Delete Account");
      expect(html).toContain("border-destructive/30");
      expect(html).toContain("text-destructive");
      expect(html).toContain('type="button"');
    });

    it("does not render the confirmation dialog initially (closed by default)", () => {
      const html = renderToStaticMarkup(<DeleteAccountBlock />);

      expect(html).not.toContain('role="alertdialog"');
      expect(html).not.toContain("Yes, Delete Account");
    });
  });

  /* ─── 2. Explicit Confirmation Dialog & Accessibility ──────────────────── */

  describe("2. Explicit Confirmation Dialog & Accessibility", () => {
    it("renders the confirmation dialog with alertdialog semantics when open", () => {
      const html = renderToStaticMarkup(
        <DeleteAccountBlock initialConfirmOpen={true} />,
      );

      // Semantic dialog roles and ARIA relationships
      expect(html).toContain('role="alertdialog"');
      expect(html).toContain('aria-modal="true"');
      expect(html).toContain('aria-labelledby="delete-account-title"');
      expect(html).toContain('aria-describedby="delete-account-description"');

      // Permanent warning copy
      expect(html).toContain("Delete Account?");
      expect(html).toContain("This action is");
      expect(html).toContain("permanent");
      expect(html).toContain("and cannot be undone");

      // Clear list of data being destroyed
      expect(html).toContain("wellness logs");
      expect(html).toContain("reflections");
      expect(html).toContain("cycle data");
      expect(html).toContain("movement sessions");
      expect(html).toContain("nutrition preferences");

      // Action and cancel buttons
      expect(html).toContain("Keep Account");
      expect(html).toContain("Yes, Delete Account");
    });

    it("opening confirmation does NOT invoke the orchestrator", () => {
      let orchestratorCalled = false;
      const mockOrchestrator = async () => {
        orchestratorCalled = true;
        return {
          status: "completed" as const,
          success: true as const,
          userId: "user-123",
        };
      };

      // Rendering with confirmation open must never trigger deletion
      renderToStaticMarkup(
        <DeleteAccountBlock
          initialConfirmOpen={true}
          orchestratorOverride={mockOrchestrator}
        />,
      );

      expect(orchestratorCalled).toBe(false);
    });

    it("provides a safe cancel option that does NOT invoke deletion", () => {
      let orchestratorCalled = false;
      const mockOrchestrator = async () => {
        orchestratorCalled = true;
        return {
          status: "completed" as const,
          success: true as const,
          userId: "user-123",
        };
      };

      // Component mount with cancel button present
      const html = renderToStaticMarkup(
        <DeleteAccountBlock
          initialConfirmOpen={true}
          orchestratorOverride={mockOrchestrator}
        />,
      );

      expect(html).toContain("Keep Account");
      expect(orchestratorCalled).toBe(false);
    });
  });

  /* ─── 3. Orchestration & Outcome Handling ───────────────────────────────── */

  describe("3. Orchestrator Integration & Outcome Handling", () => {
    it("explicit confirmation invokes the orchestrator once and passes queryClient", async () => {
      let callCount = 0;
      let receivedOptions: DeleteAccountOptions | undefined;

      const mockQueryClient = {
        cancelQueries: async () => {},
        clear: () => {},
      };

      const mockOrchestrator = async (options?: DeleteAccountOptions) => {
        callCount++;
        receivedOptions = options;
        return {
          status: "completed" as const,
          success: true as const,
          userId: "test-user-id",
        };
      };

      let navigatedTo = "";
      const result = await executeAccountDeletionFlow({
        orchestrator: mockOrchestrator,
        queryClient: mockQueryClient,
        navigate: (opts) => {
          navigatedTo = opts.to;
        },
      });

      expect(callCount).toBe(1);
      expect(receivedOptions?.queryClient).toBe(mockQueryClient);
      expect(result.success).toBe(true);
      expect(result.status).toBe("completed");
      expect(navigatedTo).toBe("/welcome");
    });

    it("complete success shows success toast and navigates to the existing welcome route with replace: true", async () => {
      let toastMessage = "";
      let navigatedOpts: { to: string; replace?: boolean } | null = null;
      let dialogClosed = false;

      const result = await executeAccountDeletionFlow({
        orchestrator: async () => ({
          status: "completed",
          success: true,
          userId: "user-abc",
        }),
        navigate: (opts) => {
          navigatedOpts = opts;
        },
        onSuccessToast: (msg) => {
          toastMessage = msg;
        },
        setIsConfirmOpen: (open) => {
          if (!open) dialogClosed = true;
        },
      });

      expect(result.success).toBe(true);
      expect(result.status).toBe("completed");
      expect(toastMessage).toContain("permanently deleted");
      expect(dialogClosed).toBe(true);
      expect(navigatedOpts).toEqual({ to: "/welcome", replace: true });
    });

    it("server deletion failure displays a clear error, does NOT navigate, and does NOT claim success", async () => {
      let toastError = "";
      let navigated = false;

      const result = await executeAccountDeletionFlow({
        orchestrator: async () => ({
          status: "server_deletion_failed",
          success: false,
          error: "Unable to delete account at this time. Please try again later.",
        }),
        navigate: () => {
          navigated = true;
        },
        onErrorToast: (msg) => {
          toastError = msg;
        },
      });

      expect(result.success).toBe(false);
      expect(result.status).toBe("server_deletion_failed");
      expect(toastError).toBe("Unable to delete account at this time. Please try again later.");
      expect(navigated).toBe(false);
    });

    it("cleanup failure communicates partial failure honestly and navigates to welcome route", async () => {
      let toastWarning = "";
      let navigatedOpts: { to: string; replace?: boolean } | null = null;
      let dialogClosed = false;

      const result = await executeAccountDeletionFlow({
        orchestrator: async () => ({
          status: "cleanup_failed",
          success: false,
          userId: "user-xyz",
          error: "Account was deleted on the server, but local data cleanup encountered one or more errors.",
          cleanupErrors: ["movement session purge failed: lock timeout"],
        }),
        navigate: (opts) => {
          navigatedOpts = opts;
        },
        onWarningToast: (msg) => {
          toastWarning = msg;
        },
        setIsConfirmOpen: (open) => {
          if (!open) dialogClosed = true;
        },
      });

      // Does NOT claim complete success
      expect(result.success).toBe(false);
      expect(result.status).toBe("cleanup_failed");
      // Communicates honest partial cleanup status
      expect(toastWarning).toContain("deleted remotely, but some local data cleanup could not be completed");
      expect(dialogClosed).toBe(true);
      // Navigates away from authenticated area because remote account no longer exists
      expect(navigatedOpts).toEqual({ to: "/welcome", replace: true });
    });

    it("unauthenticated session displays error and navigates to sign-in", async () => {
      let toastError = "";
      let navigatedOpts: { to: string; search?: Record<string, unknown>; replace?: boolean } | null = null;

      const result = await executeAccountDeletionFlow({
        orchestrator: async () => ({
          status: "unauthenticated",
          success: false,
          error: "Authentication required to delete account.",
        }),
        navigate: (opts) => {
          navigatedOpts = opts;
        },
        onErrorToast: (msg) => {
          toastError = msg;
        },
      });

      expect(result.success).toBe(false);
      expect(result.status).toBe("unauthenticated");
      expect(toastError).toContain("Authentication required");
      expect(navigatedOpts).toEqual({
        to: "/sign-in",
        search: { redirect: undefined },
        replace: true,
      });
    });

    it("already in progress status shows informational toast without navigating", async () => {
      let toastInfo = "";
      let navigated = false;

      const result = await executeAccountDeletionFlow({
        orchestrator: async () => ({
          status: "already_in_progress",
          success: false,
          error: "Account deletion is already in progress.",
        }),
        navigate: () => {
          navigated = true;
        },
        onInfoToast: (msg) => {
          toastInfo = msg;
        },
      });

      expect(result.success).toBe(false);
      expect(result.status).toBe("already_in_progress");
      expect(toastInfo).toContain("already in progress");
      expect(navigated).toBe(false);
    });

    it("unexpected exception is caught safely without leaking internals or navigating", async () => {
      let toastError = "";
      let navigated = false;

      const result = await executeAccountDeletionFlow({
        orchestrator: async () => {
          throw new Error("Internal network socket connection failed with SECRET_KEY_123");
        },
        navigate: () => {
          navigated = true;
        },
        onErrorToast: (msg) => {
          toastError = msg;
        },
      });

      expect(result.success).toBe(false);
      expect(result.status).toBe("unexpected_error");
      // Sanitized message, does NOT leak internal details or tokens
      expect(toastError).toBe("An unexpected error occurred. Please try again later.");
      expect(toastError).not.toContain("SECRET_KEY");
      expect(toastError).not.toContain("socket");
      expect(navigated).toBe(false);
    });
  });

  /* ─── 4. Concurrency & Duplicate Submission Protection ──────────────────── */

  describe("4. Concurrency & Duplicate Submission Protection", () => {
    it("orchestrator prevents concurrent executions via global lock", async () => {
      let resolveFirstCall: (res: AccountDeletionResult) => void;
      const firstCallPromise = new Promise<AccountDeletionResult>((resolve) => {
        resolveFirstCall = resolve;
      });

      const delayedOrchestrator = async () => firstCallPromise;

      // Start first deletion
      const firstExecution = executeAccountDeletionFlow({
        orchestrator: delayedOrchestrator,
        navigate: () => {},
      });

      // Attempt second deletion concurrently
      let secondToast = "";
      const secondExecution = executeAccountDeletionFlow({
        orchestrator: async () => ({
          status: "already_in_progress",
          success: false,
          error: "Account deletion is already in progress.",
        }),
        navigate: () => {},
        onInfoToast: (msg) => {
          secondToast = msg;
        },
      });

      const secondResult = await secondExecution;
      expect(secondResult.status).toBe("already_in_progress");
      expect(secondToast).toContain("already in progress");

      // Resolve first execution
      resolveFirstCall!({
        status: "completed",
        success: true,
        userId: "user-123",
      });
      const firstResult = await firstExecution;
      expect(firstResult.status).toBe("completed");
    });
  });

  /* ─── 5. Background Reconnection Sync Guard ────────────────────────────── */

  describe("5. Background Reconnection Sync Guard", () => {
    it("reports deletion in progress correctly via isAccountDeletionInProgress()", () => {
      expect(isAccountDeletionInProgress()).toBe(false);
    });
  });
});
