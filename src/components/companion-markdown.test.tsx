import { describe, it, expect } from "bun:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CompanionMarkdown } from "./companion-markdown";
import { parseMarkdownBlocks } from "@/lib/companion-markdown-parser";

describe("CompanionMarkdown Component", () => {
  /* 1. Bold rendering */
  it('renders "**Breakfast:** Paneer Bhurji" with Breakfast bold and no raw asterisks', () => {
    const text = "**Breakfast:** Paneer Bhurji with Whole Wheat Paratha";
    const html = renderToStaticMarkup(React.createElement(CompanionMarkdown, { text }));

    expect(html).toContain('<strong class="font-semibold text-foreground">Breakfast:</strong>');
    expect(html).toContain("Paneer Bhurji with Whole Wheat Paratha");
    expect(html).not.toContain("**");
    expect(html).not.toContain("\\*\\*");
  });

  /* 2. Bullet list rendering */
  it("renders bullet lists as actual list elements rather than literal Markdown characters", () => {
    const text = `Here are your meals for today:
- **Breakfast:** Oatmeal with Berries
- **Lunch:** Quinoa Salad
- **Dinner:** Paneer Tikka Masala`;

    const html = renderToStaticMarkup(React.createElement(CompanionMarkdown, { text }));

    expect(html).toContain("<ul");
    expect(html).toContain("<li");
    expect(html).toContain('<strong class="font-semibold text-foreground">Breakfast:</strong>');
    expect(html).toContain('<strong class="font-semibold text-foreground">Lunch:</strong>');
    expect(html).toContain('<strong class="font-semibold text-foreground">Dinner:</strong>');
    // Bullet marker character '-' should not appear as literal text
    expect(html).not.toContain("- **");
    expect(html).not.toContain("**");
  });

  it("renders asterisk bullets (* item) as list elements", () => {
    const text = `Plan options:
* **Option 1:** Soup
* **Option 2:** Salad`;

    const html = renderToStaticMarkup(React.createElement(CompanionMarkdown, { text }));

    expect(html).toContain("<ul");
    expect(html).toContain("<li");
    expect(html).toContain('<strong class="font-semibold text-foreground">Option 1:</strong>');
    expect(html).toContain('<strong class="font-semibold text-foreground">Option 2:</strong>');
    expect(html).not.toContain("* **");
  });

  /* 3. Numbered lists */
  it("renders numbered lists as ordered list elements", () => {
    const text = `Steps:
1. **First:** Hydrate with water
2. **Second:** Enjoy a gentle breakfast
3. **Third:** Rest when needed`;

    const html = renderToStaticMarkup(React.createElement(CompanionMarkdown, { text }));

    expect(html).toContain("<ol");
    expect(html).toContain("<li");
    expect(html).toContain('<strong class="font-semibold text-foreground">First:</strong>');
    expect(html).toContain('<strong class="font-semibold text-foreground">Second:</strong>');
    expect(html).toContain('<strong class="font-semibold text-foreground">Third:</strong>');
  });

  /* 4. Normal plain text remains normal */
  it("renders normal plain text cleanly with no unnecessary formatting", () => {
    const text = "I'm here with you. How are you feeling today?";
    const html = renderToStaticMarkup(React.createElement(CompanionMarkdown, { text }));

    expect(html).toContain("I&#x27;m here with you. How are you feeling today?");
    expect(html).not.toContain("<strong>");
    expect(html).not.toContain("<em>");
    expect(html).not.toContain("<ul>");
  });

  /* 5. Emojis remain intact */
  it("preserves emojis intact alongside markdown elements", () => {
    const text = "🌸 Tonight's dinner is **Paneer Tikka Masala**! ✨ Enjoy every bite 🥑";
    const html = renderToStaticMarkup(React.createElement(CompanionMarkdown, { text }));

    expect(html).toContain("🌸");
    expect(html).toContain("✨");
    expect(html).toContain("🥑");
    expect(html).toContain(
      '<strong class="font-semibold text-foreground">Paneer Tikka Masala</strong>',
    );
    expect(html).not.toContain("**");
  });

  /* 6. Line breaks and paragraphs */
  it("renders multi-paragraph and soft line breaks cleanly", () => {
    const text = `Tonight's dinner is **Paneer Tikka Masala with Whole Wheat Roti**.

It has around **470 calories** and **21g protein**.
Gentle and nourishing for your evening.`;

    const html = renderToStaticMarkup(React.createElement(CompanionMarkdown, { text }));

    // Two distinct paragraphs
    const paragraphCount = (html.match(/<p\b/g) || []).length;
    expect(paragraphCount).toBe(2);
    // Soft break between line 1 and line 2 of paragraph 2
    expect(html).toContain("<br/>");
    expect(html).toContain('<strong class="font-semibold text-foreground">470 calories</strong>');
    expect(html).toContain('<strong class="font-semibold text-foreground">21g protein</strong>');
  });

  /* 7. Italic and bold+italic combinations */
  it("renders italic and bold+italic combinations properly", () => {
    const text = "A *gentle* and ***deeply nourishing*** dinner.";
    const html = renderToStaticMarkup(React.createElement(CompanionMarkdown, { text }));

    expect(html).toContain('<em class="italic">gentle</em>');
    expect(html).toContain(
      '<strong class="font-semibold text-foreground"><em class="italic">deeply nourishing</em></strong>',
    );
    expect(html).not.toContain("***");
    expect(html).not.toContain("*gentle*");
  });

  /* 8. Escaped markdown characters */
  it("handles backslash-escaped markdown characters without leaking backslashes or raw asterisks", () => {
    const text = "\\*\\*Breakfast:\\*\\* Paneer Bhurji with Whole Wheat Paratha";
    const html = renderToStaticMarkup(React.createElement(CompanionMarkdown, { text }));

    expect(html).toContain('<strong class="font-semibold text-foreground">Breakfast:</strong>');
    expect(html).toContain("Paneer Bhurji with Whole Wheat Paratha");
    expect(html).not.toContain("\\*");
    expect(html).not.toContain("**");
  });

  /* 9. Meal follow-up response formatting */
  it("renders typical Companion meal follow-up responses correctly", () => {
    const text =
      "Tonight's dinner is **Paneer Tikka Masala with Whole Wheat Roti**, around **470 calories** and **21g protein**.";
    const html = renderToStaticMarkup(React.createElement(CompanionMarkdown, { text }));

    expect(html).toContain(
      '<strong class="font-semibold text-foreground">Paneer Tikka Masala with Whole Wheat Roti</strong>',
    );
    expect(html).toContain('<strong class="font-semibold text-foreground">470 calories</strong>');
    expect(html).toContain('<strong class="font-semibold text-foreground">21g protein</strong>');
    expect(html).not.toContain("**");
  });

  /* 10. Inline code */
  it("renders inline code formatting safely", () => {
    const text = "You can tap `Swap dinner` to choose another option.";
    const html = renderToStaticMarkup(React.createElement(CompanionMarkdown, { text }));

    expect(html).toContain("<code");
    expect(html).toContain("Swap dinner");
    expect(html).not.toContain("`Swap dinner`");
  });

  /* 11. XSS Safety */
  it("strictly escapes raw HTML script tags rather than executing them", () => {
    const text = "Here is some text <script>alert('xss')</script> and **bold**";
    const html = renderToStaticMarkup(React.createElement(CompanionMarkdown, { text }));

    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;alert(&#x27;xss&#x27;)&lt;/script&gt;");
    expect(html).toContain('<strong class="font-semibold text-foreground">bold</strong>');
  });

  /* 12. Empty and null safety */
  it("returns null for empty text", () => {
    const html = renderToStaticMarkup(React.createElement(CompanionMarkdown, { text: "" }));
    expect(html).toBe("");
  });

  /* 13. Ordered list numbering preservation */
  describe("Ordered list starting number preservation", () => {
    it("renders ordinary consecutive numbered lists as a single <ol start='1'>", () => {
      const text = "1. First\n2. Second\n3. Third\n4. Fourth\n5. Fifth";
      const blocks = parseMarkdownBlocks(text);
      expect(blocks).toEqual([
        { type: "ol", start: 1, items: ["First", "Second", "Third", "Fourth", "Fifth"] },
      ]);

      const html = renderToStaticMarkup(React.createElement(CompanionMarkdown, { text }));
      expect((html.match(/<ol\b/g) || []).length).toBe(1);
      expect(html).toContain('start="1"');
      expect((html.match(/<li\b/g) || []).length).toBe(5);
    });

    it("preserves numbers 1 through 5 across loose lists separated by blank lines", () => {
      const text = [
        "1. **Rest:** Take a quiet breath.",
        "",
        "2. **Hydrate:** Drink warm water.",
        "",
        "3. **Move:** Gentle shoulder rolls.",
        "",
        "4. **Nourish:** Warm balanced meal.",
        "",
        "5. **Reflect:** Journal one line.",
      ].join("\n");

      const blocks = parseMarkdownBlocks(text);
      expect(blocks.map((b) => (b.type === "ol" ? b.start : null))).toEqual([1, 2, 3, 4, 5]);

      const html = renderToStaticMarkup(React.createElement(CompanionMarkdown, { text }));
      expect(html).toContain('<ol start="1"');
      expect(html).toContain('<ol start="2"');
      expect(html).toContain('<ol start="3"');
      expect(html).toContain('<ol start="4"');
      expect(html).toContain('<ol start="5"');
    });

    it("preserves numbering across lists separated by explanatory paragraphs", () => {
      const text = [
        "1. Morning check-in",
        "Notice how your body feels first.",
        "2. Evening wind-down",
      ].join("\n");

      const blocks = parseMarkdownBlocks(text);
      expect(blocks).toEqual([
        { type: "ol", start: 1, items: ["Morning check-in"] },
        { type: "p", lines: ["Notice how your body feels first."] },
        { type: "ol", start: 2, items: ["Evening wind-down"] },
      ]);

      const html = renderToStaticMarkup(React.createElement(CompanionMarkdown, { text }));
      expect(html).toContain('<ol start="1"');
      expect(html).toContain("<p");
      expect(html).toContain('<ol start="2"');
    });

    it("preserves lists starting at a number other than one", () => {
      const text = "3. Third priority\n4. Fourth priority";
      const blocks = parseMarkdownBlocks(text);
      expect(blocks).toEqual([
        { type: "ol", start: 3, items: ["Third priority", "Fourth priority"] },
      ]);

      const html = renderToStaticMarkup(React.createElement(CompanionMarkdown, { text }));
      expect(html).toContain('<ol start="3"');
    });

    it("keeps separate lists intentionally restarting at one distinct without concatenating", () => {
      const spacedLists = "1. Alpha\n2. Beta\n\n1. Gamma\n2. Delta";
      const spacedBlocks = parseMarkdownBlocks(spacedLists);
      expect(spacedBlocks).toEqual([
        { type: "ol", start: 1, items: ["Alpha", "Beta"] },
        { type: "ol", start: 1, items: ["Gamma", "Delta"] },
      ]);

      const backToBackLists = "1. Alpha\n2. Beta\n1. Gamma\n2. Delta";
      const backToBackBlocks = parseMarkdownBlocks(backToBackLists);
      expect(backToBackBlocks).toEqual([
        { type: "ol", start: 1, items: ["Alpha", "Beta"] },
        { type: "ol", start: 1, items: ["Gamma", "Delta"] },
      ]);

      const html = renderToStaticMarkup(
        React.createElement(CompanionMarkdown, { text: spacedLists }),
      );
      expect((html.match(/<ol start="1"/g) || []).length).toBe(2);
    });
  });
});
