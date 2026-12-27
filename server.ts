import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import express from 'express';
import cookieParser from 'cookie-parser';
import multer from 'multer';
import dotenv from 'dotenv';
import { z } from 'zod';
import {
  clearSessionCookie,
  createSessionToken,
  hashPassword,
  requireAuth,
  setSessionCookie,
  toPublicUser,
  verifyPassword,
  type AuthenticatedRequest,
} from './server/auth';
import {
  formatGeminiError,
  generateDocumentComparison,
  generateDocumentInsights,
  generateEmbeddings,
  generateFollowUpQuestions,
  extractScannedPdfWithOcr,
  streamRagAnswer,
} from './server/gemini';
import {
  chunkPages,
  extractPdfPages,
  extractPlainTextPages,
  isValidPdfBuffer,
  retrieveHybridCitations,
} from './server/pdf';
import { createRateLimiter } from './server/rateLimit';
import { generateSampleReportPdf, generateSampleSlaPdf } from './server/samplePdf';
import {
  deleteUploadedFile,
  loadDb,
  persistDb,
  readUploadedFile,
  sanitizeDocument,
  saveUploadedFile,
} from './server/store';
import type {
  ChatMessageRecord,
  ChatSessionRecord,
  ComparisonRecord,
  DocumentChunkRecord,
  DocumentRecord,
  ResponseStyle,
  SavedInsightRecord,
  UserRecord,
} from './server/types';

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

app.use(cookieParser());
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true, limit: '2mb' }));

// Rate limiters
const authLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 40,
  message: 'Too many authentication attempts. Please wait a few minutes.',
});
const uploadLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 30,
  message: 'Upload rate limit reached. Please try again shortly.',
});
const chatLimiter = createRateLimiter({
  windowMs: 5 * 60 * 1000,
  max: 60,
  message: 'Too many requests in a short period. Please pause a moment.',
});

// Upload handler (PDF, TXT, MD up to 15 MB)
const ALLOWED_EXTENSIONS = new Set(['.pdf', '.txt', '.md']);
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 15 * 1024 * 1024,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(ext)) {
      cb(new Error('Only PDF, TXT, and Markdown (.md) files are supported.'));
      return;
    }
    cb(null, true);
  },
});

// Validation schemas
const signupSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters.').max(80),
  email: z.string().trim().email('Please enter a valid email address.').max(160),
  password: z.string().min(8, 'Password must be at least 8 characters.').max(128),
});

const loginSchema = z.object({
  email: z.string().trim().email('Please enter a valid email address.'),
  password: z.string().min(1, 'Password is required.'),
});

const profileUpdateSchema = z.object({
  name: z.string().trim().min(2).max(80),
});

const documentMetaSchema = z.object({
  collection: z.string().trim().min(1).max(40).optional(),
  tags: z.array(z.string().trim().min(1).max(28)).max(8).optional(),
});

const sessionUpdateSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  documentIds: z.array(z.string().uuid()).max(50).optional(),
});

const chatStreamSchema = z.object({
  question: z.string().trim().min(1, 'Please enter a question.').max(4000),
  sessionId: z.string().uuid().optional().nullable(),
  documentIds: z.array(z.string().uuid()).max(50).optional(),
  style: z.enum(['default', 'detailed', 'simplified', 'professional']).optional(),
  regenerateMessageId: z.string().uuid().optional(),
});

const saveInsightSchema = z.object({
  title: z.string().trim().min(2).max(140),
  content: z.string().trim().min(1).max(16000),
  note: z.string().trim().max(2000).optional(),
  citations: z.array(z.any()).max(20).optional(),
  sessionId: z.string().uuid().optional(),
  messageId: z.string().uuid().optional(),
});

const compareSchema = z.object({
  documentIds: z.array(z.string().uuid()).min(2, 'Select at least 2 documents to compare.').max(4),
  focusPrompt: z.string().trim().max(1000).optional(),
  title: z.string().trim().max(120).optional(),
});

function inferMimeType(originalName: string, provided?: string): string {
  const ext = path.extname(originalName).toLowerCase();
  if (ext === '.pdf') return 'application/pdf';
  if (ext === '.md') return 'text/markdown';
  if (ext === '.txt') return 'text/plain';
  return provided || 'application/octet-stream';
}

function sanitizeDisplayFileName(raw: string): string {
  return path.basename(raw).replace(/[\u0000-\u001f\u007f]+/g, '').trim().slice(0, 180) || 'document.pdf';
}

