import fs from 'fs/promises';
import path from 'path';
import type { DatabaseSchema, DocumentRecord } from './types';

export const DATA_DIR = path.resolve(process.cwd(), 'data');
export const UPLOAD_DIR = path.resolve(DATA_DIR, 'uploads');
const DB_PATH = path.resolve(DATA_DIR, 'db.json');

const EMPTY_DB: DatabaseSchema = {
  users: [],
  documents: [],
  chunks: [],
  sessions: [],
  messages: [],
  savedInsights: [],
  comparisons: [],
};

let dbCache: DatabaseSchema | null = null;
let writeQueue: Promise<void> = Promise.resolve();

export async function ensureDataDirs(): Promise<void> {
  await fs.mkdir(UPLOAD_DIR, { recursive: true });
}

export function resolveSafeUploadPath(storedFileName: string): string {
  const safeBase = path.basename(storedFileName);
  if (!safeBase || safeBase !== storedFileName || safeBase.includes('..')) {
    throw new Error('Invalid file identifier.');
  }
  const resolved = path.resolve(UPLOAD_DIR, safeBase);
  if (!resolved.startsWith(UPLOAD_DIR + path.sep)) {
    throw new Error('Invalid file path.');
  }
  return resolved;
}

export async function loadDb(): Promise<DatabaseSchema> {
  if (dbCache) {
    return dbCache;
  }
  await ensureDataDirs();
  try {
    const raw = await fs.readFile(DB_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<DatabaseSchema>;
    dbCache = {
      users: Array.isArray(parsed.users) ? parsed.users : [],
      documents: Array.isArray(parsed.documents) ? parsed.documents : [],
      chunks: Array.isArray(parsed.chunks) ? parsed.chunks : [],
      sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
      messages: Array.isArray(parsed.messages) ? parsed.messages : [],
      savedInsights: Array.isArray(parsed.savedInsights) ? parsed.savedInsights : [],
      comparisons: Array.isArray(parsed.comparisons) ? parsed.comparisons : [],
    };
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === 'ENOENT') {
      dbCache = structuredClone(EMPTY_DB);
      await persistDb(dbCache);
    } else {
      throw err;
    }
  }
  return dbCache;
}

export function persistDb(db: DatabaseSchema): Promise<void> {
  dbCache = db;
  const serialized = JSON.stringify(db);
  writeQueue = writeQueue
    .then(async () => {
      await ensureDataDirs();
      const tmpPath = `${DB_PATH}.${process.pid}.${Date.now()}.tmp`;
      await fs.writeFile(tmpPath, serialized, 'utf8');
      await fs.rename(tmpPath, DB_PATH);
    })
    .catch((err) => {
      console.error('Failed to persist database:', err);
    });
  return writeQueue;
}

export async function saveUploadedFile(storedFileName: string, buffer: Buffer): Promise<string> {
  await ensureDataDirs();
  const target = resolveSafeUploadPath(storedFileName);
  await fs.writeFile(target, buffer, { mode: 0o600 });
  return target;
}

export async function readUploadedFile(storedFileName: string): Promise<Buffer> {
  const target = resolveSafeUploadPath(storedFileName);
  return fs.readFile(target);
}

export async function deleteUploadedFile(storedFileName: string): Promise<void> {
  try {
    const target = resolveSafeUploadPath(storedFileName);
    await fs.unlink(target);
  } catch {
    // Ignore missing files during cleanup
  }
}

export function sanitizeDocument(doc: DocumentRecord) {
  const { storedFileName: _hidden, ...rest } = doc;
  return rest;
}
