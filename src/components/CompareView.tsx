import React, { useState } from 'react';
import { Check, Download, GitCompare, Loader2, Menu, Trash2 } from 'lucide-react';
import { api, formatRelativeDate } from '../lib/api';
import type { ComparisonItem, DocumentItem } from '../types';
import { MarkdownWithCitations } from './MarkdownWithCitations';

interface CompareViewProps {
  documents: DocumentItem[];
  comparisons: ComparisonItem[];
  onRefreshComparisons: () => Promise<void>;
  onOpenMobileMenu: () => void;
}

export function CompareView({
  documents,
  comparisons,
  onRefreshComparisons,
  onOpenMobileMenu,
}: CompareViewProps) {
  const readyDocs = documents.filter((d) => d.status === 'ready' || d.status === 'ocr_ready');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [focusPrompt, setFocusPrompt] = useState(
    'Compare key objectives, metrics, SLAs/commitments, security guarantees, timelines, and discrepancies.'
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<string | null>(comparisons[0]?.id || null);

  const activeComparison =
    comparisons.find((c) => c.id === activeId) || comparisons[0] || null;

  const toggleDoc = (id: string) => {
    setSelectedIds((prev) => {
      if (prev.includes(id)) return prev.filter((item) => item !== id);
      if (prev.length >= 4) return prev;
      return [...prev, id];
    });
  };

  const handleRunCompare = async () => {
    if (selectedIds.length < 2) {
      setError('Select at least 2 documents to compare.');
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const res = await api.createComparison({
        documentIds: selectedIds,
        focusPrompt: focusPrompt.trim(),
      });
      await onRefreshComparisons();
      setActiveId(res.comparison.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to compare documents.');
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async (id: string) => {
    await api.deleteComparison(id);
    if (activeId === id) setActiveId(null);
    await onRefreshComparisons();
  };

  const handleExport = (comp: ComparisonItem) => {
    const content = `# ${comp.title}\n\nDocuments: ${comp.documentNames.join(', ')}\n\nFocus: ${comp.focusPrompt}\n\n---\n\n${comp.markdown}`;
    const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = window.document.createElement('a');
    a.href = url;
    a.download = `${comp.title.replace(/[^a-z0-9-_]+/gi, '_')}.md`;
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
              Multi-Document Comparison
            </h1>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Select 2 to 4 documents to generate a structured comparison matrix and conflict report
            </p>
          </div>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto p-4 sm:p-6">
        <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Setup Column */}
          <div className="lg:col-span-4 space-y-5">
            <div className="rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 p-5 space-y-4">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  New Comparison
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Choose 2–4 indexed files ({selectedIds.length} selected)
                </p>
              </div>

              {readyDocs.length < 2 ? (
                <p className="text-xs text-slate-500 py-2">
                  Upload at least 2 documents (or load the 2 sample Meridian Cloud PDFs) to run a comparison.
                </p>
              ) : (
                <div className="space-y-1.5 max-h-60 overflow-y-auto">
                  {readyDocs.map((doc) => {
                    const checked = selectedIds.includes(doc.id);
                    return (
                      <button
                        key={doc.id}
                        type="button"
                        onClick={() => toggleDoc(doc.id)}
                        className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-left text-xs border transition-colors cursor-pointer ${
                          checked
                            ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/40 text-blue-900 dark:text-blue-200'
                            : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                        }`}
                      >
                        <span
                          className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                            checked
                              ? 'bg-blue-700 border-blue-700 text-white'
                              : 'border-slate-300 dark:border-slate-600'
                          }`}
                        >
                          {checked && <Check className="w-3 h-3" />}
                        </span>
                        <span className="truncate flex-1">{doc.originalName}</span>
                        <span className="font-mono text-[11px] text-slate-400 tabular-nums shrink-0">
                          {doc.pageCount}p
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Comparison focus
                </label>
                <textarea
                  rows={3}
                  value={focusPrompt}
                  onChange={(e) => setFocusPrompt(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600/25 resize-none"
                />
              </div>

              {error && (
                <div className="p-2.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
                  {error}
                </div>
              )}

              <button
                type="button"
                disabled={loading || selectedIds.length < 2}
                onClick={() => void handleRunCompare()}
                className="w-full py-2.5 px-4 rounded-lg bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-xs font-medium flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
              >
                {loading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <GitCompare className="w-3.5 h-3.5" />
                )}
                {loading ? 'Comparing documents…' : 'Compare Selected'}
              </button>
            </div>

            {/* Past Comparisons */}
            {comparisons.length > 0 && (
              <div className="rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 p-4 space-y-2">
                <div className="text-xs font-semibold text-slate-900 dark:text-white px-1">
                  Saved Comparisons ({comparisons.length})
                </div>
                <div className="space-y-1">
                  {comparisons.map((comp) => (
                    <div
                      key={comp.id}
                      className={`group flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs transition-colors ${
                        activeComparison?.id === comp.id
                          ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white font-medium'
                          : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setActiveId(comp.id)}
                        className="flex-1 text-left truncate cursor-pointer"
                      >
                        {comp.title}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(comp.id)}
                        className="opacity-0 group-hover:opacity-100 p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                        aria-label="Delete comparison"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Output Column */}
          <div className="lg:col-span-8">
            {loading ? (
              <div className="rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 py-24 flex flex-col items-center text-slate-500">
                <Loader2 className="w-6 h-6 animate-spin mb-3" />
                <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                  Cross-referencing documents…
                </p>
                <p className="text-xs mt-1">Extracting side-by-side figures, overlaps, and conflicts.</p>
              </div>
            ) : activeComparison ? (
              <article className="rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 p-6 sm:p-8">
                <div className="flex flex-wrap items-start justify-between gap-4 pb-4 mb-5 border-b border-slate-200 dark:border-slate-800">
                  <div className="min-w-0">
                    <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
                      {activeComparison.title}
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      {activeComparison.documentNames.join(' · ')} ·{' '}
                      {formatRelativeDate(activeComparison.createdAt)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleExport(activeComparison)}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5 cursor-pointer shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Export Markdown
                  </button>
                </div>

                <MarkdownWithCitations content={activeComparison.markdown} />
              </article>
            ) : (
              <div className="rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 py-24 px-6 text-center">
                <GitCompare className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto mb-3" />
                <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                  Ready to compare documents
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-sm mx-auto">
                  Select 2 to 4 files on the left to produce a structured side-by-side table,
                  agreement summary, and discrepancy report.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