async function processAndIndexFile(params: {
  userId: string;
  documentId: string;
  originalName: string;
  buffer: Buffer;
  mimeType: string;
}): Promise<{
  pageCount: number;
  wordCount: number;
  usedOcr: boolean;
  chunks: DocumentChunkRecord[];
}> {
  const ext = path.extname(params.originalName).toLowerCase();
  let pages: Array<{ pageNumber: number; text: string }> = [];
  let totalPages = 1;
  let wordCount = 0;
  let usedOcr = false;

  if (ext === '.pdf') {
    if (!isValidPdfBuffer(params.buffer)) {
      throw new Error('The uploaded file is not a valid PDF document.');
    }
    const extracted = await extractPdfPages(params.buffer);
    pages = extracted.pages;
    totalPages = extracted.totalPages;
    wordCount = extracted.wordCount;

    if (extracted.needsOcr) {
      const ocrPages = await extractScannedPdfWithOcr(params.buffer);
      if (ocrPages.length === 0) {
        throw new Error('No readable text could be extracted from this PDF, even with OCR.');
      }
      pages = ocrPages;
      totalPages = Math.max(totalPages, ocrPages.length);
      wordCount = ocrPages.reduce((sum, p) => sum + p.text.split(/\s+/).filter(Boolean).length, 0);
      usedOcr = true;
    }
  } else {
    const extracted = extractPlainTextPages(params.buffer);
    pages = extracted.pages;
    totalPages = extracted.totalPages;
    wordCount = extracted.wordCount;
  }

  if (pages.length === 0) {
    throw new Error('This file appears to be empty.');
  }

  const rawChunks = chunkPages(pages, params.documentId, params.userId);
  if (rawChunks.length === 0) {
    throw new Error('No indexable text chunks could be created from this file.');
  }

  const embeddings = await generateEmbeddings(rawChunks.map((c) => c.content));
  const chunks: DocumentChunkRecord[] = rawChunks.map((c, idx) => ({
    ...c,
    embedding: embeddings[idx],
  }));

  return {
    pageCount: totalPages,
    wordCount,
    usedOcr,
    chunks,
  };
}

// ==========================================
// HEALTH CHECK
// ==========================================
app.get('/api/health', (_req, res) => {
  res.json({ success: true, message: 'DocuMind AI API is running', timestamp: new Date().toISOString() });
});

// ==========================================
// AUTH ROUTES
// ==========================================
app.post('/api/auth/signup', authLimiter, async (req, res) => {
  try {
    const parsed = signupSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ success: false, error: parsed.error.issues[0]?.message || 'Invalid input.' });
      return;
    }
    const { name, password } = parsed.data;
    const email = parsed.data.email.toLowerCase();

    const db = await loadDb();
    if (db.users.some((u) => u.email === email)) {
      res.status(409).json({ success: false, error: 'An account with this email already exists.' });
      return;
    }

    const now = new Date().toISOString();
    const user: UserRecord = {
      id: crypto.randomUUID(),
      name,
      email,
      passwordHash: hashPassword(password),
      createdAt: now,
      updatedAt: now,
    };

    db.users.push(user);
    await persistDb(db);

    const token = createSessionToken(user);
    setSessionCookie(res, token);

    res.status(201).json({
      success: true,
      token,
      user: toPublicUser(user),
    });
  } catch (err) {
    console.error('Signup error:', err);
    res.status(500).json({ success: false, error: 'Unable to create account right now.' });
  }
});

app.post('/api/auth/login', authLimiter, async (req, res) => {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ success: false, error: parsed.error.issues[0]?.message || 'Invalid credentials.' });
      return;
    }
    const email = parsed.data.email.toLowerCase();
    const db = await loadDb();
    const user = db.users.find((u) => u.email === email);

    if (!user || !verifyPassword(parsed.data.password, user.passwordHash)) {
      res.status(401).json({ success: false, error: 'Incorrect email or password.' });
      return;
    }

    const token = createSessionToken(user);
    setSessionCookie(res, token);

    res.json({
      success: true,
      token,
      user: toPublicUser(user),
    });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ success: false, error: 'Unable to sign in right now.' });
  }
});

app.post('/api/auth/logout', (_req, res) => {
  clearSessionCookie(res);
  res.json({ success: true });
});

app.get('/api/auth/profile', requireAuth, (req: AuthenticatedRequest, res) => {
  res.json({ success: true, user: req.user });
});

app.patch('/api/auth/profile', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const parsed = profileUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ success: false, error: 'Please provide a valid name.' });
      return;
    }
    const db = await loadDb();
    const user = db.users.find((u) => u.id === req.user!.id);
    if (!user) {
      res.status(404).json({ success: false, error: 'Account not found.' });
      return;
    }
    user.name = parsed.data.name;
    user.updatedAt = new Date().toISOString();
    await persistDb(db);
    res.json({ success: true, user: toPublicUser(user) });
  } catch (err) {
    console.error('Profile update error:', err);
    res.status(500).json({ success: false, error: 'Unable to update profile.' });
  }
});

