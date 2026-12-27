import React from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { CitationItem } from '../types';

interface MarkdownWithCitationsProps {
  content: string;
  citations?: CitationItem[];
  onCitationClick?: (citation: CitationItem) => void;
}

function isSafeUrl(href?: string): boolean {
  if (!href) return false;
  try {
    const url = new URL(href, window.location.origin);
    return url.protocol === 'http:' || url.protocol === 'https:' || url.protocol === 'mailto:';
  } catch {
    return false;
  }
}

export function MarkdownWithCitations({
  content,
  citations = [],
  onCitationClick,
}: MarkdownWithCitationsProps) {
  const citationMap = new Map(citations.map((c) => [c.sourceId.toUpperCase(), c]));

  // Replace [S1], [S2] inline markers with clean markdown links to a custom citation URI scheme
  // so react-markdown parses them safely inside paragraphs, lists, tables, and headings.
  const processed =
    citations.length > 0 && onCitationClick
      ? content.replace(/\[(S\d+)\]/gi, (match, id: string) => {
          const upper = id.toUpperCase();
          if (citationMap.has(upper)) {
            return `[${upper}](#documind-cite-${upper})`;
          }
          return match;
        })
      : content;

  return (
    <div className="documind-prose text-slate-800 dark:text-slate-200">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a({ href, children }) {
            if (href && href.startsWith('#documind-cite-')) {
              const sourceId = href.replace('#documind-cite-', '').toUpperCase();
              const cite = citationMap.get(sourceId);
              if (cite && onCitationClick) {
                return (
                  <button
                    type="button"
                    onClick={() => onCitationClick(cite)}
                    title={`${cite.documentName} · Page ${cite.pageNumber}`}
                    className="inline-flex items-center mx-0.5 px-1.5 py-0.5 text-[11px] font-mono font-medium rounded bg-blue-50 dark:bg-blue-950/70 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 hover:bg-blue-100 dark:hover:bg-blue-900/70 transition-colors cursor-pointer align-baseline tabular-nums"
                  >
                    {sourceId}
                  </button>
                );
              }
            }
            if (!isSafeUrl(href)) {
              return <span>{children}</span>;
            }
            return (
              <a
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className="text-blue-700 dark:text-blue-400 underline underline-offset-2 hover:text-blue-800"
              >
                {children}
              </a>
            );
          },
        }}
      >
        {processed}
      </ReactMarkdown>
    </div>
  );
}
