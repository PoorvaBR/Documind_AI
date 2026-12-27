export type DocumentStatus = 'processing' | 'ready' | 'ocr_ready' | 'error';

export type ResponseStyle = 'default' | 'detailed' | 'simplified' | 'professional';

export type AppView = 'workspace' | 'documents' | 'compare' | 'insights' | 'analytics';

export interface User {
  id: string;
  name: string;
  email: string;
  createdAt: string;
}

export interface DocumentVersionEntry {
  version: number;
  originalName: string;
  fileSize: number;
  pageCount: number;
  chunkCount: number;
  replacedAt: string;
}

export interface DocumentInsight {
  summary: string;
  takeaways: string[];
  keyEntities: string[];
  keyDates: string[];
  keyMetrics: string[];
  suggestedQuestions: string[];
  risksAndGaps: string[];
  generatedAt: string;
  forVersion: number;
}

export interface DocumentItem {
  id: string;
  userId: string;
  originalName: string;
  mimeType: string;
  fileSize: number;
  pageCount: number;
  chunkCount: number;
  wordCount: number;
  version: number;
  versionHistory: DocumentVersionEntry[];
  collection: string;
  tags: string[];
  status: DocumentStatus;
  usedOcr: boolean;
  errorMessage?: string;
  insights?: DocumentInsight;
  createdAt: string;
  updatedAt: string;
}

export interface CitationItem {
  sourceId: string;
  documentId: string;
  documentName: string;
  pageNumber: number;
  chunkId: string;
  excerpt: string;
  vectorScore: number;
  lexicalScore: number;
  combinedScore: number;
}

export interface ChatSession {
  id: string;
  userId: string;
  title: string;
  documentIds: string[];
  messageCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface ChatMessage {
  id: string;
  sessionId: string;
  userId: string;
  role: 'user' | 'assistant';
  content: string;
  citations: CitationItem[];
  followUpQuestions: string[];
  style?: ResponseStyle;
  documentIdsUsed?: string[];
  questionPrompt?: string;
  createdAt: string;
}

export interface SavedInsight {
  id: string;
  userId: string;
  title: string;
  content: string;
  note: string;
  citations: CitationItem[];
  sessionId?: string;
  messageId?: string;
  createdAt: string;
}

export interface ComparisonItem {
  id: string;
  userId: string;
  title: string;
  documentIds: string[];
  documentNames: string[];
  markdown: string;
  focusPrompt: string;
  createdAt: string;
}

export interface AnalyticsSummary {
  totalDocuments: number;
  totalPages: number;
  totalChunks: number;
  totalWords: number;
  totalBytes: number;
  totalSessions: number;
  totalQuestions: number;
  totalCitations: number;
  ocrDocuments: number;
  savedInsightsCount: number;
  comparisonsCount: number;
  documentBreakdown: Array<{ id: string; name: string; count: number; pages: number; chunks: number }>;
  collectionBreakdown: Array<{ collection: string; count: number }>;
  styleBreakdown: Array<{ style: string; count: number }>;
}