// ==========================================
// DOCUMENT ROUTES
// ==========================================
app.get('/api/documents', requireAuth, async (req: AuthenticatedRequest, res) => {
  const db = await loadDb();
  const docs = db.documents
    .filter((d) => d.userId === req.user!.id)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .map(sanitizeDocument);
  res.json({ success: true, documents: docs });
});

app.post(
  '/api/documents/upload',
  requireAuth,
  uploadLimiter,
  (req, res, next) => {
    upload.single('file')(req, res, (err) => {
      if (err) {
        res.status(400).json({ success: false, error: err.message || 'Invalid file upload.' });
        return;
      }
      next();
    });
  },
  async (req: AuthenticatedRequest, res) => {
    let storedFileName = '';
    try {
      const file = req.file;
      if (!file) {
        res.status(400).json({ success: false, error: 'Please select a PDF, TXT, or MD file to upload.' });
        return;
      }

      const originalName = sanitizeDisplayFileName(file.originalname);
      const ext = path.extname(originalName).toLowerCase();
      const mimeType = inferMimeType(originalName, file.mimetype);
      const collection =
        typeof req.body?.collection === 'string' && req.body.collection.trim()
          ? req.body.collection.trim().slice(0, 40)
          : 'General';

      const documentId = crypto.randomUUID();
      storedFileName = `${documentId}${ext}`;
      await saveUploadedFile(storedFileName, file.buffer);

      const indexed = await processAndIndexFile({
        userId: req.user!.id,
        documentId,
        originalName,
        buffer: file.buffer,
        mimeType,
      });

      const now = new Date().toISOString();
      const doc: DocumentRecord = {
        id: documentId,
        userId: req.user!.id,
        originalName,
        storedFileName,
        mimeType,
        fileSize: file.size,
        pageCount: indexed.pageCount,
        chunkCount: indexed.chunks.length,
        wordCount: indexed.wordCount,
        version: 1,
        versionHistory: [],
        collection,
        tags: [],
        status: indexed.usedOcr ? 'ocr_ready' : 'ready',
        usedOcr: indexed.usedOcr,
        createdAt: now,
        updatedAt: now,
      };

      const db = await loadDb();
      db.documents.push(doc);
      db.chunks.push(...indexed.chunks);
      await persistDb(db);

      res.status(201).json({ success: true, document: sanitizeDocument(doc) });
    } catch (err) {
      if (storedFileName) {
        await deleteUploadedFile(storedFileName);
      }
      console.error('Upload error:', err);
      res.status(400).json({ success: false, error: formatGeminiError(err) });
    }
  }
);

// Load two real sample Meridian Cloud PDFs generated with pdf-lib and indexed via Gemini
app.post('/api/documents/load-samples', requireAuth, uploadLimiter, async (req: AuthenticatedRequest, res) => {
  try {
    const db = await loadDb();
    const userDocs = db.documents.filter((d) => d.userId === req.user!.id);
    const samples = [await generateSampleReportPdf(), await generateSampleSlaPdf()];
    const created: ReturnType<typeof sanitizeDocument>[] = [];

    for (const sample of samples) {
      const existing = userDocs.find((d) => d.originalName === sample.fileName);
      if (existing) {
        created.push(sanitizeDocument(existing));
        continue;
      }

      const documentId = crypto.randomUUID();
      const storedFileName = `${documentId}.pdf`;
      await saveUploadedFile(storedFileName, sample.buffer);

      const indexed = await processAndIndexFile({
        userId: req.user!.id,
        documentId,
        originalName: sample.fileName,
        buffer: sample.buffer,
        mimeType: 'application/pdf',
      });

      const now = new Date().toISOString();
      const doc: DocumentRecord = {
        id: documentId,
        userId: req.user!.id,
        originalName: sample.fileName,
        storedFileName,
        mimeType: 'application/pdf',
        fileSize: sample.buffer.length,
        pageCount: indexed.pageCount,
        chunkCount: indexed.chunks.length,
        wordCount: indexed.wordCount,
        version: 1,
        versionHistory: [],
        collection: sample.fileName.includes('SLA') ? 'Security & Legal' : 'Annual Reports',
        tags: sample.fileName.includes('SLA') ? ['SLA', 'Security'] : ['Finance', '2026'],
        status: indexed.usedOcr ? 'ocr_ready' : 'ready',
        usedOcr: indexed.usedOcr,
        createdAt: now,
        updatedAt: now,
      };

      db.documents.push(doc);
      db.chunks.push(...indexed.chunks);
      created.push(sanitizeDocument(doc));
    }

    await persistDb(db);
    res.status(201).json({ success: true, documents: created });
  } catch (err) {
    console.error('Load samples error:', err);
    res.status(500).json({ success: false, error: formatGeminiError(err) });
  }
});

