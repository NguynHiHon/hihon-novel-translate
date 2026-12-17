import "server-only";
import { MongoClient, type Db, type ObjectId } from "mongodb";
import { env } from "../env";
import type { Encrypted } from "../lib/crypto";

export type UserStatus = "pending" | "approved" | "rejected" | "locked";
export interface UserDoc {
  _id: ObjectId; email: string; passwordHash: string; displayName: string;
  role: "user" | "admin"; status: UserStatus;
  approvedBy?: ObjectId; approvedAt?: Date; lastLoginAt?: Date;
  settings: { targetLang: string; readMode: string; fontSize: number; keyStorage: "server" | "browser" };
  createdAt: Date; updatedAt: Date;
}
export interface SessionDoc {
  _id: ObjectId; userId: ObjectId; refreshTokenHash: string; prevRefreshTokenHash?: string; rotatedAt?: Date;
  ip: string; userAgent: string; deviceName: string;
  createdAt: Date; lastUsedAt: Date; expiresAt: Date; revokedAt: Date | null; revokeReason?: string;
}
export interface BookshelfDoc {
  _id: ObjectId; userId: ObjectId; name: string; mongoUriEnc: Encrypted; dbName: string;
  status: "ok" | "error"; lastCheckedAt?: Date; lastError?: string; createdAt: Date; updatedAt: Date;
}
export type KeyStatus = "active" | "rate_limited" | "invalid" | "disabled";
export interface ApiKeyDoc {
  _id: ObjectId; userId: ObjectId; provider: string; keyEnc: Encrypted; keyLast4: string; label: string;
  status: KeyStatus; priority: number; lastUsedAt?: Date; lastError?: string; lastErrorAt?: Date;
  cooldownUntil: Date | null; rateLimitHits: number; usageCount: number;
  primaryModel?: string; fallbackModel?: string; modelsCache?: { models: string[]; fetchedAt: Date };
  createdAt: Date; updatedAt: Date;
}
export interface AuditDoc { _id?: ObjectId; userId: ObjectId | null; action: string; ip?: string; userAgent?: string; meta?: Record<string, unknown>; createdAt: Date }
export interface NotificationDoc {
  _id?: ObjectId; userId: ObjectId; type: string; title: string; body: string; url?: string;
  readAt: Date | null; createdAt: Date;
}
/** One AI request made for a user (design §16). Never stores key values or the text sent/received. */
export interface AiLogDoc {
  _id?: ObjectId; userId: ObjectId; shelfId?: string; novelId?: string; chapterId?: string; chapterNumber?: number; jobId?: string;
  batch?: number; fromOrder?: number; toOrder?: number;
  purpose: "translate" | "review" | "retranslate" | "selected" | "summary" | "validate_key" | "suggest";
  provider: string; model: string; keyId?: string; keyLabel?: string;
  ok: boolean; status?: number; errorKind?: string; error?: string;
  latencyMs: number; firstTokenMs?: number; inputTokens?: number; outputTokens?: number; thoughtTokens?: number;
  paragraphsRequested?: number; paragraphsTranslated?: number;
  createdAt: Date;
}
export interface PushSubDoc {
  _id?: ObjectId; userId: ObjectId; sessionId?: ObjectId; endpoint: string; keys: { p256dh: string; auth: string };
  userAgent?: string; createdAt: Date;
}

// Reuse one client per warm serverless instance (and across hot reloads in dev).
const g = globalThis as unknown as { _adminMongo?: Promise<MongoClient>; _adminIndexes?: Promise<void> };

function client(): Promise<MongoClient> {
  if (!g._adminMongo) {
    g._adminMongo = new MongoClient(env.mongoUri, { maxPoolSize: 10, serverSelectionTimeoutMS: 8000, appName: "truyen-ai" })
      .connect()
      .catch((e) => { g._adminMongo = undefined; throw e; });
  }
  return g._adminMongo;
}

/** Local test DBs (FerretDB) lack TTL indexes; MONGO_NO_TTL=true strips them. Atlas supports them. */
export function ttl<T extends { expireAfterSeconds?: number; name?: string }>(spec: T): T {
  if (process.env.MONGO_NO_TTL !== "true") return spec;
  const { expireAfterSeconds, ...rest } = spec;
  void expireAfterSeconds;
  return rest as T;
}

async function ensureIndexes(db: Db) {
  await Promise.all([
    db.collection("users").createIndexes([{ key: { email: 1 }, unique: true }, { key: { status: 1, createdAt: -1 } }]),
    db.collection("sessions").createIndexes([
      { key: { userId: 1, revokedAt: 1, lastUsedAt: -1 } },
      { key: { refreshTokenHash: 1 }, unique: true },
      { key: { prevRefreshTokenHash: 1 }, sparse: true },
      ttl({ key: { expiresAt: 1 }, expireAfterSeconds: 0 }),
    ]),
    db.collection("bookshelves").createIndexes([{ key: { userId: 1 } }]),
    db.collection("api_keys").createIndexes([{ key: { userId: 1, provider: 1, status: 1, priority: 1 } }]),
    db.collection("audit_logs").createIndexes([
      { key: { userId: 1, createdAt: -1 } }, { key: { action: 1, createdAt: -1 } },
      ttl({ key: { createdAt: 1 }, expireAfterSeconds: 90 * 24 * 3600, name: "ttl_90d" }),
    ]),
    db.collection("notifications").createIndexes([
      { key: { userId: 1, createdAt: -1 } },
      ttl({ key: { createdAt: 1 }, expireAfterSeconds: 60 * 24 * 3600, name: "ttl_60d" }),
    ]),
    db.collection("push_subscriptions").createIndexes([{ key: { endpoint: 1 }, unique: true }, { key: { userId: 1 } }]),
    db.collection("ai_call_logs").createIndexes([
      { key: { userId: 1, createdAt: -1 } }, { key: { createdAt: -1 } },
      ttl({ key: { createdAt: 1 }, expireAfterSeconds: 90 * 24 * 3600, name: "ttl_90d" }),
    ]),
    db.collection("rate_limits").createIndexes([ttl({ key: { expiresAt: 1 }, expireAfterSeconds: 0 })]),
  ]);
}

export async function adminDb() {
  const db = (await client()).db(env.mongoDb);
  if (!g._adminIndexes) g._adminIndexes = ensureIndexes(db).catch((e) => { g._adminIndexes = undefined; throw e; });
  await g._adminIndexes;
  return {
    db,
    users: db.collection<UserDoc>("users"),
    sessions: db.collection<SessionDoc>("sessions"),
    bookshelves: db.collection<BookshelfDoc>("bookshelves"),
    apiKeys: db.collection<ApiKeyDoc>("api_keys"),
    audit: db.collection<AuditDoc>("audit_logs"),
    notifications: db.collection<NotificationDoc>("notifications"),
    pushSubs: db.collection<PushSubDoc>("push_subscriptions"),
    aiLogs: db.collection<AiLogDoc>("ai_call_logs"),
    rateLimits: db.collection<{ _id: string; count: number; expiresAt: Date }>("rate_limits"),
  };
}
