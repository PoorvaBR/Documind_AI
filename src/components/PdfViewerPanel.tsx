import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Loader2,
  RotateCw,
  Search,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import { api } from '../lib/api';
import type { CitationItem, DocumentItem } from '../types';

interface PdfViewerPanelProps {
  document: DocumentItem | null;
  targetPage: number;
  activeCitation: CitationItem | null;
  onClose?: () => void;
  onClearCitation?: () => void;
}

export function PdfViewerPanel({
  document: doc,
  targetPage,
  activeCitation,
  onClose,
  onClearCitation,
}: PdfViewerPanelProps) {
  const [numPages, setNumPages] = useState(1);
  const [pageNumber, setPageNumber] = useState(1);
  const [scale, setScale] = useState(1.1);
  const [rotation, setRotation] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [textChunks, setTextChunks] = useState<Array<{ id: string; pageNumber: number; content: string }>>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [matchingPages, setMatchingPages] = useState<number[]>([]);
  const [showSearch, setShowSearch] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const renderTaskRef = useRef<RenderTask | null>(null);
  const isPdf = doc ? doc.mimeType === 'application/pdf' : false;

  // Load PDF or plain text whenever document changes
  useEffect(() => {
    if (!doc) {
      setPdfDoc(null);
      setTextChunks([]);
      setError(null);
      return;
    }

    let cancelled = false;
    let loadedTask: { destroy: () => Promise<void> } | null = null;
    let localUrl: string | null = null;

    const load = async () => {
      setLoading(true);
      setError(null);
      setMatchingPages([]);
      setSearchQuery('');

      try {
        if (isPdf) {
          const blob = await api.fetchDocumentBlob(doc.id);
          if (cancelled) return;
          localUrl = URL.createObjectURL(blob);
          setBlobUrl((prev) => {
            if (prev) URL.revokeObjectURL(prev);
            return localUrl;
          });

          const buffer = await blob.arrayBuffer();
          const pdfjsLib = await import('pdfjs-dist');
          pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';
          const loadingTask = pdfjsLib.getDocument({
            data: new Uint8Array(buffer),
          });
          loadedTask = loadingTask;
          const loadedDoc = await loadingTask.promise;
          if (cancelled) {
            await loadingTask.destroy();
            return;
          }
          setPdfDoc(loadedDoc);
          setNumPages(loadedDoc.numPages);
          setPageNumber(Math.min(Math.max(1, targetPage), loadedDoc.numPages));
        } else {
          setPdfDoc(null);
          const data = await api.getDocumentText(doc.id);
          if (cancelled) return;
          setTextChunks(data.chunks);
          const pages = Math.max(1, doc.pageCount);
          setNumPages(pages);
          setPageNumber(Math.min(Math.max(1, targetPage), pages));
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to preview document.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void load();

    return () => {
      cancelled = true;
      if (loadedTask) void loadedTask.destroy();
    };
  }, [doc?.id, doc?.version, isPdf]);

  // Jump to cited page when targetPage updates
  useEffect(() => {
    if (targetPage >= 1 && targetPage <= numPages) {
      setPageNumber(targetPage);
    }
  }, [targetPage, numPages, activeCitation?.chunkId]);

  // Render active PDF page onto canvas
  useEffect(() => {
    if (!pdfDoc || !canvasRef.current || !isPdf) return;
    let cancelled = false;

    const render = async () => {
      try {
        if (renderTaskRef.current) {
          renderTaskRef.current.cancel();
        }
        const page = await pdfDoc.getPage(pageNumber);
        if (cancelled || !canvasRef.current) return;

        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const viewport = page.getViewport({ scale, rotation });
        const canvas = canvasRef.current;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        const task = page.render({ canvasContext: ctx, viewport, canvas });
        renderTaskRef.current = task;
        await task.promise;
      } catch (err: unknown) {
        const name = (err as { name?: string })?.name;
        if (name !== 'RenderingCancelledException') {
          console.error('PDF render error:', err);
        }
      }
    };

    void render();
    return () => {
      cancelled = true;
      if (renderTaskRef.current) {
        renderTaskRef.current.cancel();
      }
    };
  }, [pdfDoc, pageNumber, scale, rotation, isPdf]);

  // Search inside PDF pages
  const runSearch = async () => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) {
      setMatchingPages([]);
      return;
    }
    if (isPdf && pdfDoc) {
      const hits: number[] = [];
      for (let i = 1; i <= pdfDoc.numPages; i++) {
        const page = await pdfDoc.getPage(i);
        const content = await page.getTextContent();
        const text = (content.items as Array<{ str?: string }>).map((it) => it.str || '').join(' ');
        if (text.toLowerCase().includes(q)) hits.push(i);
      }
      setMatchingPages(hits);
      if (hits.length > 0) setPageNumber(hits[0]);
    } else {
      const hits = Array.from(
        new Set(
          textChunks
            .filter((c) => c.content.toLowerCase().includes(q))
            .map((c) => c.pageNumber)
        )
      ).sort((a, b) => a - b);
      setMatchingPages(hits);
      if (hits.length > 0) setPageNumber(hits[0]);
    }
  };

  const handleDownload = async () => {
    if (!doc) return;
    try {
      const url = blobUrl || URL.createObjectURL(await api.fetchDocumentBlob(doc.id));
      const link = window.document.createElement('a');
      link.href = url;
      link.download = doc.originalName;
      link.click();
    } catch {
      setError('Failed to download document.');
    }
  };

  if (!doc) {
    return (
      <div className="h-full flex flex-col items-center justify-center p-8 text-center bg-slate-50 dark:bg-[#0B1120] border-l border-slate-200 dark:border-slate-800">
        <FileText className="w-8 h-8 text-slate-300 dark:text-slate-600 mb-3" />
        <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
          No document open
        </p>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-xs">
          Click any inline citation like [S1] or pick a document to inspect the exact source page side by side.
        </p>
      </div>
    );
  }

  const pageChunks = textChunks.filter((c) => c.pageNumber === pageNumber);

  return (
    <div className="h-full flex flex-col bg-slate-100/70 dark:bg-[#0B1120] border-l border-slate-200 dark:border-slate-800">
      {/* Toolbar */}
      <div className="flex items-center justify-between gap-2 px-3 py-2 bg-white dark:bg-[#0F172A] border-b border-slate-200 dark:border-slate-800 shrink-0">
        <div className="min-w-0 flex-1">
          <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
            {doc.originalName}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            Page {pageNumber} / {numPages} · v{doc.version}
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setShowSearch((s) => !s)}
            className={`p-1.5 rounded-md transition-colors cursor-pointer ${
              showSearch
                ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
            title="Search in document"
            aria-label="Search in document"
          >
            <Search className="w-3.5 h-3.5" />
          </button>
          {isPdf && (
            <>
              <button
                type="button"
                onClick={() => setScale((s) => Math.max(0.6, Number((s - 0.15).toFixed(2))))}
                className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                title="Zoom out"
                aria-label="Zoom out"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <span className="text-[11px] font-mono text-slate-600 dark:text-slate-300 w-9 text-center tabular-nums">
                {Math.round(scale * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setScale((s) => Math.min(2.0, Number((s + 0.15).toFixed(2))))}
                className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                title="Zoom in"
                aria-label="Zoom in"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setRotation((r) => (r + 90) % 360)}
                className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                title="Rotate page"
                aria-label="Rotate page"
              >
                <RotateCw className="w-3.5 h-3.5" />
              </button>
            </>
          )}
          <button
            type="button"
            onClick={handleDownload}
            className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            title="Download file"
            aria-label="Download file"
          >
            <Download className="w-3.5 h-3.5" />
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              title="Close viewer"
              aria-label="Close viewer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Inline Search Bar */}
      {showSearch && (
        <div className="px-3 py-2 bg-white dark:bg-[#0F172A] border-b border-slate-200 dark:border-slate-800 flex items-center gap-2 shrink-0">
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void runSearch()}
            placeholder="Search term in document..."
            className="flex-1 px-2.5 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600/30"
          />
          <button
            type="button"
            onClick={() => void runSearch()}
            className="px-2.5 py-1.5 text-xs font-medium rounded-md bg-blue-700 text-white hover:bg-blue-800 cursor-pointer whitespace-nowrap"
          >
            Find
          </button>
          {matchingPages.length > 0 && (
            <div className="flex items-center gap-1 text-[11px] font-mono text-slate-500 dark:text-slate-400">
              <span>Matches:</span>
              {matchingPages.slice(0, 5).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPageNumber(p)}
                  className={`px-1.5 py-0.5 rounded cursor-pointer ${
                    p === pageNumber
                      ? 'bg-blue-700 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200'
                  }`}
                >
                  p{p}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Active Cited Excerpt Strip */}
      {activeCitation && activeCitation.documentId === doc.id && (
        <div className="px-4 py-3 bg-blue-50/80 dark:bg-blue-950/35 border-b border-blue-200/80 dark:border-blue-900/70 shrink-0">
          <div className="flex items-center justify-between gap-2 mb-1">
            <div className="text-[11px] font-mono text-blue-800 dark:text-blue-300 tabular-nums">
              [{activeCitation.sourceId}] · Page {activeCitation.pageNumber} · Match{' '}
              {Math.round(activeCitation.combinedScore * 100)}% (vec{' '}
              {Math.round(activeCitation.vectorScore * 100)}% / kw{' '}
              {Math.round(activeCitation.lexicalScore * 100)}%)
            </div>
            {onClearCitation && (
              <button
                type="button"
                onClick={onClearCitation}
                className="text-blue-700 dark:text-blue-300 hover:text-blue-900 cursor-pointer"
                aria-label="Dismiss excerpt"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed line-clamp-4">
            {activeCitation.excerpt}
          </p>
        </div>
      )}

      {/* Viewer Canvas Area */}
      <div className="flex-1 overflow-auto p-4 flex justify-center items-start">
        {loading ? (
          <div className="flex flex-col items-center justify-center py-20 text-slate-500">
            <Loader2 className="w-5 h-5 animate-spin mb-2" />
            <span className="text-xs">Loading document…</span>
          </div>
        ) : error ? (
          <div className="max-w-sm mt-12 p-4 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        ) : isPdf ? (
          <div className="bg-white shadow-sm border border-slate-200 dark:border-slate-700 rounded overflow-hidden">
            <canvas ref={canvasRef} className="block" />
          </div>
        ) : (
          <div className="w-full max-w-2xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 rounded-lg p-6 text-sm leading-relaxed text-slate-800 dark:text-slate-200 whitespace-pre-wrap font-mono">
            {pageChunks.length > 0
              ? pageChunks.map((c) => c.content).join('\n\n')
              : 'No text on this page.'}
          </div>
        )}
      </div>

      {/* Bottom Page Switcher */}
      <div className="px-3 py-2 bg-white dark:bg-[#0F172A] border-t border-slate-200 dark:border-slate-800 flex items-center justify-center gap-3 shrink-0">
        <button
          type="button"
          onClick={() => setPageNumber((p) => Math.max(1, p - 1))}
          disabled={pageNumber <= 1}
          className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
          aria-label="Previous page"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
        <div className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 font-mono tabular-nums">
          <span>Page</span>
          <input
            type="number"
            min={1}
            max={numPages}
            value={pageNumber}
            onChange={(e) => {
              const val = Number(e.target.value);
              if (val >= 1 && val <= numPages) setPageNumber(val);
            }}
            className="w-12 px-1.5 py-1 text-center text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
          />
          <span>of {numPages}</span>
        </div>
        <button
          type="button"
          onClick={() => setPageNumber((p) => Math.min(numPages, p + 1))}
          disabled={pageNumber >= numPages}
          className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
          aria-label="Next page"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