app.put(
  '/api/documents/:id/replace',
  requireAuth,
  uploadLimiter,
  (req, res, next) => {
    upload.single('file')(req, res, (err) => {
      if (err) {
        res.status(400).json({ success: false, error: err.message || 'Invalid file upload.' });
        return;
      }
      next();
    });
  },
  async (req: AuthenticatedRequest, res) => {
    let newStoredFileName = '';
    try {
      const docId = String(req.params.id);
      const file = req.file;
      if (!file) {
        res.status(400).json({ success: false, error: 'Please select a replacement file.' });
        return;
      }

      const db = await loadDb();
      const doc = db.documents.find((d) => d.id === docId && d.userId === req.user!.id);
      if (!doc) {
        res.status(404).json({ success: false, error: 'Document not found.' });
        return;
      }

      const originalName = sanitizeDisplayFileName(file.originalname);
      const ext = path.extname(originalName).toLowerCase();
      const mimeType = inferMimeType(originalName, file.mimetype);
      newStoredFileName = `${doc.id}-v${doc.version + 1}-${crypto.randomBytes(4).toString('hex')}${ext}`;
      await saveUploadedFile(newStoredFileName, file.buffer);

      const indexed = await processAndIndexFile({
        userId: req.user!.id,
        documentId: doc.id,
        originalName,
        buffer: file.buffer,
        mimeType,
      });

      const oldStored = doc.storedFileName;
      const now = new Date().toISOString();

      doc.versionHistory = [
        {
          version: doc.version,
          originalName: doc.originalName,
          fileSize: doc.fileSize,
          pageCount: doc.pageCount,
          chunkCount: doc.chunkCount,
          replacedAt: now,
        },
        ...doc.versionHistory.slice(0, 9),
      ];
      doc.originalName = originalName;
      doc.storedFileName = newStoredFileName;
      doc.mimeType = mimeType;
      doc.fileSize = file.size;
      doc.pageCount = indexed.pageCount;
      doc.chunkCount = indexed.chunks.length;
      doc.wordCount = indexed.wordCount;
      doc.version += 1;
      doc.usedOcr = indexed.usedOcr;
      doc.status = indexed.usedOcr ? 'ocr_ready' : 'ready';
      doc.insights = undefined;
      doc.updatedAt = now;

      db.chunks = db.chunks.filter((c) => c.documentId !== doc.id);
      db.chunks.push(...indexed.chunks);
      await persistDb(db);

      await deleteUploadedFile(oldStored);

      res.json({ success: true, document: sanitizeDocument(doc) });
    } catch (err) {
      if (newStoredFileName) {
        await deleteUploadedFile(newStoredFileName);
      }
      console.error('Replace document error:', err);
      res.status(400).json({ success: false, error: formatGeminiError(err) });
    }
  }
);

app.patch('/api/documents/:id', requireAuth, async (req: AuthenticatedRequest, res) => {
  const parsed = documentMetaSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, error: 'Invalid document details.' });
    return;
  }
  const db = await loadDb();
  const doc = db.documents.find((d) => d.id === req.params.id && d.userId === req.user!.id);
  if (!doc) {
    res.status(404).json({ success: false, error: 'Document not found.' });
    return;
  }
  if (parsed.data.collection) doc.collection = parsed.data.collection;
  if (parsed.data.tags) doc.tags = parsed.data.tags;
  doc.updatedAt = new Date().toISOString();
  await persistDb(db);
  res.json({ success: true, document: sanitizeDocument(doc) });
});

app.delete('/api/documents/:id', requireAuth, async (req: AuthenticatedRequest, res) => {
  const db = await loadDb();
  const docIndex = db.documents.findIndex((d) => d.id === req.params.id && d.userId === req.user!.id);
  if (docIndex === -1) {
    res.status(404).json({ success: false, error: 'Document not found.' });
    return;
  }
  const [removed] = db.documents.splice(docIndex, 1);
  db.chunks = db.chunks.filter((c) => c.documentId !== removed.id);
  for (const session of db.sessions) {
    if (session.userId === req.user!.id) {
      session.documentIds = session.documentIds.filter((id) => id !== removed.id);
    }
  }
  await persistDb(db);
  await deleteUploadedFile(removed.storedFileName);
  res.json({ success: true });
});

app.get('/api/documents/:id/view', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const db = await loadDb();
    const doc = db.documents.find((d) => d.id === req.params.id && d.userId === req.user!.id);
    if (!doc) {
      res.status(404).json({ success: false, error: 'Document not found.' });
      return;
    }
    const fileBuffer = await readUploadedFile(doc.storedFileName);
    const safeDownloadName = doc.originalName.replace(/["\\\r\n]/g, '_');
    res.setHeader('Content-Type', doc.mimeType);
    res.setHeader('Content-Disposition', `inline; filename="${safeDownloadName}"`);
    res.setHeader('Content-Length', String(fileBuffer.length));
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.send(fileBuffer);
  } catch (err) {
    console.error('View document error:', err);
    res.status(404).json({ success: false, error: 'Unable to load document file.' });
  }
});

