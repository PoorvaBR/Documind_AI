import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  Bookmark,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  FileText,
  Filter,
  Loader2,
  Menu,
  PanelRight,
  RefreshCw,
  Square,
  Upload,
} from 'lucide-react';
import { api } from '../lib/api';
import type {
  ChatMessage,
  ChatSession,
  CitationItem,
  DocumentItem,
  ResponseStyle,
} from '../types';
import { MarkdownWithCitations } from './MarkdownWithCitations';
import { PdfViewerPanel } from './PdfViewerPanel';

interface ChatWorkspaceProps {
  documents: DocumentItem[];
  activeSession: ChatSession | null;
  messages: ChatMessage[];
  onMessagesChange: React.Dispatch<React.SetStateAction<ChatMessage[]>>;
  onSessionSynced: (session: ChatSession) => void;
  onOpenDocuments: () => void;
  onLoadSamples: () => Promise<void>;
  samplesLoading: boolean;
  onQuickUpload: (file: File) => Promise<void>;
  onSaveInsight: (msg: ChatMessage, title: string) => Promise<void>;
  onOpenMobileMenu: () => void;
  viewerDocId: string | null;
  viewerPage: number;
  activeCitation: CitationItem | null;
  onOpenCitation: (citation: CitationItem) => void;
  onSetViewerDoc: (docId: string | null, page?: number) => void;
  onClearCitation: () => void;
  pendingQuestion?: string | null;
  onConsumePendingQuestion?: () => void;
}

const STYLE_LABELS: Array<{ id: ResponseStyle; label: string }> = [
  { id: 'default', label: 'Balanced' },
  { id: 'detailed', label: 'Detailed' },
  { id: 'simplified', label: 'Simplified' },
  { id: 'professional', label: 'Professional' },
];

