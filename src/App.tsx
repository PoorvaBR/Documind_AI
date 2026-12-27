import React, { useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { AnalyticsView } from './components/AnalyticsView';
import { AuthScreen } from './components/AuthScreen';
import { ChatWorkspace } from './components/ChatWorkspace';
import { CompareView } from './components/CompareView';
import { DocumentsView } from './components/DocumentsView';
import { InsightsView } from './components/InsightsView';
import { Sidebar } from './components/Sidebar';
import { api } from './lib/api';
import type {
  AnalyticsSummary,
  AppView,
  ChatMessage,
  ChatSession,
  CitationItem,
  ComparisonItem,
  DocumentItem,
  SavedInsight,
  User,
} from './types';

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [booting, setBooting] = useState(true);
  const [isDark, setIsDark] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return localStorage.getItem('documind_theme') === 'dark';
  });

  const [activeView, setActiveView] = useState<AppView>('workspace');
  const [mobileOpen, setMobileOpen] = useState(false);

  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [comparisons, setComparisons] = useState<ComparisonItem[]>([]);
  const [savedInsights, setSavedInsights] = useState<SavedInsight[]>([]);
  const [analytics, setAnalytics] = useState<AnalyticsSummary | null>(null);

  const [samplesLoading, setSamplesLoading] = useState(false);
  const [viewerDocId, setViewerDocId] = useState<string | null>(null);
  const [viewerPage, setViewerPage] = useState(1);
  const [activeCitation, setActiveCitation] = useState<CitationItem | null>(null);
  const [pendingQuestion, setPendingQuestion] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    localStorage.setItem('documind_theme', isDark ? 'dark' : 'light');
  }, [isDark]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((curr) => (curr === msg ? null : curr)), 2800);
  }, []);

  const refreshAllData = useCallback(async () => {
    const [docsRes, sessRes, compRes, insRes, anaRes] = await Promise.all([
      api.listDocuments(),
      api.listSessions(),
      api.listComparisons(),
      api.listSavedInsights(),
      api.getAnalytics(),
    ]);
    setDocuments(docsRes.documents);
    setSessions(sessRes.sessions);
    setComparisons(compRes.comparisons);
    setSavedInsights(insRes.insights);
    setAnalytics(anaRes.analytics);
    if (!viewerDocId && docsRes.documents.length > 0) {
      setViewerDocId(docsRes.documents[0].id);
    }
  }, [viewerDocId]);

  const refreshDocuments = useCallback(async () => {
    const [docsRes, anaRes] = await Promise.all([api.listDocuments(), api.getAnalytics()]);
    setDocuments(docsRes.documents);
    setAnalytics(anaRes.analytics);
  }, []);

  const refreshComparisons = useCallback(async () => {
    const [compRes, anaRes] = await Promise.all([api.listComparisons(), api.getAnalytics()]);
    setComparisons(compRes.comparisons);
    setAnalytics(anaRes.analytics);
  }, []);

  const refreshInsights = useCallback(async () => {
    const [insRes, anaRes] = await Promise.all([api.listSavedInsights(), api.getAnalytics()]);
    setSavedInsights(insRes.insights);
    setAnalytics(anaRes.analytics);
  }, []);

  // Restore cookie session on initial load
  useEffect(() => {
    let mounted = true;
    api
      .getProfile()
      .then(async (res) => {
        if (!mounted) return;
        setUser(res.user);
      })
      .catch(() => {
        if (mounted) setUser(null);
      })
      .finally(() => {
        if (mounted) setBooting(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (!user) return;
    void refreshAllData();
  }, [user]);

  const handleSelectSession = async (session: ChatSession) => {
    setActiveView('workspace');
    setActiveSessionId(session.id);
    try {
      const res = await api.getSessionMessages(session.id);
      setMessages(res.messages);
    } catch {
      setMessages([]);
    }
  };

  const handleNewChat = () => {
    setActiveView('workspace');
    setActiveSessionId(null);
    setMessages([]);
    setActiveCitation(null);
  };

  const handleDeleteSession = async (sessionId: string) => {
    await api.deleteSession(sessionId);
    setSessions((prev) => prev.filter((s) => s.id !== sessionId));
    if (activeSessionId === sessionId) {
      setActiveSessionId(null);
      setMessages([]);
    }
    const anaRes = await api.getAnalytics();
    setAnalytics(anaRes.analytics);
  };

  const handleSessionSynced = (session: ChatSession) => {
    setActiveSessionId(session.id);
    setSessions((prev) => {
      const others = prev.filter((s) => s.id !== session.id);
      return [session, ...others];
    });
    void api.getAnalytics().then((res) => setAnalytics(res.analytics));
  };

  const handleLoadSamples = async () => {
    setSamplesLoading(true);
    try {
      const res = await api.loadSampleDocuments();
      await refreshDocuments();
      if (res.documents.length > 0) {
        setViewerDocId(res.documents[0].id);
        setViewerPage(1);
      }
      showToast('Loaded and indexed 2 sample Meridian Cloud PDFs.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to load sample documents.');
    } finally {
      setSamplesLoading(false);
    }
  };

  const handleQuickUpload = async (file: File) => {
    try {
      const res = await api.uploadDocument(file, 'General');
      await refreshDocuments();
      setViewerDocId(res.document.id);
      setViewerPage(1);
      showToast(`Indexed ${res.document.originalName}.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Upload failed.');
    }
  };

  const handleSaveInsight = async (msg: ChatMessage, title: string) => {
    await api.saveInsight({
      title,
      content: msg.content,
      citations: msg.citations,
      sessionId: msg.sessionId,
      messageId: msg.id,
    });
    await refreshInsights();
    showToast('Saved to Insights notebook.');
  };

  const handleOpenCitation = (citation: CitationItem) => {
    setActiveView('workspace');
    setViewerDocId(citation.documentId);
    setViewerPage(citation.pageNumber);
    setActiveCitation(citation);
  };

  const handleOpenDocInWorkspace = (docId: string) => {
    setActiveView('workspace');
    setViewerDocId(docId);
    setViewerPage(1);
    setActiveCitation(null);
  };

  const handleAskQuestionFromDoc = async (docId: string, q: string) => {
    const sess = await api.createSession(q.slice(0, 56), [docId]);
    setSessions((prev) => [sess.session, ...prev]);
    setActiveSessionId(sess.session.id);
    setMessages([]);
    setViewerDocId(docId);
    setViewerPage(1);
    setPendingQuestion(q);
    setActiveView('workspace');
  };

  const handleLogout = async () => {
    await api.logout();
    setUser(null);
    setDocuments([]);
    setSessions([]);
    setMessages([]);
    setActiveSessionId(null);
    setComparisons([]);
    setSavedInsights([]);
    setAnalytics(null);
    setViewerDocId(null);
    setActiveCitation(null);
  };

  const activeSession = sessions.find((s) => s.id === activeSessionId) || null;

  if (booting) {
    return (
      <div className="h-screen w-full flex items-center justify-center bg-slate-50 dark:bg-[#0B1120] text-slate-500">
        <Loader2 className="w-5 h-5 animate-spin mr-2" />
        <span className="text-sm">Loading DocuMind AI…</span>
      </div>
    );
  }

  if (!user) {
    return (
      <AuthScreen
        onAuthenticated={(authenticatedUser) => setUser(authenticatedUser)}
        isDark={isDark}
        onToggleTheme={() => setIsDark((d) => !d)}
      />
    );
  }

  return (
    <div className="h-screen w-full flex overflow-hidden bg-slate-50 dark:bg-[#0B1120] text-slate-900 dark:text-slate-100">
      <Sidebar
        activeView={activeView}
        onSelectView={setActiveView}
        sessions={sessions}
        activeSessionId={activeSessionId}
        onSelectSession={handleSelectSession}
        onNewChat={handleNewChat}
        onDeleteSession={handleDeleteSession}
        user={user}
        onLogout={handleLogout}
        isDark={isDark}
        onToggleTheme={() => setIsDark((d) => !d)}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
        documentCount={documents.length}
        insightsCount={savedInsights.length}
      />

      <main className="flex-1 h-full flex min-w-0">
        {activeView === 'workspace' && (
          <ChatWorkspace
            documents={documents}
            activeSession={activeSession}
            messages={messages}
            onMessagesChange={setMessages}
            onSessionSynced={handleSessionSynced}
            onOpenDocuments={() => setActiveView('documents')}
            onLoadSamples={handleLoadSamples}
            samplesLoading={samplesLoading}
            onQuickUpload={handleQuickUpload}
            onSaveInsight={handleSaveInsight}
            onOpenMobileMenu={() => setMobileOpen(true)}
            viewerDocId={viewerDocId}
            viewerPage={viewerPage}
            activeCitation={activeCitation}
            onOpenCitation={handleOpenCitation}
            onSetViewerDoc={(id, page = 1) => {
              setViewerDocId(id);
              setViewerPage(page);
            }}
            onClearCitation={() => setActiveCitation(null)}
            pendingQuestion={pendingQuestion}
            onConsumePendingQuestion={() => setPendingQuestion(null)}
          />
        )}

        {activeView === 'documents' && (
          <DocumentsView
            documents={documents}
            onRefresh={refreshDocuments}
            onOpenInWorkspace={handleOpenDocInWorkspace}
            onAskQuestion={handleAskQuestionFromDoc}
            onLoadSamples={handleLoadSamples}
            samplesLoading={samplesLoading}
            onOpenMobileMenu={() => setMobileOpen(true)}
          />
        )}

        {activeView === 'compare' && (
          <CompareView
            documents={documents}
            comparisons={comparisons}
            onRefreshComparisons={refreshComparisons}
            onOpenMobileMenu={() => setMobileOpen(true)}
          />
        )}

        {activeView === 'insights' && (
          <InsightsView
            insights={savedInsights}
            onDelete={async (id) => {
              await api.deleteSavedInsight(id);
              await refreshInsights();
            }}
            onOpenCitation={handleOpenCitation}
            onOpenMobileMenu={() => setMobileOpen(true)}
          />
        )}

        {activeView === 'analytics' && (
          <AnalyticsView
            analytics={analytics}
            onOpenMobileMenu={() => setMobileOpen(true)}
            isDark={isDark}
          />
        )}
      </main>

      {toast && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium shadow-lg"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