app.get('/api/documents/:id/text', requireAuth, async (req: AuthenticatedRequest, res) => {
  const db = await loadDb();
  const doc = db.documents.find((d) => d.id === req.params.id && d.userId === req.user!.id);
  if (!doc) {
    res.status(404).json({ success: false, error: 'Document not found.' });
    return;
  }
  const chunks = db.chunks
    .filter((c) => c.documentId === doc.id && c.userId === req.user!.id)
    .sort((a, b) => a.chunkIndex - b.chunkIndex)
    .map((c) => ({ id: c.id, pageNumber: c.pageNumber, content: c.content }));
  res.json({ success: true, document: sanitizeDocument(doc), chunks });
});

app.post('/api/documents/:id/insights', requireAuth, chatLimiter, async (req: AuthenticatedRequest, res) => {
  try {
    const force = Boolean(req.body?.force);
    const db = await loadDb();
    const doc = db.documents.find((d) => d.id === req.params.id && d.userId === req.user!.id);
    if (!doc) {
      res.status(404).json({ success: false, error: 'Document not found.' });
      return;
    }

    if (doc.insights && doc.insights.forVersion === doc.version && !force) {
      res.json({ success: true, insights: doc.insights });
      return;
    }

    const docChunks = db.chunks
      .filter((c) => c.documentId === doc.id && c.userId === req.user!.id)
      .sort((a, b) => a.chunkIndex - b.chunkIndex);

    const sampledText = docChunks
      .map((c) => `[Page ${c.pageNumber}] ${c.content}`)
      .join('\n\n');

    const insights = await generateDocumentInsights({
      documentName: doc.originalName,
      sampledText,
      version: doc.version,
    });

    doc.insights = insights;
    doc.updatedAt = new Date().toISOString();
    await persistDb(db);

    res.json({ success: true, insights });
  } catch (err) {
    console.error('Document insights error:', err);
    res.status(500).json({ success: false, error: formatGeminiError(err) });
  }
});

// ==========================================
// CHAT SESSIONS & STREAMING RAG
// ==========================================
app.get('/api/chat/sessions', requireAuth, async (req: AuthenticatedRequest, res) => {
  const db = await loadDb();
  const sessions = db.sessions
    .filter((s) => s.userId === req.user!.id)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .map((s) => ({
      ...s,
      messageCount: db.messages.filter((m) => m.sessionId === s.id).length,
    }));
  res.json({ success: true, sessions });
});

app.post('/api/chat/sessions', requireAuth, async (req: AuthenticatedRequest, res) => {
  const title =
    typeof req.body?.title === 'string' && req.body.title.trim()
      ? req.body.title.trim().slice(0, 120)
      : 'New research thread';
  const docIds = Array.isArray(req.body?.documentIds)
    ? req.body.documentIds.filter((id: unknown): id is string => typeof id === 'string')
    : [];
  const now = new Date().toISOString();
  const session: ChatSessionRecord = {
    id: crypto.randomUUID(),
    userId: req.user!.id,
    title,
    documentIds: docIds,
    createdAt: now,
    updatedAt: now,
  };
  const db = await loadDb();
  db.sessions.push(session);
  await persistDb(db);
  res.status(201).json({ success: true, session: { ...session, messageCount: 0 } });
});

app.patch('/api/chat/sessions/:sessionId', requireAuth, async (req: AuthenticatedRequest, res) => {
  const parsed = sessionUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, error: 'Invalid session update.' });
    return;
  }
  const db = await loadDb();
  const session = db.sessions.find((s) => s.id === req.params.sessionId && s.userId === req.user!.id);
  if (!session) {
    res.status(404).json({ success: false, error: 'Chat session not found.' });
    return;
  }
  if (parsed.data.title) session.title = parsed.data.title;
  if (parsed.data.documentIds) {
    const ownedIds = new Set(db.documents.filter((d) => d.userId === req.user!.id).map((d) => d.id));
    session.documentIds = parsed.data.documentIds.filter((id) => ownedIds.has(id));
  }
  session.updatedAt = new Date().toISOString();
  await persistDb(db);
  res.json({ success: true, session });
});

app.delete('/api/chat/sessions/:sessionId', requireAuth, async (req: AuthenticatedRequest, res) => {
  const db = await loadDb();
  const idx = db.sessions.findIndex((s) => s.id === req.params.sessionId && s.userId === req.user!.id);
  if (idx === -1) {
    res.status(404).json({ success: false, error: 'Chat session not found.' });
    return;
  }
  const [removed] = db.sessions.splice(idx, 1);
  db.messages = db.messages.filter((m) => m.sessionId !== removed.id);
  await persistDb(db);
  res.json({ success: true });
});

