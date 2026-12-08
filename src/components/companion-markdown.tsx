import React from "react";
import { parseMarkdownBlocks, renderMarkdownInline } from "@/lib/companion-markdown-parser";

export interface CompanionMarkdownProps {
  text: string;
  className?: string;
}

/**
 * Safe React Markdown renderer for Bloom Companion assistant responses.
 *
 * Supported syntax:
 * - **bold** and __bold__
 * - *italic* and _italic_
 * - ***bold & italic***
 * - `code`
 * - Bullet lists (- item, * item, • item)
 * - Numbered lists (1. item, 2. item)
 * - Line breaks / Paragraphs
 *
 * Guarantees:
 * - 100% XSS safe (uses pure React JSX text nodes, zero dangerouslySetInnerHTML)
 * - Emojis and plain text are perfectly preserved
 * - No raw markdown characters (**, *, etc.) leak to the user
 */
export function CompanionMarkdown({ text, className = "" }: CompanionMarkdownProps) {
  if (!text) return null;

  const blocks = parseMarkdownBlocks(text);
  if (blocks.length === 0) return null;

  return (
    <div className={`space-y-2 leading-relaxed ${className}`}>
      {blocks.map((block, bIdx) => {
        if (block.type === "ul") {
          return (
            <ul key={`ul-${bIdx}`} className="my-1.5 list-disc pl-5 space-y-1">
              {block.items.map((item, iIdx) => (
                <li key={`ul-${bIdx}-${iIdx}`} className="leading-relaxed">
                  {renderMarkdownInline(item)}
                </li>
              ))}
            </ul>
          );
        }

        if (block.type === "ol") {
          return (
            <ol
              key={`ol-${bIdx}`}
              start={block.start ?? 1}
              className="my-1.5 list-decimal pl-5 space-y-1"
            >
              {block.items.map((item, iIdx) => (
                <li key={`ol-${bIdx}-${iIdx}`} className="leading-relaxed">
                  {renderMarkdownInline(item)}
                </li>
              ))}
            </ol>
          );
        }

        if (block.type === "p") {
          return (
            <p key={`p-${bIdx}`} className="leading-relaxed">
              {block.lines.map((line, lIdx) => (
                <React.Fragment key={`line-${lIdx}`}>
                  {lIdx > 0 && <br />}
                  {renderMarkdownInline(line)}
                </React.Fragment>
              ))}
            </p>
          );
        }

        return null;
      })}
    </div>
  );
}
