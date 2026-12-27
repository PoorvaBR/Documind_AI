import type {
  AnalyticsSummary,
  ChatMessage,
  ChatSession,
  CitationItem,
  ComparisonItem,
  DocumentInsight,
  DocumentItem,
  ResponseStyle,
  SavedInsight,
  User,
} from '../types';

// Keep Bearer token strictly in memory (never in localStorage/sessionStorage).
let memoryToken: string | null = null;

export function setAuthToken(token: string | null): void {
  memoryToken = token;
}

export function getAuthHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'DocuMind',
    ...extra,
  };
  if (memoryToken) {
    headers.Authorization = `Bearer ${memoryToken}`;
  }
  return headers;
}

async function requestJson<T>(url: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(url, {
    ...init,
    credentials: 'include',
    headers: getAuthHeaders(
      init.body instanceof FormData
        ? (init.headers as Record<string, string>) || {}
        : {
            'Content-Type': 'application/json',
            ...((init.headers as Record<string, string>) || {}),
          }
    ),
  });

  const data = (await res.json().catch(() => ({}))) as T & { success?: boolean; error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status}).`);
  }
  return data;
}

export const api = {
  // Auth
  async getProfile() {
    return requestJson<{ success: boolean; user: User }>('/api/auth/profile');
  },
  async signup(payload: { name: string; email: string; password: string }) {
    const data = await requestJson<{ success: boolean; token: string; user: User }>(
      '/api/auth/signup',
      { method: 'POST', body: JSON.stringify(payload) }
    );
    setAuthToken(data.token);
    return data;
  },
  async login(payload: { email: string; password: string }) {
    const data = await requestJson<{ success: boolean; token: string; user: User }>(
      '/api/auth/login',
      { method: 'POST', body: JSON.stringify(payload) }
    );
    setAuthToken(data.token);
    return data;
  },
  async logout() {
    await requestJson('/api/auth/logout', { method: 'POST' }).catch(() => undefined);
    setAuthToken(null);
  },
  async updateProfile(name: string) {
    return requestJson<{ success: boolean; user: User }>('/api/auth/profile', {
      method: 'PATCH',
      body: JSON.stringify({ name }),
    });
  },

  // Documents
  async listDocuments() {
    return requestJson<{ success: boolean; documents: DocumentItem[] }>('/api/documents');
  },
  async uploadDocument(file: File, collection?: string) {
    const formData = new FormData();
    formData.append('file', file);
    if (collection) formData.append('collection', collection);
    return requestJson<{ success: boolean; document: DocumentItem }>('/api/documents/upload', {
      method: 'POST',
      body: formData,
    });
  },
  async loadSampleDocuments() {
    return requestJson<{ success: boolean; documents: DocumentItem[] }>(
      '/api/documents/load-samples',
      { method: 'POST' }
    );
  },
  async replaceDocument(id: string, file: File) {
    const formData = new FormData();
    formData.append('file', file);
    return requestJson<{ success: boolean; document: DocumentItem }>(
      `/api/documents/${id}/replace`,
      { method: 'PUT', body: formData }
    );
  },
  async updateDocumentMeta(id: string, payload: { collection?: string; tags?: string[] }) {
    return requestJson<{ success: boolean; document: DocumentItem }>(`/api/documents/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },
  async deleteDocument(id: string) {
    return requestJson<{ success: boolean }>(`/api/documents/${id}`, { method: 'DELETE' });
  },
  async fetchDocumentBlob(id: string): Promise<Blob> {
    const res = await fetch(`/api/documents/${id}/view`, {
      credentials: 'include',
      headers: getAuthHeaders(),
    });
    if (!res.ok) {
      throw new Error('Unable to load document preview.');
    }
    return res.blob();
  },
  async getDocumentText(id: string) {
    return requestJson<{
      success: boolean;
      document: DocumentItem;
      chunks: Array<{ id: string; pageNumber: number; content: string }>;
    }>(`/api/documents/${id}/text`);
  },
  async generateInsights(id: string, force = false) {
    return requestJson<{ success: boolean; insights: DocumentInsight }>(
      `/api/documents/${id}/insights`,
      { method: 'POST', body: JSON.stringify({ force }) }
    );
  },

  // Chat sessions
  async listSessions() {
    return requestJson<{ success: boolean; sessions: ChatSession[] }>('/api/chat/sessions');
  },
  async createSession(title?: string, documentIds?: string[]) {
    return requestJson<{ success: boolean; session: ChatSession }>('/api/chat/sessions', {
      method: 'POST',
      body: JSON.stringify({ title, documentIds }),
    });
  },
  async updateSession(id: string, payload: { title?: string; documentIds?: string[] }) {
    return requestJson<{ success: boolean; session: ChatSession }>(`/api/chat/sessions/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },
  async deleteSession(id: string) {
    return requestJson<{ success: boolean }>(`/api/chat/sessions/${id}`, { method: 'DELETE' });
  },
  async getSessionMessages(id: string) {
    return requestJson<{ success: boolean; session: ChatSession; messages: ChatMessage[] }>(
      `/api/chat/sessions/${id}/messages`
    );
  },

  // Streaming RAG
  async streamChat(
    payload: {
      question: string;
      sessionId?: string | null;
      documentIds?: string[];
      style?: ResponseStyle;
      regenerateMessageId?: string;
    },
    handlers: {
      onMeta?: (meta: {
        sessionId: string;
        sessionTitle: string;
        userMessage?: ChatMessage;
        citations: CitationItem[];
        style: ResponseStyle;
      }) => void;
      onDelta?: (text: string) => void;
      onDone?: (data: { message: ChatMessage; session: ChatSession }) => void;
      signal?: AbortSignal;
    }
  ): Promise<void> {
    const res = await fetch('/api/chat/stream', {
      method: 'POST',
      credentials: 'include',
      signal: handlers.signal,
      headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      const errBody = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(errBody.error || `Chat request failed (${res.status}).`);
    }

    const reader = res.body?.getReader();
    if (!reader) {
      throw new Error('Streaming response unavailable.');
    }

    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      let boundary = buffer.indexOf('\n\n');
      while (boundary !== -1) {
        const rawEvent = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        boundary = buffer.indexOf('\n\n');

        let eventName = 'message';
        let dataLine = '';
        for (const line of rawEvent.split('\n')) {
          if (line.startsWith('event:')) eventName = line.slice(6).trim();
          if (line.startsWith('data:')) dataLine += line.slice(5).trim();
        }
        if (!dataLine) continue;
        const parsed = JSON.parse(dataLine);

        if (eventName === 'meta') handlers.onMeta?.(parsed);
        else if (eventName === 'delta') handlers.onDelta?.(parsed.text || '');
        else if (eventName === 'done') handlers.onDone?.(parsed);
        else if (eventName === 'error') throw new Error(parsed.error || 'Streaming error.');
      }
    }
  },

  // Comparisons
  async listComparisons() {
    return requestJson<{ success: boolean; comparisons: ComparisonItem[] }>('/api/compare');
  },
  async createComparison(payload: { documentIds: string[]; focusPrompt?: string; title?: string }) {
    return requestJson<{ success: boolean; comparison: ComparisonItem }>('/api/compare', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  async deleteComparison(id: string) {
    return requestJson<{ success: boolean }>(`/api/compare/${id}`, { method: 'DELETE' });
  },

  // Saved insights
  async listSavedInsights() {
    return requestJson<{ success: boolean; insights: SavedInsight[] }>('/api/insights');
  },
  async saveInsight(payload: {
    title: string;
    content: string;
    note?: string;
    citations?: CitationItem[];
    sessionId?: string;
    messageId?: string;
  }) {
    return requestJson<{ success: boolean; insight: SavedInsight }>('/api/insights', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  async deleteSavedInsight(id: string) {
    return requestJson<{ success: boolean }>(`/api/insights/${id}`, { method: 'DELETE' });
  },

  // Analytics
  async getAnalytics() {
    return requestJson<{ success: boolean; analytics: AnalyticsSummary }>('/api/analytics');
  },
};

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatRelativeDate(iso: string): string {
  const date = new Date(iso);
  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  if (diffSec < 7 * 86400) return `${Math.floor(diffSec / 86400)}d ago`;
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}