app.get('/api/chat/sessions/:sessionId/messages', requireAuth, async (req: AuthenticatedRequest, res) => {
  const db = await loadDb();
  const session = db.sessions.find((s) => s.id === req.params.sessionId && s.userId === req.user!.id);
  if (!session) {
    res.status(404).json({ success: false, error: 'Chat session not found.' });
    return;
  }
  const messages = db.messages
    .filter((m) => m.sessionId === session.id && m.userId === req.user!.id)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  res.json({ success: true, session, messages });
});

// Streaming RAG endpoint via Server-Sent Events
app.post('/api/chat/stream', requireAuth, chatLimiter, async (req: AuthenticatedRequest, res) => {
  const parsed = chatStreamSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, error: parsed.error.issues[0]?.message || 'Invalid chat request.' });
    return;
  }

  const { question, sessionId, documentIds, style = 'default', regenerateMessageId } = parsed.data;
  const userId = req.user!.id;

  const writeSse = (event: string, data: unknown) => {
    if (!res.writableEnded) {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    }
  };

  try {
    const db = await loadDb();
    const userDocs = db.documents.filter(
      (d) => d.userId === userId && (d.status === 'ready' || d.status === 'ocr_ready')
    );

    if (userDocs.length === 0) {
      res.status(400).json({
        success: false,
        error: 'Upload at least one document (or load the sample PDFs) before asking questions.',
      });
      return;
    }

    const scopedDocs =
      documentIds && documentIds.length > 0
        ? userDocs.filter((d) => documentIds.includes(d.id))
        : userDocs;

    if (scopedDocs.length === 0) {
      res.status(400).json({
        success: false,
        error: 'None of the selected documents are available for querying.',
      });
      return;
    }

    let session: ChatSessionRecord | undefined;
    if (sessionId) {
      session = db.sessions.find((s) => s.id === sessionId && s.userId === userId);
    }
    const now = new Date().toISOString();
    if (!session) {
      session = {
        id: crypto.randomUUID(),
        userId,
        title: question.length > 56 ? `${question.slice(0, 56).trim()}…` : question,
        documentIds: scopedDocs.length === userDocs.length ? [] : scopedDocs.map((d) => d.id),
        createdAt: now,
        updatedAt: now,
      };
      db.sessions.push(session);
    } else if (session.title === 'New research thread') {
      session.title = question.length > 56 ? `${question.slice(0, 56).trim()}…` : question;
    }

    const docsById = new Map(scopedDocs.map((d) => [d.id, d]));
    const candidateChunks = db.chunks.filter(
      (c) => c.userId === userId && docsById.has(c.documentId)
    );

    // Prepare SSE stream headers
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();

    const [queryEmbedding] = await generateEmbeddings([question]);
    const citations = retrieveHybridCitations({
      query: question,
      queryEmbedding,
      chunks: candidateChunks,
      documentsById: docsById,
      topK: Math.min(8, Math.max(4, scopedDocs.length * 3)),
    });

    let userMessage: ChatMessageRecord | undefined;
    if (!regenerateMessageId) {
      userMessage = {
        id: crypto.randomUUID(),
        sessionId: session.id,
        userId,
        role: 'user',
        content: question,
        citations: [],
        followUpQuestions: [],
        documentIdsUsed: scopedDocs.map((d) => d.id),
        createdAt: new Date().toISOString(),
      };
      db.messages.push(userMessage);
    }

    writeSse('meta', {
      sessionId: session.id,
      sessionTitle: session.title,
      userMessage,
      citations,
      style,
    });

    const history = db.messages
      .filter(
        (m) =>
          m.sessionId === session!.id &&
          m.id !== regenerateMessageId &&
          m.id !== userMessage?.id
      )
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .slice(-8)
      .map((m) => ({ role: m.role, content: m.content }));

    let fullAnswer = '';
    for await (const chunk of streamRagAnswer({
      question,
      citations,
      history,
      style: style as ResponseStyle,
      isRegeneration: Boolean(regenerateMessageId),
    })) {
      fullAnswer += chunk;
      writeSse('delta', { text: chunk });
    }

    if (!fullAnswer.trim()) {
      fullAnswer = "I couldn't find enough relevant information in the selected documents to answer that question.";
      writeSse('delta', { text: fullAnswer });
    }

    const followUpQuestions = await generateFollowUpQuestions({
      question,
      answer: fullAnswer,
      documentNames: Array.from(new Set(citations.map((c) => c.documentName))),
    });

    let assistantMessage: ChatMessageRecord;
    if (regenerateMessageId) {
      const existing = db.messages.find(
        (m) => m.id === regenerateMessageId && m.sessionId === session!.id && m.userId === userId
      );
      if (existing) {
        existing.content = fullAnswer;
        existing.citations = citations;
        existing.followUpQuestions = followUpQuestions;
        existing.style = style as ResponseStyle;
        existing.createdAt = new Date().toISOString();
        assistantMessage = existing;
      } else {
        assistantMessage = {
          id: crypto.randomUUID(),
          sessionId: session.id,
          userId,
          role: 'assistant',
          content: fullAnswer,
          citations,
          followUpQuestions,
          style: style as ResponseStyle,
          documentIdsUsed: scopedDocs.map((d) => d.id),
          questionPrompt: question,
          createdAt: new Date().toISOString(),
        };
        db.messages.push(assistantMessage);
      }
    } else {
      assistantMessage = {
        id: crypto.randomUUID(),
        sessionId: session.id,
        userId,
        role: 'assistant',
        content: fullAnswer,
        citations,
        followUpQuestions,
        style: style as ResponseStyle,
        documentIdsUsed: scopedDocs.map((d) => d.id),
        questionPrompt: question,
        createdAt: new Date().toISOString(),
      };
      db.messages.push(assistantMessage);
    }

    session.updatedAt = new Date().toISOString();
    await persistDb(db);

    writeSse('done', {
      message: assistantMessage,
      session: {
        ...session,
        messageCount: db.messages.filter((m) => m.sessionId === session!.id).length,
      },
    });
    res.end();
  } catch (err) {
    console.error('Chat stream error:', err);
    const message = formatGeminiError(err);
    if (!res.headersSent) {
      res.status(500).json({ success: false, error: message });
    } else {
      writeSse('error', { error: message });
      res.end();
    }
  }
});

