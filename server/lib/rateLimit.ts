import "server-only";
import { adminDb } from "../db/admin";
import { ApiError } from "./http";

/**
 * Fixed-window limiter stored in Mongo, so it works across serverless instances.
 * key example: `login:ip:1.2.3.4`.
 */
export async function rateLimit(key: string, max: number, windowSec: number, message?: string) {
  const { rateLimits } = await adminDb();
  const bucket = Math.floor(Date.now() / 1000 / windowSec);
  const id = `${key}:${bucket}`;
  const doc = await rateLimits.findOneAndUpdate(
    { _id: id },
    { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date((bucket + 1) * windowSec * 1000 + 60_000) } },
    { upsert: true, returnDocument: "after" },
  );
  if ((doc?.count ?? 0) > max) throw new ApiError(429, message || "Bạn thao tác quá nhanh, vui lòng thử lại sau ít phút.", "rate_limited");
}
