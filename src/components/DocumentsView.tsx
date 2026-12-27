import React, { useRef, useState } from 'react';
import {
  FileText,
  History,
  Loader2,
  Menu,
  MessageSquare,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { api, formatBytes, formatRelativeDate } from '../lib/api';
import type { DocumentInsight, DocumentItem } from '../types';

interface DocumentsViewProps {
  documents: DocumentItem[];
  onRefresh: () => Promise<void>;
  onOpenInWorkspace: (docId: string) => void;
  onAskQuestion: (docId: string, question: string) => void;
  onLoadSamples: () => Promise<void>;
  samplesLoading: boolean;
  onOpenMobileMenu: () => void;
}

const DEFAULT_COLLECTIONS = ['General', 'Annual Reports', 'Security & Legal', 'Research', 'Notes'];

export function DocumentsView({
  documents,
  onRefresh,
  onOpenInWorkspace,
  onAskQuestion,
  onLoadSamples,
  samplesLoading,
  onOpenMobileMenu,
}: DocumentsViewProps) {
  const [search, setSearch] = useState('');
  const [activeCollection, setActiveCollection] = useState('All');
  const [uploadCollection, setUploadCollection] = useState('General');
  const [uploading, setUploading] = useState(false);
  const [replacingId, setReplacingId] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [selectedInsightDoc, setSelectedInsightDoc] = useState<DocumentItem | null>(null);
  const [insightData, setInsightData] = useState<DocumentInsight | null>(null);
  const [insightLoading, setInsightLoading] = useState(false);
  const [historyDoc, setHistoryDoc] = useState<DocumentItem | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const replaceTargetIdRef = useRef<string | null>(null);

  const collections = [
    'All',
    ...Array.from(new Set([...documents.map((d) => d.collection)])).sort(),
  ];

  const filtered = documents.filter((doc) => {
    const matchesCollection = activeCollection === 'All' || doc.collection === activeCollection;
    const matchesSearch =
      !search.trim() ||
      doc.originalName.toLowerCase().includes(search.trim().toLowerCase()) ||
      doc.collection.toLowerCase().includes(search.trim().toLowerCase());
    return matchesCollection && matchesSearch;
  });

  const handleUploadFiles = async (files: FileList | File[]) => {
    const list = Array.from(files);
    if (list.length === 0) return;
    setError(null);
    setStatusNotice(null);
    setUploading(true);
    let successCount = 0;

    try {
      for (const file of list) {
        await api.uploadDocument(file, uploadCollection);
        successCount += 1;
      }
      await onRefresh();
      setStatusNotice(
        `Indexed ${successCount} ${successCount === 1 ? 'document' : 'documents'} successfully.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const handleReplaceFile = async (docId: string, file: File) => {
    setError(null);
    setStatusNotice(null);
    setReplacingId(docId);
    try {
      await api.replaceDocument(docId, file);
      await onRefresh();
      setStatusNotice('Document replaced and re-indexed with a new version.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to replace document.');
    } finally {
      setReplacingId(null);
    }
  };

  const handleDelete = async (docId: string) => {
    setError(null);
    try {
      await api.deleteDocument(docId);
      setConfirmDeleteId(null);
      if (selectedInsightDoc?.id === docId) setSelectedInsightDoc(null);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete document.');
    }
  };

  const openInsights = async (doc: DocumentItem, force = false) => {
    setSelectedInsightDoc(doc);
    setHistoryDoc(null);
    setError(null);
    if (doc.insights && doc.insights.forVersion === doc.version && !force) {
      setInsightData(doc.insights);
      return;
    }
    setInsightLoading(true);
    setInsightData(null);
    try {
      const res = await api.generateInsights(doc.id, force);
      setInsightData(res.insights);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate insights.');
    } finally {
      setInsightLoading(false);
    }
  };

  const handleCollectionChange = async (doc: DocumentItem, newCollection: string) => {
    try {
      await api.updateDocumentMeta(doc.id, { collection: newCollection });
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update collection.');
    }
  };

  return (
    <div className="flex-1 h-full flex flex-col min-w-0 bg-slate-50 dark:bg-[#0B1120]">
      {/* Header */}
      <header className="h-14 px-4 sm:px-6 flex items-center justify-between gap-4 bg-white dark:bg-[#0F172A] border-b border-slate-200 dark:border-slate-800 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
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
              Document Library
            </h1>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {documents.length} {documents.length === 1 ? 'file' : 'files'} · PDF, OCR fallback, TXT, and Markdown
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void onLoadSamples()}
            disabled={samplesLoading}
            className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60 cursor-pointer whitespace-nowrap"
          >
            {samplesLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            Load Samples
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white disabled:opacity-60 cursor-pointer whitespace-nowrap"
          >
            {uploading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Upload className="w-3.5 h-3.5" />
            )}
            Upload File
          </button>
        </div>
      </header>

      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".pdf,.txt,.md"
        className="hidden"
        onChange={(e) => {
          if (e.target.files) void handleUploadFiles(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={replaceInputRef}
        type="file"
        accept=".pdf,.txt,.md"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          const targetId = replaceTargetIdRef.current;
          if (file && targetId) void handleReplaceFile(targetId, file);
          e.target.value = '';
        }}
      />

      {/* Body Split */}
      <div className="flex-1 flex min-h-0">
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
          {/* Drag & Drop Zone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              if (e.dataTransfer.files) void handleUploadFiles(e.dataTransfer.files);
            }}
            className={`rounded-xl border border-dashed p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-colors ${
              dragActive
                ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/30'
                : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A]'
            }`}
          >
            <div>
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                Drop PDF, TXT, or Markdown files to index
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Up to 15 MB per file · Automatic OCR when scanned PDFs have no embedded text.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <select
                value={uploadCollection}
                onChange={(e) => setUploadCollection(e.target.value)}
                aria-label="Target collection"
                className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200"
              >
                {DEFAULT_COLLECTIONS.map((col) => (
                  <option key={col} value={col}>
                    {col}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploading}
                className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
              >
                {uploading ? 'Indexing…' : 'Browse'}
              </button>
            </div>
          </div>

          {error && (
            <div className="px-4 py-2.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex items-center justify-between">
              <span>{error}</span>
              <button type="button" onClick={() => setError(null)} className="cursor-pointer underline">
                Dismiss
              </button>
            </div>
          )}

          {statusNotice && (
            <div className="px-4 py-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-300 flex items-center justify-between">
              <span>{statusNotice}</span>
              <button
                type="button"
                onClick={() => setStatusNotice(null)}
                className="cursor-pointer underline"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Filter Toolbar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-200/60 dark:bg-slate-800/80 overflow-x-auto max-w-full">
              {collections.map((col) => (
                <button
                  key={col}
                  type="button"
                  onClick={() => setActiveCollection(col)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    activeCollection === col
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {col}
                </button>
              ))}
            </div>

            <div className="relative w-full sm:w-64">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search documents…"
                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/25"
              />
            </div>
          </div>

          {/* Document Table */}
          {filtered.length === 0 ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] py-16 px-6 text-center">
              <FileText className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto mb-3" />
              <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                {documents.length === 0 ? 'Your library is empty' : 'No matching documents'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {documents.length === 0
                  ? 'Upload a PDF above or load the two sample Meridian Cloud reports to explore.'
                  : 'Try clearing your search or switching collections.'}
              </p>
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[760px]">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 px-4">Document</th>
                    <th className="py-2.5 px-3">Collection</th>
                    <th className="py-2.5 px-3 text-right">Pages</th>
                    <th className="py-2.5 px-3 text-right">Chunks</th>
                    <th className="py-2.5 px-3 text-right">Size</th>
                    <th className="py-2.5 px-3">Version</th>
                    <th className="py-2.5 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                  {filtered.map((doc) => (
                    <tr
                      key={doc.id}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900 dark:text-slate-100 truncate max-w-[290px]">
                          {doc.originalName}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                          {doc.usedOcr ? 'OCR Indexed' : 'Indexed'} · {formatRelativeDate(doc.updatedAt)} ·{' '}
                          {doc.wordCount.toLocaleString()} words
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <select
                          value={doc.collection}
                          onChange={(e) => void handleCollectionChange(doc, e.target.value)}
                          aria-label={`Collection for ${doc.originalName}`}
                          className="text-xs bg-transparent border border-slate-200 dark:border-slate-700 rounded px-2 py-1 text-slate-700 dark:text-slate-300"
                        >
                          {Array.from(new Set([...DEFAULT_COLLECTIONS, doc.collection])).map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {doc.pageCount}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {doc.chunkCount}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {formatBytes(doc.fileSize)}
                      </td>
                      <td className="py-3 px-3 font-mono tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => {
                            setHistoryDoc(doc);
                            setSelectedInsightDoc(null);
                          }}
                          className="inline-flex items-center gap-1 hover:text-blue-700 dark:hover:text-blue-400 cursor-pointer"
                          title="View version history"
                        >
                          v{doc.version}
                          {doc.versionHistory.length > 0 && <History className="w-3 h-3" />}
                        </button>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => void openInsights(doc)}
                            className="px-2 py-1 rounded text-xs font-medium text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/60 flex items-center gap-1 cursor-pointer"
                            title="AI Summary & Key Facts"
                          >
                            <Sparkles className="w-3.5 h-3.5" />
                            Brief
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenInWorkspace(doc.id)}
                            className="p-1.5 rounded text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            title="Open in workspace"
                            aria-label="Open in workspace"
                          >
                            <MessageSquare className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={replacingId === doc.id}
                            onClick={() => {
                              replaceTargetIdRef.current = doc.id;
                              replaceInputRef.current?.click();
                            }}
                            className="p-1.5 rounded text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
                            title="Replace with new version"
                            aria-label="Replace with new version"
                          >
                            {replacingId === doc.id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <RefreshCw className="w-3.5 h-3.5" />
                            )}
                          </button>
                          {confirmDeleteId === doc.id ? (
                            <div className="inline-flex items-center gap-1 ml-1">
                              <button
                                type="button"
                                onClick={() => void handleDelete(doc.id)}
                                className="px-2 py-1 rounded bg-red-600 text-white text-[11px] font-medium cursor-pointer"
                              >
                                Delete
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-1.5 py-1 text-[11px] text-slate-500 cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(doc.id)}
                              className="p-1.5 rounded text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                              title="Delete document"
                              aria-label="Delete document"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Right Briefing Drawer (AI Insights) */}
        {selectedInsightDoc && (
          <aside className="w-full max-w-[400px] border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] h-full flex flex-col shrink-0">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                  Document Briefing
                </div>
                <div className="text-[11px] text-slate-500 truncate">
                  {selectedInsightDoc.originalName} · v{selectedInsightDoc.version}
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => void openInsights(selectedInsightDoc, true)}
                  disabled={insightLoading}
                  className="p-1.5 rounded text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  title="Regenerate briefing"
                  aria-label="Regenerate briefing"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${insightLoading ? 'animate-spin' : ''}`} />
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedInsightDoc(null)}
                  className="p-1.5 rounded text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  aria-label="Close briefing"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
              {insightLoading ? (
                <div className="py-16 flex flex-col items-center text-slate-500">
                  <Loader2 className="w-5 h-5 animate-spin mb-2" />
                  <span>Analyzing document sections…</span>
                </div>
              ) : insightData ? (
                <>
                  <section>
                    <h3 className="font-semibold text-slate-900 dark:text-white mb-1.5">
                      Executive Summary
                    </h3>
                    <p className="text-slate-600 dark:text-slate-300 leading-relaxed text-[13px]">
                      {insightData.summary}
                    </p>
                  </section>

                  {insightData.takeaways.length > 0 && (
                    <section>
                      <h3 className="font-semibold text-slate-900 dark:text-white mb-1.5">
                        Key Takeaways
                      </h3>
                      <ul className="space-y-1.5 list-disc pl-4 text-slate-600 dark:text-slate-300 leading-relaxed">
                        {insightData.takeaways.map((item, i) => (
                          <li key={i}>{item}</li>
                        ))}
                      </ul>
                    </section>
                  )}

                  {insightData.keyMetrics.length > 0 && (
                    <section>
                      <h3 className="font-semibold text-slate-900 dark:text-white mb-1.5">
                        Key Numbers & Targets
                      </h3>
                      <ul className="space-y-1 text-slate-700 dark:text-slate-300 font-mono text-[11px] tabular-nums">
                        {insightData.keyMetrics.map((m, i) => (
                          <li key={i} className="py-1 border-b border-slate-100 dark:border-slate-800 last:border-0">
                            {m}
                          </li>
                        ))}
                      </ul>
                    </section>
                  )}

                  {insightData.keyDates.length > 0 && (
                    <section>
                      <h3 className="font-semibold text-slate-900 dark:text-white mb-1.5">
                        Key Dates
                      </h3>
                      <div className="space-y-1 text-slate-600 dark:text-slate-300">
                        {insightData.keyDates.map((d, i) => (
                          <div key={i}>{d}</div>
                        ))}
                      </div>
                    </section>
                  )}

                  {insightData.keyEntities.length > 0 && (
                    <section>
                      <h3 className="font-semibold text-slate-900 dark:text-white mb-1.5">
                        Entities & Topics
                      </h3>
                      <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                        {insightData.keyEntities.join(' · ')}
                      </p>
                    </section>
                  )}

                  {insightData.risksAndGaps.length > 0 && (
                    <section>
                      <h3 className="font-semibold text-slate-900 dark:text-white mb-1.5">
                        Risks & Open Gaps
                      </h3>
                      <ul className="space-y-1.5 list-disc pl-4 text-slate-600 dark:text-slate-300 leading-relaxed">
                        {insightData.risksAndGaps.map((r, i) => (
                          <li key={i}>{r}</li>
                        ))}
                      </ul>
                    </section>
                  )}

                  {insightData.suggestedQuestions.length > 0 && (
                    <section>
                      <h3 className="font-semibold text-slate-900 dark:text-white mb-2">
                        Ask This Document
                      </h3>
                      <div className="space-y-1.5">
                        {insightData.suggestedQuestions.map((q) => (
                          <button
                            key={q}
                            type="button"
                            onClick={() => onAskQuestion(selectedInsightDoc.id, q)}
                            className="w-full text-left px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-blue-500 hover:text-blue-700 dark:hover:text-blue-300 text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                          >
                            {q}
                          </button>
                        ))}
                      </div>
                    </section>
                  )}
                </>
              ) : (
                <p className="text-slate-500">No briefing available yet.</p>
              )}
            </div>
          </aside>
        )}

        {/* Right Version History Drawer */}
        {historyDoc && (
          <aside className="w-full max-w-[360px] border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] h-full flex flex-col shrink-0">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-900 dark:text-white">
                  Version History
                </div>
                <div className="text-[11px] text-slate-500 truncate">
                  {historyDoc.originalName}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setHistoryDoc(null)}
                className="p-1.5 rounded text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                aria-label="Close version history"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-3 text-xs">
              <div className="p-3 rounded-lg bg-blue-50/70 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900">
                <div className="font-mono font-semibold text-blue-800 dark:text-blue-300">
                  Current · v{historyDoc.version}
                </div>
                <div className="mt-1 text-slate-700 dark:text-slate-200">
                  {historyDoc.originalName}
                </div>
                <div className="mt-1 text-[11px] text-slate-500 font-mono tabular-nums">
                  {historyDoc.pageCount}p · {historyDoc.chunkCount} chunks ·{' '}
                  {formatBytes(historyDoc.fileSize)}
                </div>
              </div>
              {historyDoc.versionHistory.length === 0 ? (
                <p className="text-slate-500 px-1">
                  No previous versions recorded yet. Use the replace icon to upload an updated edition.
                </p>
              ) : (
                historyDoc.versionHistory.map((v) => (
                  <div
                    key={`${v.version}-${v.replacedAt}`}
                    className="p-3 rounded-lg border border-slate-200 dark:border-slate-800"
                  >
                    <div className="font-mono font-medium text-slate-700 dark:text-slate-300">
                      v{v.version} · Replaced {formatRelativeDate(v.replacedAt)}
                    </div>
                    <div className="mt-1 text-slate-600 dark:text-slate-400">{v.originalName}</div>
                    <div className="mt-1 text-[11px] text-slate-500 font-mono tabular-nums">
                      {v.pageCount}p · {v.chunkCount} chunks · {formatBytes(v.fileSize)}
                    </div>
                  </div>
                ))
              )}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}
