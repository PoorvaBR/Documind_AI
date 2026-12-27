export type DocumentStatus = 'processing' | 'ready' | 'ocr_ready' | 'error';

export type ResponseStyle = 'default' | 'detailed' | 'simplified' | 'professional';

export interface UserRecord {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  createdAt: string;
  updatedAt: string;
}

export interface PublicUser {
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

export interface DocumentRecord {
  id: string;
  userId: string;
  originalName: string;
  storedFileName: string;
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

export interface DocumentChunkRecord {
  id: string;
  documentId: string;
  userId: string;
  pageNumber: number;
  chunkIndex: number;
  content: string;
  wordCount: number;
  embedding: number[];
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

export interface ChatSessionRecord {
  id: string;
  userId: string;
  title: string;
  documentIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface ChatMessageRecord {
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

export interface SavedInsightRecord {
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

export interface ComparisonRecord {
  id: string;
  userId: string;
  title: string;
  documentIds: string[];
  documentNames: string[];
  markdown: string;
  focusPrompt: string;
  createdAt: string;
}

export interface DatabaseSchema {
  users: UserRecord[];
  documents: DocumentRecord[];
  chunks: DocumentChunkRecord[];
  sessions: ChatSessionRecord[];
  messages: ChatMessageRecord[];
  savedInsights: SavedInsightRecord[];
  comparisons: ComparisonRecord[];
}
