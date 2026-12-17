import "server-only";
import { MongoClient, type Db, type ObjectId } from "mongodb";
import net from "node:net";
import { adminDb } from "./admin";
import { decrypt } from "../lib/crypto";
import { ApiError } from "../lib/http";
import { isPublicIp } from "../lib/safeUrl";

export interface NovelDoc {
  _id: ObjectId; title: string; originalTitle?: string; author?: string; sourceUrl?: string; sourceSite?: string;
  sourceLang: string; targetLang: string; coverUrl?: string; description?: string; chapterCount: number;
  translationStyle: { genre: string; pronouns: string; notes: string; noteMode: boolean };
  lastReadAt?: Date; createdAt: Date; updatedAt: Date;
}
export type ChapterStatus = "raw" | "translating" | "translated" | "edited";
export interface ChapterDoc {
  _id: ObjectId; novelId: ObjectId; number: number; title: string; translatedTitle?: string; sourceUrl?: string;
  nextUrl?: string; prevUrl?: string; detectedLanguage?: string;
  paragraphCount: number; translatedCount: number; reviewCount?: number; status: ChapterStatus; translatedAt?: Date; model?: string;
  createdAt: Date; updatedAt: Date;
}
export interface ParagraphDoc {
  _id: ObjectId; novelId: ObjectId; chapterId: ObjectId; order: number; original: string;
  aiTranslation: string; edited: string | null; editedAt: Date | null; version: number;
  /** User confirmed this paragraph is fine despite a QA warning. */
  qaOk?: boolean; createdAt: Date; updatedAt: Date;
}
export interface GlossaryDoc { _id: ObjectId; novelId: ObjectId; term: string; translation: string; type: string; note: string; createdAt: Date; updatedAt: Date }
export interface CharacterDoc {
  _id: ObjectId; novelId: ObjectId; originalName: string; translatedName: string; aliases: string[]; gender: string;
  pronouns: { self: string; others: string }; relationships: { name: string; relation: string; addressAs: string }[];
  description: string; firstChapter?: number; createdAt: Date; updatedAt: Date;
}
export interface SummaryDoc {
  _id: ObjectId; novelId: ObjectId; chapterId?: ObjectId; chapterNumber: number; content: string; source: "ai" | "user";
  status: "active" | "deleted"; history: { content: string; source: string; at: Date }[]; createdAt: Date; updatedAt: Date;
}
export interface RevisionDoc { _id?: ObjectId; paragraphId: ObjectId; chapterId: ObjectId; text: string; source: "ai" | "user"; version: number; createdAt: Date }
export interface ProgressDoc { _id?: ObjectId; novelId: ObjectId; chapterId: ObjectId; chapterNumber: number; paragraphOrder: number; scrollPercent: number; updatedAt: Date }
export interface JobDoc {
  _id: ObjectId; novelId: ObjectId; chapterId: ObjectId; status: "queued" | "running" | "paused" | "done" | "partial" | "failed"; progress: { done: number; total: number }; cursor?: number;
  totalChunks?: number;
  chunks?: { index: number; fromOrder: number; toOrder: number; status: "pending" | "running" | "done" | "skipped" | "failed"; attempts: number; model?: string; keyId?: string; lastError?: string; finishedAt?: string }[];
  /** Rolling in-chapter summary (paragraphs before summaryUpTo), fed to the next batch. */
  runningSummary?: string; summaryUpTo?: number; draftOrders?: number[];
  model?: string; apiKeyId?: ObjectId; error?: string; startedAt?: Date; finishedAt?: Date; createdAt: Date; updatedAt: Date;
}

/** Collections + indexes of one bookshelf database (design doc §5.2). */
export async function ensureUserIndexes(db: Db) {
  await Promise.all([
    db.collection("novels").createIndexes([{ key: { updatedAt: -1 } }, { key: { lastReadAt: -1 } }, { key: { sourceUrl: 1 }, unique: true, sparse: true }]),
    db.collection("chapters").createIndexes([{ key: { novelId: 1, number: 1 }, unique: true }, { key: { novelId: 1, sourceUrl: 1 } }]),
    db.collection("paragraphs").createIndexes([{ key: { chapterId: 1, order: 1 }, unique: true }, { key: { novelId: 1 } }]),
    db.collection("glossary").createIndexes([{ key: { novelId: 1, term: 1 }, unique: true }]),
    db.collection("characters").createIndexes([{ key: { novelId: 1, originalName: 1 }, unique: true }]),
    db.collection("summaries").createIndexes([{ key: { novelId: 1, chapterNumber: 1 }, unique: true }]),
    db.collection("paragraph_revisions").createIndexes([{ key: { paragraphId: 1, version: -1 } }, { key: { chapterId: 1 } }]),
    db.collection("reading_progress").createIndexes([{ key: { novelId: 1 }, unique: true }]),
    db.collection("translation_jobs").createIndexes([{ key: { novelId: 1, status: 1 } }, { key: { chapterId: 1, createdAt: -1 } }]),
  ]);
}

