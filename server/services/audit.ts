import "server-only";
import type { ObjectId } from "mongodb";
import { adminDb } from "../db/admin";

/** Never pass passwords, API keys or connection strings in meta. */
export async function audit(action: string, userId: ObjectId | null, info?: { ip?: string; userAgent?: string }, meta?: Record<string, unknown>) {
  try {
    const { audit } = await adminDb();
    await audit.insertOne({ action, userId, ip: info?.ip, userAgent: info?.userAgent, meta, createdAt: new Date() });
  } catch (e) {
    console.error("[audit] failed", action, e);
  }
}
