import { describe, it, expect } from "bun:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CompanionMarkdown } from "./companion-markdown";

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
});