function wrap(db: Db) {
  return {
    db,
    novels: db.collection<NovelDoc>("novels"),
    chapters: db.collection<ChapterDoc>("chapters"),
    paragraphs: db.collection<ParagraphDoc>("paragraphs"),
    glossary: db.collection<GlossaryDoc>("glossary"),
    characters: db.collection<CharacterDoc>("characters"),
    summaries: db.collection<SummaryDoc>("summaries"),
    revisions: db.collection<RevisionDoc>("paragraph_revisions"),
    progress: db.collection<ProgressDoc>("reading_progress"),
    jobs: db.collection<JobDoc>("translation_jobs"),
  };
}
export type UserDb = ReturnType<typeof wrap>;

/** Refuses connection strings that point at private hosts (stops using the server as a network probe). */
export function assertSafeMongoUri(uri: string) {
  if (process.env.ALLOW_PRIVATE_MONGO === "true" && process.env.NODE_ENV !== "production") return; // local dev only
  const m = uri.match(/^mongodb(?:\+srv)?:\/\/(?:[^@/]*@)?([^/?]+)/);
  if (!m) throw new ApiError(400, "Connection string không hợp lệ.");
  for (const hostPort of m[1].split(",")) {
    const host = hostPort.replace(/:\d+$/, "").replace(/^\[|\]$/g, "").toLowerCase();
    if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".internal")) throw new ApiError(400, "Không được dùng máy chủ nội bộ.");
    if (net.isIP(host) && !isPublicIp(host)) throw new ApiError(400, "Không được dùng địa chỉ IP nội bộ.");
  }
}

export async function openClient(uri: string) {
  assertSafeMongoUri(uri);
  // Atlas free tier has few connections: keep the pool tiny.
  return new MongoClient(uri, { maxPoolSize: 3, minPoolSize: 0, maxIdleTimeMS: 60_000, serverSelectionTimeoutMS: 8000, appName: "truyen-ai-shelf" }).connect();
}

// LRU of clients per bookshelf, reused while the serverless instance stays warm.
const MAX_CLIENTS = 8;
const g = globalThis as unknown as { _shelfClients?: Map<string, Promise<MongoClient>> };
const clients = (g._shelfClients ??= new Map());
const indexed = new Set<string>();

export async function userDb(userId: ObjectId, shelfId: ObjectId): Promise<UserDb> {
  const key = String(shelfId);
  const { bookshelves } = await adminDb();
  // Ownership check on every call: one user can never open another user's shelf.
  const shelf = await bookshelves.findOne({ _id: shelfId, userId }, { projection: { mongoUriEnc: 1, dbName: 1 } });
  if (!shelf) throw new ApiError(404, "Không tìm thấy tủ sách.");
  let p = clients.get(key);
  if (p) {
    clients.delete(key); clients.set(key, p); // mark as recently used
  } else {
    p = openClient(decrypt(shelf.mongoUriEnc)).catch((e) => {
      clients.delete(key);
      void bookshelves.updateOne({ _id: shelfId }, { $set: { status: "error", lastError: String(e?.message ?? e).slice(0, 200), lastCheckedAt: new Date() } });
      throw new ApiError(502, "Không kết nối được MongoDB của tủ sách. Kiểm tra Network Access (0.0.0.0/0) và mật khẩu trong Atlas.", "shelf_unreachable");
    });
    clients.set(key, p);
    while (clients.size > MAX_CLIENTS) {
      const [oldKey, oldP] = clients.entries().next().value!;
      clients.delete(oldKey);
      oldP.then((c: MongoClient) => c.close()).catch(() => {});
    }
  }
  const db = (await p).db(shelf.dbName);
  if (!indexed.has(key)) { await ensureUserIndexes(db); indexed.add(key); }
  return wrap(db);
}

export function dropShelfClient(shelfId: ObjectId) {
  const key = String(shelfId);
  const p = clients.get(key);
  clients.delete(key); indexed.delete(key);
  p?.then((c: MongoClient) => c.close()).catch(() => {});
}
