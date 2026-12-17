import { ObjectId } from "mongodb";
import { route, body, ApiError } from "@/server/lib/http";
import { getAuth } from "@/server/services/auth";
import { rateLimit } from "@/server/lib/rateLimit";
import { adminDb } from "@/server/db/admin";
import { aiLogBatchSchema, AI_PURPOSES } from "@/lib/schemas";
import { queryAiLogs } from "@/server/services/aiLogs";

/** The browser calls the AI directly, then reports each call here (no key, no text). */
export const POST = route(async (req) => {
  const a = await getAuth();
  await rateLimit(`ailog:${a.userId}`, 120, 60);
  const { entries } = await body(req, aiLogBatchSchema);
  const { aiLogs } = await adminDb();
  const now = Date.now();
  await aiLogs.insertMany(entries.map((e, i) => ({ ...e, error: e.error?.replace(/(AIza|sk-)[\w-]{8,}/g, "[key]"), userId: a.userId, createdAt: new Date(now - (entries.length - 1 - i)) })));
  return { ok: true };
});

/** Stats + entries. Users see their own; admin may pass ?user=all or a user id. */
export const GET = route(async (req) => {
  const a = await getAuth();
  const sp = req.nextUrl.searchParams;
  let userId: ObjectId | null = a.userId;
  const u = sp.get("user");
  if (u && u !== "me") {
    if (a.role !== "admin") throw new ApiError(403, "Chỉ admin xem được nhật ký người khác.");
    userId = u === "all" ? null : ObjectId.isValid(u) ? new ObjectId(u) : a.userId;
  }
  const purpose = sp.get("purpose") ?? undefined;
  const okp = sp.get("ok");
  return queryAiLogs({
    userId, days: Math.min(90, Math.max(1, Number(sp.get("days")) || 7)),
    purpose: purpose && (AI_PURPOSES as readonly string[]).includes(purpose) ? purpose : undefined,
    ok: okp === "1" ? true : okp === "0" ? false : undefined,
    model: sp.get("model")?.slice(0, 120) || undefined, chapterId: sp.get("chapter")?.slice(0, 40) || undefined,
    page: Math.max(0, Math.min(200, Number(sp.get("page")) || 0)),
  });
});