export function ChatWorkspace({
  documents,
  activeSession,
  messages,
  onMessagesChange,
  onSessionSynced,
  onOpenDocuments,
  onLoadSamples,
  samplesLoading,
  onQuickUpload,
  onSaveInsight,
  onOpenMobileMenu,
  viewerDocId,
  viewerPage,
  activeCitation,
  onOpenCitation,
  onSetViewerDoc,
  onClearCitation,
  pendingQuestion,
  onConsumePendingQuestion,
}: ChatWorkspaceProps) {
  const [question, setQuestion] = useState('');
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>([]);
  const [style, setStyle] = useState<ResponseStyle>('default');
  const [streaming, setStreaming] = useState(false);
  const [streamingMsgId, setStreamingMsgId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showScopeMenu, setShowScopeMenu] = useState(false);
  const [expandedSourcesMsgId, setExpandedSourcesMsgId] = useState<string | null>(null);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [savedMsgIds, setSavedMsgIds] = useState<Set<string>>(new Set());
  const [showViewer, setShowViewer] = useState(true);
  const [emptyImgFailed, setEmptyImgFailed] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const scopeMenuRef = useRef<HTMLDivElement | null>(null);

  const readyDocs = documents.filter((d) => d.status === 'ready' || d.status === 'ocr_ready');
  const viewerDoc = documents.find((d) => d.id === viewerDocId) || null;

  // Sync scope selection when active session changes
  useEffect(() => {
    if (activeSession) {
      setSelectedDocIds(
        activeSession.documentIds.filter((id) => readyDocs.some((d) => d.id === id))
      );
    } else {
      setSelectedDocIds([]);
    }
  }, [activeSession?.id]);

  // Populate composer when navigating from a document briefing suggested question
  useEffect(() => {
    if (pendingQuestion) {
      setQuestion(pendingQuestion);
      onConsumePendingQuestion?.();
    }
  }, [pendingQuestion, onConsumePendingQuestion]);

  // Close scope dropdown on outside click
  useEffect(() => {
    if (!showScopeMenu) return;
    const handler = (e: MouseEvent) => {
      if (scopeMenuRef.current && !scopeMenuRef.current.contains(e.target as Node)) {
        setShowScopeMenu(false);
      }
    };
    window.addEventListener('mousedown', handler);
    return () => window.removeEventListener('mousedown', handler);
  }, [showScopeMenu]);

  // Keep viewer visible when a citation is clicked
  useEffect(() => {
    if (activeCitation) setShowViewer(true);
  }, [activeCitation]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: streaming ? 'auto' : 'smooth' });
  }, [messages.length, streamingMsgId]);

  const stopStreaming = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setStreaming(false);
    setStreamingMsgId(null);
  };

  const sendQuery = async (
    queryText: string,
    options?: { styleOverride?: ResponseStyle; regenerateMessageId?: string }
  ) => {
    const trimmed = queryText.trim();
    if (!trimmed || streaming) return;
    if (readyDocs.length === 0) {
      setError('Upload a PDF or load the sample documents first.');
      return;
    }

    setError(null);
    const chosenStyle = options?.styleOverride || style;
    const isRegen = Boolean(options?.regenerateMessageId);
    const tempAssistantId = options?.regenerateMessageId || `temp-a-${Date.now()}`;
    const tempUserId = `temp-u-${Date.now()}`;

    if (!isRegen) {
      setQuestion('');
      const optimisticUser: ChatMessage = {
        id: tempUserId,
        sessionId: activeSession?.id || 'pending',
        userId: '',
        role: 'user',
        content: trimmed,
        citations: [],
        followUpQuestions: [],
        createdAt: new Date().toISOString(),
      };
      const optimisticAssistant: ChatMessage = {
        id: tempAssistantId,
        sessionId: activeSession?.id || 'pending',
        userId: '',
        role: 'assistant',
        content: '',
        citations: [],
        followUpQuestions: [],
        style: chosenStyle,
        questionPrompt: trimmed,
        createdAt: new Date().toISOString(),
      };
      onMessagesChange((prev) => [...prev, optimisticUser, optimisticAssistant]);
    } else {
      onMessagesChange((prev) =>
        prev.map((m) =>
          m.id === options?.regenerateMessageId
            ? { ...m, content: '', citations: [], followUpQuestions: [], style: chosenStyle }
            : m
        )
      );
    }

    setStreaming(true);
    setStreamingMsgId(tempAssistantId);
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      await api.streamChat(
        {
          question: trimmed,
          sessionId: activeSession?.id || null,
          documentIds: selectedDocIds.length > 0 ? selectedDocIds : undefined,
          style: chosenStyle,
          regenerateMessageId: options?.regenerateMessageId,
        },
        {
          signal: controller.signal,
          onMeta: (meta) => {
            onMessagesChange((prev) =>
              prev.map((m) => {
                if (m.id === tempUserId && meta.userMessage) {
                  return meta.userMessage;
                }
                if (m.id === tempAssistantId) {
                  return { ...m, sessionId: meta.sessionId, citations: meta.citations, style: meta.style };
                }
                return m;
              })
            );
            // Automatically open the top cited document in the viewer if none is open
            if (!viewerDocId && meta.citations.length > 0) {
              onSetViewerDoc(meta.citations[0].documentId, meta.citations[0].pageNumber);
            }
          },
          onDelta: (chunk) => {
            onMessagesChange((prev) =>
              prev.map((m) =>
                m.id === tempAssistantId ? { ...m, content: m.content + chunk } : m
              )
            );
          },
          onDone: (data) => {
            onMessagesChange((prev) =>
              prev.map((m) => (m.id === tempAssistantId ? data.message : m))
            );
            onSessionSynced(data.session);
          },
        }
      );
    } catch (err: unknown) {
      if ((err as { name?: string })?.name !== 'AbortError') {
        setError(err instanceof Error ? err.message : 'Unable to generate response.');
        if (!isRegen) {
          onMessagesChange((prev) =>
            prev.filter((m) => m.id !== tempAssistantId || m.content.trim().length > 0)
          );
        }
      }
    } finally {
      setStreaming(false);
      setStreamingMsgId(null);
      abortRef.current = null;
    }
  };

  const handleCopy = async (msg: ChatMessage) => {
    await navigator.clipboard.writeText(msg.content);
    setCopiedMsgId(msg.id);
    setTimeout(() => setCopiedMsgId(null), 1600);
  };

  const handleBookmark = async (msg: ChatMessage) => {
    const title = msg.questionPrompt
      ? msg.questionPrompt.slice(0, 90)
      : 'Saved research finding';
    await onSaveInsight(msg, title);
    setSavedMsgIds((prev) => new Set(prev).add(msg.id));
  };

  const handleExportMarkdown = () => {
    if (messages.length === 0) return;
    const header = `# ${activeSession?.title || 'DocuMind AI Thread'}\n\nExported ${new Date().toLocaleString()}\n\n---\n\n`;
    const body = messages
      .map((m) => {
        const role = m.role === 'user' ? '### Question' : '### Answer';
        const sources =
          m.citations.length > 0
            ? `\n\n**Sources:**\n${m.citations
                .map((c) => `- [${c.sourceId}] ${c.documentName} (Page ${c.pageNumber})`)
                .join('\n')}`
            : '';
        return `${role}\n\n${m.content}${sources}`;
      })
      .join('\n\n---\n\n');

    const blob = new Blob([header + body], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = window.document.createElement('a');
    link.href = url;
    link.download = `${(activeSession?.title || 'documind-thread').replace(/[^a-z0-9-_]+/gi, '_')}.md`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const toggleDocScope = (docId: string) => {
    setSelectedDocIds((prev) =>
      prev.includes(docId) ? prev.filter((id) => id !== docId) : [...prev, docId]
    );
  };

  const scopeLabel =
    selectedDocIds.length === 0
      ? `All documents (${readyDocs.length})`
      : selectedDocIds.length === 1
        ? readyDocs.find((d) => d.id === selectedDocIds[0])?.originalName || '1 document'
        : `${selectedDocIds.length} selected docs`;

  const starterPrompts =
    readyDocs.length > 0
      ? [
          'Summarize the main conclusions and key numbers across my documents.',
          'What targets, timelines, or deadlines are mentioned?',
          'Highlight any risks, gaps, or discrepancies between documents.',
          'Create a structured comparison table of the major specifications.',
        ]
      : [];

  return (
    <div className="flex-1 h-full flex flex-col min-w-0 bg-slate-50 dark:bg-[#0B1120]">
      {/* Contextual Top Bar */}
      <header className="h-14 px-4 flex items-center justify-between gap-4 bg-white dark:bg-[#0F172A] border-b border-slate-200 dark:border-slate-800 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            className="lg:hidden p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            aria-label="Open navigation"
          >
            <Menu className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <h1 className="text-sm font-semibold text-slate-900 dark:text-white truncate">
              {activeSession?.title || 'Research Workspace'}
            </h1>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {readyDocs.length} indexed {readyDocs.length === 1 ? 'document' : 'documents'}
              {activeSession && messages.length > 0 ? ` · ${messages.length} messages` : ''}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {/* Document Scope Selector */}
          <div className="relative" ref={scopeMenuRef}>
            <button
              type="button"
              onClick={() => setShowScopeMenu((s) => !s)}
              className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer max-w-[200px] whitespace-nowrap"
            >
              <Filter className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span className="truncate">{scopeLabel}</span>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            </button>

            {showScopeMenu && (
              <div className="absolute right-0 mt-1.5 w-72 rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 shadow-lg p-2 z-30">
                <div className="flex items-center justify-between px-2 py-1.5 mb-1 border-b border-slate-100 dark:border-slate-800">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-200">
                    Search Scope
                  </span>
                  {selectedDocIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedDocIds([])}
                      className="text-[11px] text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      Use all
                    </button>
                  )}
                </div>
                {readyDocs.length === 0 ? (
                  <p className="px-2 py-3 text-xs text-slate-500">No indexed documents yet.</p>
                ) : (
                  <div className="max-h-56 overflow-y-auto space-y-0.5">
                    {readyDocs.map((doc) => {
                      const checked = selectedDocIds.includes(doc.id);
                      return (
                        <button
                          key={doc.id}
                          type="button"
                          onClick={() => toggleDocScope(doc.id)}
                          className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-left text-xs transition-colors cursor-pointer ${
                            checked
                              ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-800 dark:text-blue-200'
                              : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                          }`}
                        >
                          <span
                            className={`w-3.5 h-3.5 rounded border flex items-center justify-center shrink-0 ${
                              checked
                                ? 'bg-blue-700 border-blue-700 text-white'
                                : 'border-slate-300 dark:border-slate-600'
                            }`}
                          >
                            {checked && <Check className="w-2.5 h-2.5" />}
                          </span>
                          <span className="truncate flex-1">{doc.originalName}</span>
                          <span className="text-[11px] font-mono text-slate-400 tabular-nums shrink-0">
                            {doc.pageCount}p
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          {messages.length > 0 && (
            <button
              type="button"
              onClick={handleExportMarkdown}
              className="hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
              title="Export thread as Markdown"
            >
              <Download className="w-3.5 h-3.5" />
              Export
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowViewer((v) => !v)}
            className={`hidden md:flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
              showViewer
                ? 'border-blue-200 dark:border-blue-900 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
            title="Toggle document viewer"
          >
            <PanelRight className="w-3.5 h-3.5" />
            Viewer
          </button>
        </div>
      </header>

      {/* Main Split: Chat + Side-by-Side Viewer */}
      <div className="flex-1 flex min-h-0">
        {/* Chat Column */}
        <div className="flex-1 flex flex-col min-w-0">
          <div className="flex-1 overflow-y-auto px-4 sm:px-6 lg:px-8 py-6">
            {messages.length === 0 ? (
              <div className="max-w-2xl mx-auto py-4">
                {readyDocs.length === 0 ? (
                  <div className="rounded-xl overflow-hidden bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800">
                    <div className="relative h-48 overflow-hidden bg-slate-100 dark:bg-slate-800">
                      {!emptyImgFailed && (
                        <img
                          src="/src/assets/images/empty_docs_studio_1798206535611.jpg"
                          alt="Crisp paper documents on cool light gray desk"
                          referrerPolicy="no-referrer"
                          onError={() => setEmptyImgFailed(true)}
                          className="w-full h-full object-cover"
                        />
                      )}
                    </div>
                    <div className="p-6 sm:p-8">
                      <h2
                        className="text-2xl font-normal text-slate-900 dark:text-white tracking-tight"
                        style={{ fontFamily: 'var(--font-serif)' }}
                      >
                        Add your first document to begin
                      </h2>
                      <p className="text-sm text-slate-600 dark:text-slate-400 mt-2 leading-relaxed">
                        Upload any PDF, scanned report (OCR enabled automatically), or Markdown file
                        to start asking grounded questions with exact page citations.
                      </p>
                      <div className="mt-6 flex flex-wrap items-center gap-3">
                        <input
                          ref={fileInputRef}
                          type="file"
                          accept=".pdf,.txt,.md"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) void onQuickUpload(f);
                            e.target.value = '';
                          }}
                        />
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-xs font-medium flex items-center gap-2 cursor-pointer whitespace-nowrap"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          Upload PDF or Note
                        </button>
                        <button
                          type="button"
                          onClick={() => void onLoadSamples()}
                          disabled={samplesLoading}
                          className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium flex items-center gap-2 disabled:opacity-60 cursor-pointer whitespace-nowrap"
                        >
                          {samplesLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                          Load Sample Reports (2 PDFs)
                        </button>
                        <button
                          type="button"
                          onClick={onOpenDocuments}
                          className="text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white underline underline-offset-4 cursor-pointer whitespace-nowrap"
                        >
                          Open Library
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="py-8">
                    <h2
                      className="text-3xl font-normal text-slate-900 dark:text-white tracking-tight"
                      style={{ fontFamily: 'var(--font-serif)' }}
                    >
                      What would you like to verify?
                    </h2>
                    <p className="text-sm text-slate-500 dark:text-slate-400 mt-2">
                      Searching across{' '}
                      <span className="font-medium text-slate-700 dark:text-slate-200">
                        {scopeLabel}
                      </span>{' '}
                      using hybrid vector and keyword retrieval.
                    </p>

                    <div className="mt-8 divide-y divide-slate-200 dark:divide-slate-800 border-y border-slate-200 dark:border-slate-800">
                      {starterPrompts.map((prompt) => (
                        <button
                          key={prompt}
                          type="button"
                          onClick={() => void sendQuery(prompt)}
                          className="w-full py-3.5 px-2 flex items-center justify-between gap-4 text-left text-sm text-slate-700 dark:text-slate-200 hover:text-blue-700 dark:hover:text-blue-400 transition-colors cursor-pointer"
                        >
                          <span>{prompt}</span>
                          <ArrowUp className="w-4 h-4 rotate-45 text-slate-400 shrink-0" />
                        </button>
                      ))}
                    </div>

                    <div className="mt-6 flex flex-wrap gap-x-4 gap-y-2 text-xs text-slate-500 dark:text-slate-400">
                      {readyDocs.slice(0, 4).map((doc) => (
                        <button
                          key={doc.id}
                          type="button"
                          onClick={() => {
                            onSetViewerDoc(doc.id, 1);
                            setShowViewer(true);
                          }}
                          className="inline-flex items-center gap-1.5 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          <span className="truncate max-w-[200px]">{doc.originalName}</span>
                          <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                            {doc.pageCount}p
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="max-w-3xl mx-auto space-y-6">
                {messages.map((msg, idx) => {
                  const isThisStreaming = streaming && msg.id === streamingMsgId;
                  const sourcesOpen = expandedSourcesMsgId === msg.id;

                  if (msg.role === 'user') {
                    return (
                      <div key={msg.id} className="flex justify-end">
                        <div className="max-w-[85%] rounded-2xl rounded-br-sm px-4 py-3 bg-slate-900 dark:bg-blue-700 text-white text-sm leading-relaxed">
                          {msg.content}
                        </div>
                      </div>
                    );
                  }

                  const prevUser =
                    msg.questionPrompt ||
                    (idx > 0 && messages[idx - 1]?.role === 'user'
                      ? messages[idx - 1].content
                      : '');

                  return (
                    <article
                      key={msg.id}
                      className="rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 p-5 sm:p-6"
                    >
                      <div className="flex items-center justify-between gap-2 mb-3 text-xs text-slate-500 dark:text-slate-400">
                        <span className="font-medium text-slate-800 dark:text-slate-200">
                          DocuMind AI
                          {msg.style && msg.style !== 'default' && (
                            <span className="font-normal text-slate-500 dark:text-slate-400">
                              {' '}
                              · {msg.style.charAt(0).toUpperCase() + msg.style.slice(1)}
                            </span>
                          )}
                        </span>
                        {msg.citations.length > 0 && (
                          <span className="font-mono text-[11px] tabular-nums">
                            {msg.citations.length} cited {msg.citations.length === 1 ? 'source' : 'sources'}
                          </span>
                        )}
                      </div>

                      {msg.content ? (
                        <MarkdownWithCitations
                          content={msg.content}
                          citations={msg.citations}
                          onCitationClick={onOpenCitation}
                        />
                      ) : isThisStreaming ? (
                        <div className="flex items-center gap-2 text-xs text-slate-500 py-2">
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          Retrieving relevant passages and drafting response…
                        </div>
                      ) : null}

                      {/* Actions & Style Regeneration */}
                      {!isThisStreaming && msg.content && (
                        <div className="mt-5 pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => void handleCopy(msg)}
                              className="px-2 py-1 rounded-md text-xs text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1 cursor-pointer"
                            >
                              {copiedMsgId === msg.id ? (
                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                              {copiedMsgId === msg.id ? 'Copied' : 'Copy'}
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleBookmark(msg)}
                              className="px-2 py-1 rounded-md text-xs text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1 cursor-pointer"
                            >
                              <Bookmark
                                className={`w-3.5 h-3.5 ${
                                  savedMsgIds.has(msg.id)
                                    ? 'fill-blue-600 text-blue-600'
                                    : ''
                                }`}
                              />
                              {savedMsgIds.has(msg.id) ? 'Saved' : 'Save'}
                            </button>
                            {msg.citations.length > 0 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedSourcesMsgId(sourcesOpen ? null : msg.id)
                                }
                                className="px-2 py-1 rounded-md text-xs text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1 cursor-pointer"
                              >
                                Sources ({msg.citations.length})
                                {sourcesOpen ? (
                                  <ChevronUp className="w-3.5 h-3.5" />
                                ) : (
                                  <ChevronDown className="w-3.5 h-3.5" />
                                )}
                              </button>
                            )}
                          </div>

                          {prevUser && (
                            <div className="flex items-center gap-1">
                              <span className="text-[11px] text-slate-400 mr-1 hidden sm:inline">
                                Rewrite:
                              </span>
                              {(['detailed', 'simplified', 'professional'] as ResponseStyle[]).map(
                                (s) => (
                                  <button
                                    key={s}
                                    type="button"
                                    disabled={streaming}
                                    onClick={() =>
                                      void sendQuery(prevUser, {
                                        styleOverride: s,
                                        regenerateMessageId: msg.id,
                                      })
                                    }
                                    className="px-2 py-1 rounded-md text-[11px] font-medium text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white flex items-center gap-1 cursor-pointer capitalize"
                                  >
                                    <RefreshCw className="w-2.5 h-2.5" />
                                    {s}
                                  </button>
                                )
                              )}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Expandable Source Evidence Inspector */}
                      {sourcesOpen && msg.citations.length > 0 && (
                        <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
                          {msg.citations.map((cite) => (
                            <button
                              key={cite.chunkId}
                              type="button"
                              onClick={() => onOpenCitation(cite)}
                              className="w-full py-2.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 rounded px-2 -mx-2 transition-colors cursor-pointer"
                            >
                              <div className="flex items-center justify-between gap-2 text-xs">
                                <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                                  <span className="font-mono text-blue-700 dark:text-blue-400 mr-1.5">
                                    [{cite.sourceId}]
                                  </span>
                                  {cite.documentName} · Page {cite.pageNumber}
                                </span>
                                <span className="font-mono text-[11px] text-slate-500 tabular-nums shrink-0">
                                  {Math.round(cite.combinedScore * 100)}% match
                                </span>
                              </div>
                              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 line-clamp-2 leading-relaxed">
                                {cite.excerpt}
                              </p>
                            </button>
                          ))}
                        </div>
                      )}

                      {/* Follow-up Questions */}
                      {!isThisStreaming && msg.followUpQuestions.length > 0 && (
                        <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800">
                          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-2">
                            Follow-up questions
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {msg.followUpQuestions.map((fq) => (
                              <button
                                key={fq}
                                type="button"
                                disabled={streaming}
                                onClick={() => void sendQuery(fq)}
                                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs text-slate-700 dark:text-slate-200 hover:border-blue-400 hover:text-blue-700 dark:hover:text-blue-300 transition-colors cursor-pointer text-left"
                              >
                                {fq}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </article>
                  );
                })}
                <div ref={endRef} />
              </div>
            )}
          </div>

          {/* Error Banner */}
          {error && (
            <div className="mx-4 sm:mx-6 lg:mx-8 mb-2 px-3.5 py-2.5 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-3">
              <span>{error}</span>
              <button
                type="button"
                onClick={() => setError(null)}
                className="text-red-600 dark:text-red-300 hover:underline cursor-pointer whitespace-nowrap"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Composer */}
          <div className="px-4 sm:px-6 lg:px-8 pb-4 pt-2 bg-slate-50 dark:bg-[#0B1120] shrink-0">
            <div className="max-w-3xl mx-auto rounded-xl bg-white dark:bg-[#0F172A] border border-slate-300 dark:border-slate-700 focus-within:border-blue-600 focus-within:ring-2 focus-within:ring-blue-600/20 transition-shadow">
              <textarea
                rows={2}
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void sendQuery(question);
                  }
                }}
                placeholder={
                  readyDocs.length > 0
                    ? 'Ask a question grounded in your documents…'
                    : 'Upload a document to start asking questions…'
                }
                disabled={readyDocs.length === 0}
                className="w-full px-4 pt-3 pb-1 text-sm bg-transparent text-slate-900 dark:text-slate-100 placeholder:text-slate-400 resize-none focus:outline-none disabled:opacity-60"
              />
              <div className="px-3 pb-2.5 pt-1 flex items-center justify-between gap-2">
                <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800/80 overflow-x-auto">
                  {STYLE_LABELS.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setStyle(item.id)}
                      className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                        style === item.id
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>

                {streaming ? (
                  <button
                    type="button"
                    onClick={stopStreaming}
                    className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-700 text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <Square className="w-3 h-3 fill-current" />
                    Stop
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void sendQuery(question)}
                    disabled={!question.trim() || readyDocs.length === 0}
                    className="px-3 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-xs font-medium flex items-center gap-1.5 disabled:opacity-40 cursor-pointer whitespace-nowrap"
                  >
                    Send
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Right PDF Viewer Panel */}
        {showViewer && (
          <div className="hidden md:block w-[44%] min-w-[360px] max-w-[680px] h-full shrink-0">
            <PdfViewerPanel
              document={viewerDoc}
              targetPage={viewerPage}
              activeCitation={activeCitation}
              onClose={() => setShowViewer(false)}
              onClearCitation={onClearCitation}
            />
          </div>
        )}
      </div>
    </div>
  );
}