// ==========================================
// MULTI-DOCUMENT COMPARISON
// ==========================================
app.get('/api/compare', requireAuth, async (req: AuthenticatedRequest, res) => {
  const db = await loadDb();
  const comparisons = db.comparisons
    .filter((c) => c.userId === req.user!.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  res.json({ success: true, comparisons });
});

app.post('/api/compare', requireAuth, chatLimiter, async (req: AuthenticatedRequest, res) => {
  try {
    const parsed = compareSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ success: false, error: parsed.error.issues[0]?.message || 'Select 2–4 documents.' });
      return;
    }

    const db = await loadDb();
    const docs = parsed.data.documentIds
      .map((id) => db.documents.find((d) => d.id === id && d.userId === req.user!.id))
      .filter((d): d is DocumentRecord => Boolean(d));

    if (docs.length < 2) {
      res.status(400).json({ success: false, error: 'At least 2 valid documents are required.' });
      return;
    }

    const docPayloads = docs.map((doc) => {
      const chunks = db.chunks
        .filter((c) => c.documentId === doc.id && c.userId === req.user!.id)
        .sort((a, b) => a.chunkIndex - b.chunkIndex);
      const excerpt = chunks.map((c) => `[Page ${c.pageNumber}] ${c.content}`).join('\n\n');
      return { id: doc.id, name: doc.originalName, excerpt };
    });

    const focusPrompt = parsed.data.focusPrompt?.trim() || 'Compare key terms, metrics, commitments, risks, and discrepancies.';
    const markdown = await generateDocumentComparison({
      documents: docPayloads,
      focusPrompt,
    });

    const comparison: ComparisonRecord = {
      id: crypto.randomUUID(),
      userId: req.user!.id,
      title: parsed.data.title?.trim() || docs.map((d) => d.originalName.replace(/\.[^.]+$/, '')).join(' vs '),
      documentIds: docs.map((d) => d.id),
      documentNames: docs.map((d) => d.originalName),
      markdown,
      focusPrompt,
      createdAt: new Date().toISOString(),
    };

    db.comparisons.push(comparison);
    await persistDb(db);

    res.status(201).json({ success: true, comparison });
  } catch (err) {
    console.error('Compare error:', err);
    res.status(500).json({ success: false, error: formatGeminiError(err) });
  }
});

app.delete('/api/compare/:id', requireAuth, async (req: AuthenticatedRequest, res) => {
  const db = await loadDb();
  const idx = db.comparisons.findIndex((c) => c.id === req.params.id && c.userId === req.user!.id);
  if (idx === -1) {
    res.status(404).json({ success: false, error: 'Comparison not found.' });
    return;
  }
  db.comparisons.splice(idx, 1);
  await persistDb(db);
  res.json({ success: true });
});

