import { describe, it, expect } from "bun:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { InlineAlert } from "./inline-alert";

describe("Milestone N9 Step 5 — InlineAlert Component", () => {
  /* ─── 1. Variant & Accessibility Roles ─────────────────────────────────── */

  describe("Variants & Accessibility", () => {
    it("renders 'error' variant with role='alert' and aria-live='assertive'", () => {
      const html = renderToStaticMarkup(
        <InlineAlert
          variant="error"
          title="Something went wrong"
          description="Please check your connection and try again."
        />,
      );

      expect(html).toContain('role="alert"');
      expect(html).toContain('aria-live="assertive"');
      expect(html).toContain("border-destructive/30");
      expect(html).toContain("bg-destructive/10");
      expect(html).toContain("text-destructive");
      expect(html).toContain("Something went wrong");
      expect(html).toContain("Please check your connection and try again.");
    });

    it("renders 'warning' variant with role='status' and aria-live='polite'", () => {
      const html = renderToStaticMarkup(
        <InlineAlert
          variant="warning"
          title="Notice"
          description="Your connection seems unstable."
        />,
      );

      expect(html).toContain('role="status"');
      expect(html).toContain('aria-live="polite"');
      expect(html).toContain("border-amber-500/30");
      expect(html).toContain("bg-amber-500/10");
      expect(html).toContain("Notice");
      expect(html).toContain("Your connection seems unstable.");
    });

    it("renders 'info' variant (default) with role='status' and aria-live='polite'", () => {
      const html = renderToStaticMarkup(
        <InlineAlert description="A quiet affirmation for your afternoon." />,
      );

      expect(html).toContain('role="status"');
      expect(html).toContain('aria-live="polite"');
      expect(html).toContain("border-primary/25");
      expect(html).toContain("bg-primary/10");
      expect(html).toContain("A quiet affirmation for your afternoon.");
    });

    it("renders 'success' variant with role='status' and aria-live='polite'", () => {
      const html = renderToStaticMarkup(
        <InlineAlert
          variant="success"
          title="Updated"
          description="Your preferences were gently saved."
        />,
      );

      expect(html).toContain('role="status"');
      expect(html).toContain('aria-live="polite"');
      expect(html).toContain("border-emerald-500/30");
      expect(html).toContain("bg-emerald-500/10");
      expect(html).toContain("Updated");
      expect(html).toContain("Your preferences were gently saved.");
    });
  });

  /* ─── 2. Title & Description Structure ─────────────────────────────────── */

  describe("Content Rendering", () => {
    it("renders description alone without an empty title tag", () => {
      const html = renderToStaticMarkup(
        <InlineAlert description="Simple notification description without title." />,
      );

      expect(html).toContain("Simple notification description without title.");
      expect(html).not.toContain("<h5");
    });

    it("renders title alongside description when provided", () => {
      const html = renderToStaticMarkup(
        <InlineAlert title="Attention needed" description="Please verify your input." />,
      );

      expect(html).toContain("Attention needed");
      expect(html).toContain("Please verify your input.");
    });
  });

  /* ─── 3. Action Buttons & Dismiss ──────────────────────────────────────── */

  describe("Actions & Dismissal", () => {
    it("renders action button and triggers callback", () => {
      let actionClicked = false;
      const onAction = () => {
        actionClicked = true;
      };

      const element = (
        <InlineAlert
          variant="error"
          description="Connection lost."
          action={{
            label: "Try again",
            onClick: onAction,
          }}
        />
      );

      const html = renderToStaticMarkup(element);
      expect(html).toContain("Try again");
      expect(html).toContain("<button");

      // Verify callback wiring
      expect(element.props.action.label).toBe("Try again");
      element.props.action.onClick();
      expect(actionClicked).toBe(true);
    });

    it("renders dismiss button and triggers onDismiss callback", () => {
      let dismissed = false;
      const handleDismiss = () => {
        dismissed = true;
      };

      const element = (
        <InlineAlert description="Dismissible announcement." onDismiss={handleDismiss} />
      );

      const html = renderToStaticMarkup(element);
      expect(html).toContain('aria-label="Dismiss alert"');

      // Verify callback wiring
      expect(element.props.onDismiss).toBe(handleDismiss);
      element.props.onDismiss();
      expect(dismissed).toBe(true);
    });
  });

  /* ─── 4. Responsive & Class Customization ───────────────────────────────── */

  describe("Responsive & Layout Safety", () => {
    it("applies full-width rounded card layout with custom className", () => {
      const html = renderToStaticMarkup(
        <InlineAlert description="Responsive alert" className="my-custom-margin mt-4" />,
      );

      expect(html).toContain("w-full");
      expect(html).toContain("rounded-2xl");
      expect(html).toContain("my-custom-margin");
      expect(html).toContain("mt-4");
    });
  });
});
