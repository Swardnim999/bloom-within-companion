import React from "react";

export interface ListBlock {
  type: "ul" | "ol";
  items: string[];
  start?: number;
}

export interface ParagraphBlock {
  type: "p";
  lines: string[];
}

export type MarkdownBlock = ListBlock | ParagraphBlock;

/**
 * Strips backslash escapes before markdown punctuation (e.g. \*\* -> **, \* -> *).
 */
export function unescapeMarkdown(text: string): string {
  return text.replace(/\\([*_`~[\]()\\#+!>-])/g, "$1");
}

/**
 * Parses inline Markdown formatting (bold, italic, bold+italic, inline code).
 * Returns array of React nodes with zero raw markdown syntax characters.
 */
export function renderMarkdownInline(rawText: string): React.ReactNode[] {
  if (!rawText) return [];

  // Normalize markdown escape characters first
  const text = unescapeMarkdown(rawText);

  // Regex captures:
  // 1 & 2: ***bold and italic***
  // 1 & 3: ___bold and italic___
  // 1 & 4: **bold**
  // 1 & 5: __bold__
  // 1 & 6: `code`
  // 1 & 7: *italic*
  // 1 & 8: _italic_
  const tokenRegex =
    /(\*\*\*(.+?)\*\*\*|___(.+?)___|\*\*(.+?)\*\*|__(.+?)__|`([^`]+?)`|\*([^*\s](?:[^*]*?[^*\s])?)\*|_([^_\s](?:[^_]*?[^_\s])?)_)/g;

  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(text)) !== null) {
    const matchIndex = match.index;
    if (matchIndex > lastIndex) {
      nodes.push(text.slice(lastIndex, matchIndex));
    }

    const fullMatch = match[0];
    const boldItalicText = match[2] ?? match[3];
    const boldText = match[4] ?? match[5];
    const codeText = match[6];
    const italicText = match[7] ?? match[8];

    const key = `inline-${matchIndex}`;

    if (boldItalicText) {
      nodes.push(
        <strong key={key} className="font-semibold text-foreground">
          <em className="italic">{renderMarkdownInline(boldItalicText)}</em>
        </strong>,
      );
    } else if (boldText) {
      nodes.push(
        <strong key={key} className="font-semibold text-foreground">
          {renderMarkdownInline(boldText)}
        </strong>,
      );
    } else if (italicText) {
      nodes.push(
        <em key={key} className="italic">
          {renderMarkdownInline(italicText)}
        </em>,
      );
    } else if (codeText) {
      nodes.push(
        <code
          key={key}
          className="rounded bg-muted/60 px-1 py-0.5 font-mono text-[0.85em] text-foreground"
        >
          {codeText}
        </code>,
      );
    } else {
      nodes.push(fullMatch);
    }

    lastIndex = matchIndex + fullMatch.length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}

/**
 * Parses raw text into semantic blocks (paragraphs, bullet lists, numbered lists).
 */
export function parseMarkdownBlocks(rawText: string): MarkdownBlock[] {
  const lines = rawText.split(/\r?\n/);
  const blocks: MarkdownBlock[] = [];
  let currentBlock: MarkdownBlock | null = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    // Empty line: closes any currently open block
    if (!trimmed) {
      if (currentBlock) {
        blocks.push(currentBlock);
        currentBlock = null;
      }
      continue;
    }

    // Unordered bullet list item: starts with "- ", "* ", or "• "
    const ulMatch = line.match(/^\s*[-*•]\s+(.*)$/);
    if (ulMatch) {
      if (currentBlock && currentBlock.type === "ul") {
        currentBlock.items.push(ulMatch[1]);
      } else {
        if (currentBlock) blocks.push(currentBlock);
        currentBlock = { type: "ul", items: [ulMatch[1]] };
      }
      continue;
    }

    // Ordered numbered list item: starts with "1. ", "2. ", etc.
    const olMatch = line.match(/^\s*(\d+)\.\s+(.*)$/);
    if (olMatch) {
      const itemNumber = Number.parseInt(olMatch[1], 10);
      const itemText = olMatch[2];
      if (currentBlock && currentBlock.type === "ol") {
        const expectedNext = (currentBlock.start ?? 1) + currentBlock.items.length;
        // If an unseparated block explicitly restarts at 1 after item 1+, start a new <ol>
        if (itemNumber === 1 && expectedNext > 1) {
          blocks.push(currentBlock);
          currentBlock = { type: "ol", items: [itemText], start: 1 };
        } else {
          currentBlock.items.push(itemText);
        }
      } else {
        if (currentBlock) blocks.push(currentBlock);
        currentBlock = {
          type: "ol",
          items: [itemText],
          start: Number.isFinite(itemNumber) && itemNumber > 0 ? itemNumber : 1,
        };
      }
      continue;
    }

    // Regular paragraph line
    if (currentBlock && currentBlock.type === "p") {
      currentBlock.lines.push(line);
    } else {
      if (currentBlock) blocks.push(currentBlock);
      currentBlock = { type: "p", lines: [line] };
    }
  }

  if (currentBlock) {
    blocks.push(currentBlock);
  }

  return blocks;
}
