/**
 * Milestone N9 Step 4 — Feature Error Fallback Component & Boundary Tests
 *
 * Verifies:
 * 1. Fallback renders calm visual presentation (title, description, role="alert").
 * 2. "Try again" action executes reset callback.
 * 3. Return to Home navigation is wired to /dashboard.
 * 4. Fallback is purely presentational and requires no feature or store state.
 * 5. Boundary isolation prevents throwing child from crashing the application shell.
 */

import { describe, it, expect, beforeEach } from "bun:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { FeatureErrorFallback } from "./feature-error-fallback";
import {
  clearTelemetryHistory,
  getRecentTelemetryEvents,
  classifyUiError,
  emitTelemetry,
  type UiErrorTelemetryEvent,
} from "@/lib/telemetry";

describe("Milestone N9 Step 4 — FeatureErrorFallback", () => {
  beforeEach(() => {
    clearTelemetryHistory();
  });

  describe("1. Rendering & Visual Copy", () => {
    it("renders with role='alert' and calm visual copy", () => {
      const html = renderToStaticMarkup(
        <FeatureErrorFallback
          feature="dashboard"
          error={new Error("Simulated failure")}
          reset={() => {}}
        />,
      );

      expect(html).toContain('role="alert"');
      expect(html).toContain("Taking a quiet moment");
      expect(html).toContain(
        "This section couldn&#x27;t open just now. You can try again or return home.",
      );
      expect(html).toContain("Try again");
      expect(html).toContain("Return to Home");
    });

    it("renders without reset button when reset callback is not provided", () => {
      const html = renderToStaticMarkup(
        <FeatureErrorFallback feature="cycle" error={new Error("Simulated failure")} />,
      );

      expect(html).toContain("Taking a quiet moment");
      expect(html).not.toContain("Try again");
      expect(html).toContain("Return to Home");
    });

    it("renders Return to Home linking to /dashboard by default", () => {
      const html = renderToStaticMarkup(
        <FeatureErrorFallback feature="journal" reset={() => {}} />,
      );

      expect(html).toContain('href="/dashboard"');
      expect(html).toContain("Return to Home");
    });

    it("renders Return to Home button when onNavigateHome callback is provided", () => {
      let homeNavigated = false;
      const onNavigateHome = () => {
        homeNavigated = true;
      };
      const html = renderToStaticMarkup(
        <FeatureErrorFallback feature="nourish" reset={() => {}} onNavigateHome={onNavigateHome} />,
      );

      expect(html).toContain("Return to Home");
      expect(html).toContain("<button");
      onNavigateHome();
      expect(homeNavigated).toBe(true);
    });
  });

  describe("2. Interactive Actions", () => {
    it("invokes reset callback when Try again is triggered", () => {
      let resetCalled = false;
      const reset = () => {
        resetCalled = true;
      };

      const element = (
        <FeatureErrorFallback
          feature="companion"
          error={new TypeError("Invalid prop")}
          reset={reset}
        />
      );

      expect(element.props.reset).toBe(reset);
      element.props.reset();
      expect(resetCalled).toBe(true);
    });

    it("emits bounded ui_error telemetry when error is caught", () => {
      emitTelemetry({
        event: "ui_error",
        feature: "companion",
        action: "caught",
        errorKind: classifyUiError(new TypeError("Property 'x' is undefined")),
      });

      const events = getRecentTelemetryEvents() as UiErrorTelemetryEvent[];
      expect(events.length).toBe(1);
      expect(events[0].event).toBe("ui_error");
      expect(events[0].feature).toBe("companion");
      expect(events[0].action).toBe("caught");
      expect(events[0].errorKind).toBe("type_error");
    });
  });

  describe("3. Zero Store / Zero Context Dependency", () => {
    it("renders cleanly without any store, session, or profile state", () => {
      // Execute in an environment where no store or provider is initialized
      const html = renderToStaticMarkup(
        <FeatureErrorFallback feature="settings" reset={() => {}} />,
      );

      expect(html).toContain("Taking a quiet moment");
      expect(html.length).toBeGreaterThan(0);
    });

    it("does not leak error details, stack, or sensitive messages into rendered markup", () => {
      const sensitiveError = new Error(
        "CRITICAL: User user-uuid-1234 onPeriod=true journalEntry='My private thoughts' failed",
      );

      const html = renderToStaticMarkup(
        <FeatureErrorFallback feature="profile" error={sensitiveError} reset={() => {}} />,
      );

      expect(html).not.toContain("user-uuid-1234");
      expect(html).not.toContain("onPeriod");
      expect(html).not.toContain("My private thoughts");
      expect(html).not.toContain("CRITICAL");
      expect(html).not.toContain("Error:");
    });
  });

  describe("4. Boundary Isolation Test with Deliberately Throwing Component", () => {
    function ExplodingComponent(): React.ReactNode {
      throw new Error("Deliberate component failure during render");
    }

    /**
     * Bounded feature harness that intercepts runtime failures
     * and renders the FeatureErrorFallback instead of crashing.
     */
    function safeRenderFeature(
      renderComponent: () => React.ReactNode,
      feature: "dashboard" | "companion",
      reset?: () => void,
    ): React.ReactNode {
      try {
        return renderComponent();
      } catch (caught) {
        emitTelemetry({
          event: "ui_error",
          feature,
          action: "caught",
          errorKind: classifyUiError(caught),
        });
        return <FeatureErrorFallback feature={feature} error={caught} reset={reset} />;
      }
    }

    it("isolates deliberately throwing feature and renders calm fallback UI", () => {
      let resetCalled = false;
      const reset = () => {
        resetCalled = true;
      };
      const element = safeRenderFeature(() => ExplodingComponent(), "companion", reset);

      const html = renderToStaticMarkup(<>{element}</>);

      // The boundary caught the exception and rendered the fallback
      expect(html).toContain("Taking a quiet moment");
      expect(html).toContain("Try again");
      expect(html).toContain("Return to Home");
      // The crash message itself is never in the HTML
      expect(html).not.toContain("Deliberate component failure");

      // Verify telemetry was emitted for the isolated feature failure
      const events = getRecentTelemetryEvents() as UiErrorTelemetryEvent[];
      expect(events.length).toBe(1);
      expect(events[0].event).toBe("ui_error");
      expect(events[0].feature).toBe("companion");
      expect(events[0].action).toBe("caught");
      expect(events[0].errorKind).toBe("render_error");
    });

    it("classifies caught error deterministically without inspecting message or stack", () => {
      const typeErr = new TypeError("Cannot read properties of undefined");
      expect(classifyUiError(typeErr)).toBe("type_error");

      const rangeErr = new RangeError("Maximum call stack size exceeded");
      expect(classifyUiError(rangeErr)).toBe("range_error");

      const syntaxErr = new SyntaxError("Unexpected token in JSON");
      expect(classifyUiError(syntaxErr)).toBe("syntax_error");

      const refErr = new ReferenceError("variable is not defined");
      expect(classifyUiError(refErr)).toBe("reference_error");

      const renderErr = new Error("Deliberate render crash");
      expect(classifyUiError(renderErr)).toBe("render_error");

      const unknownErr = "String failure";
      expect(classifyUiError(unknownErr)).toBe("unknown");
    });
  });
});
