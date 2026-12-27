import React, { useState } from 'react';
import { Bookmark, Download, Menu, Search, Trash2 } from 'lucide-react';
import { formatRelativeDate } from '../lib/api';
import type { CitationItem, SavedInsight } from '../types';
import { MarkdownWithCitations } from './MarkdownWithCitations';

interface InsightsViewProps {
  insights: SavedInsight[];
  onDelete: (id: string) => Promise<void>;
  onOpenCitation: (citation: CitationItem) => void;
  onOpenMobileMenu: () => void;
}

export function InsightsView({
  insights,
  onDelete,
  onOpenCitation,
  onOpenMobileMenu,
}: InsightsViewProps) {
  const [query, setQuery] = useState('');

  const filtered = insights.filter((item) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      item.title.toLowerCase().includes(q) ||
      item.content.toLowerCase().includes(q) ||
      item.note.toLowerCase().includes(q)
    );
  });

  const handleExportAll = () => {
    if (insights.length === 0) return;
    const text = insights
      .map((item) => {
        const cites =
          item.citations.length > 0
            ? `\n\nSources: ${item.citations
                .map((c) => `[${c.sourceId}] ${c.documentName} p.${c.pageNumber}`)
                .join(' · ')}`
            : '';
        return `## ${item.title}\n\n${item.content}${cites}`;
      })
      .join('\n\n---\n\n');
    const blob = new Blob([`# DocuMind AI — Saved Insights\n\n${text}`], {
      type: 'text/markdown;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = window.document.createElement('a');
    a.href = url;
    a.download = 'documind-saved-insights.md';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex-1 h-full flex flex-col min-w-0 bg-slate-50 dark:bg-[#0B1120]">
      <header className="h-14 px-4 sm:px-6 flex items-center justify-between gap-4 bg-white dark:bg-[#0F172A] border-b border-slate-200 dark:border-slate-800 shrink-0">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            className="lg:hidden p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            aria-label="Open navigation"
          >
            <Menu className="w-4 h-4" />
          </button>
          <div>
            <h1 className="text-sm font-semibold text-slate-900 dark:text-white">
              Saved Insights
            </h1>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {insights.length} bookmarked {insights.length === 1 ? 'finding' : 'findings'} with preserved source citations
            </p>
          </div>
        </div>
        {insights.length > 0 && (
          <button
            type="button"
            onClick={handleExportAll}
            className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Export Notebook
          </button>
        )}
      </header>

      <div className="flex-1 overflow-y-auto p-4 sm:p-6">
        <div className="max-w-4xl mx-auto space-y-5">
          {insights.length > 0 && (
            <div className="relative max-w-sm">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search saved insights…"
                className="w-full pl-8 pr-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600/25"
              />
            </div>
          )}

          {filtered.length === 0 ? (
            <div className="rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 py-20 px-6 text-center">
              <Bookmark className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto mb-3" />
              <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                {insights.length === 0 ? 'No saved insights yet' : 'No matching insights'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-sm mx-auto">
                Click Save on any answer in the workspace to collect verified findings and citations here.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {filtered.map((item) => (
                <article
                  key={item.id}
                  className="rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 p-5 sm:p-6"
                >
                  <div className="flex items-start justify-between gap-4 pb-3 mb-3 border-b border-slate-100 dark:border-slate-800">
                    <div className="min-w-0">
                      <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                        {item.title}
                      </h2>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        Saved {formatRelativeDate(item.createdAt)}
                        {item.citations.length > 0
                          ? ` · ${item.citations.length} cited sources`
                          : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void onDelete(item.id)}
                      className="p-1.5 rounded text-slate-400 hover:text-red-600 dark:hover:text-red-400 cursor-pointer shrink-0"
                      title="Remove saved insight"
                      aria-label="Remove saved insight"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  <MarkdownWithCitations
                    content={item.content}
                    citations={item.citations}
                    onCitationClick={onOpenCitation}
                  />
                </article>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