// ==========================================
// SAVED INSIGHTS (BOOKMARKS)
// ==========================================
app.get('/api/insights', requireAuth, async (req: AuthenticatedRequest, res) => {
  const db = await loadDb();
  const items = db.savedInsights
    .filter((i) => i.userId === req.user!.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  res.json({ success: true, insights: items });
});

app.post('/api/insights', requireAuth, async (req: AuthenticatedRequest, res) => {
  const parsed = saveInsightSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, error: 'Invalid insight payload.' });
    return;
  }
  const db = await loadDb();
  const item: SavedInsightRecord = {
    id: crypto.randomUUID(),
    userId: req.user!.id,
    title: parsed.data.title,
    content: parsed.data.content,
    note: parsed.data.note || '',
    citations: Array.isArray(parsed.data.citations) ? parsed.data.citations : [],
    sessionId: parsed.data.sessionId,
    messageId: parsed.data.messageId,
    createdAt: new Date().toISOString(),
  };
  db.savedInsights.push(item);
  await persistDb(db);
  res.status(201).json({ success: true, insight: item });
});

app.delete('/api/insights/:id', requireAuth, async (req: AuthenticatedRequest, res) => {
  const db = await loadDb();
  const idx = db.savedInsights.findIndex((i) => i.id === req.params.id && i.userId === req.user!.id);
  if (idx === -1) {
    res.status(404).json({ success: false, error: 'Saved insight not found.' });
    return;
  }
  db.savedInsights.splice(idx, 1);
  await persistDb(db);
  res.json({ success: true });
});

// ==========================================
// ANALYTICS (REAL USER DATA ONLY)
// ==========================================
app.get('/api/analytics', requireAuth, async (req: AuthenticatedRequest, res) => {
  const db = await loadDb();
  const uid = req.user!.id;
  const docs = db.documents.filter((d) => d.userId === uid);
  const chunks = db.chunks.filter((c) => c.userId === uid);
  const sessions = db.sessions.filter((s) => s.userId === uid);
  const messages = db.messages.filter((m) => m.userId === uid);
  const assistantMessages = messages.filter((m) => m.role === 'assistant');
  const userMessages = messages.filter((m) => m.role === 'user');
  const savedInsights = db.savedInsights.filter((i) => i.userId === uid);
  const comparisons = db.comparisons.filter((c) => c.userId === uid);

  const citationsByDoc = new Map<string, { name: string; count: number; pages: number; chunks: number }>();
  for (const d of docs) {
    citationsByDoc.set(d.id, { name: d.originalName, count: 0, pages: d.pageCount, chunks: d.chunkCount });
  }
  let totalCitations = 0;
  for (const msg of assistantMessages) {
    for (const c of msg.citations || []) {
      totalCitations += 1;
      const entry = citationsByDoc.get(c.documentId);
      if (entry) entry.count += 1;
    }
  }

  const byCollection = new Map<string, number>();
  for (const d of docs) {
    byCollection.set(d.collection, (byCollection.get(d.collection) || 0) + 1);
  }

  const stylesUsed = new Map<string, number>();
  for (const m of assistantMessages) {
    const s = m.style || 'default';
    stylesUsed.set(s, (stylesUsed.get(s) || 0) + 1);
  }

  res.json({
    success: true,
    analytics: {
      totalDocuments: docs.length,
      totalPages: docs.reduce((sum, d) => sum + d.pageCount, 0),
      totalChunks: chunks.length,
      totalWords: docs.reduce((sum, d) => sum + d.wordCount, 0),
      totalBytes: docs.reduce((sum, d) => sum + d.fileSize, 0),
      totalSessions: sessions.length,
      totalQuestions: userMessages.length,
      totalCitations,
      ocrDocuments: docs.filter((d) => d.usedOcr).length,
      savedInsightsCount: savedInsights.length,
      comparisonsCount: comparisons.length,
      documentBreakdown: Array.from(citationsByDoc.entries()).map(([id, v]) => ({ id, ...v })),
      collectionBreakdown: Array.from(byCollection.entries()).map(([collection, count]) => ({
        collection,
        count,
      })),
      styleBreakdown: Array.from(stylesUsed.entries()).map(([style, count]) => ({ style, count })),
    },
  });
});

// Unknown API routes return clean JSON 404
app.use('/api', (_req, res) => {
  res.status(404).json({ success: false, error: 'API route not found.' });
});

// ==========================================
// VITE MIDDLEWARE (DEV) / STATIC DIST (PROD)
// ==========================================
async function startServer() {
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);

    app.get('*', async (req, res, next) => {
      try {
        const indexPath = path.resolve(process.cwd(), 'index.html');
        let template = fs.readFileSync(indexPath, 'utf8');
        template = await vite.transformIndexHtml(req.originalUrl, template);
        res.status(200).set({ 'Content-Type': 'text/html' }).end(template);
      } catch (err) {
        next(err);
      }
    });
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`DocuMind AI running at http://localhost:${PORT}`);
  });
}

void startServer();
