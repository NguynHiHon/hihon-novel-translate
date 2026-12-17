import { z } from "zod";
import { route, body, oid, clientInfo, ApiError } from "@/server/lib/http";
import { getAuth } from "@/server/services/auth";
import { adminDb } from "@/server/db/admin";
import { userDb, dropShelfClient } from "@/server/db/userDb";
import { audit } from "@/server/services/audit";

type P = { shelfId: string };

/** Health check of the shelf connection. */
export const GET = route<P>(async (_req, { shelfId }) => {
  const a = await getAuth();
  const id = oid(shelfId);
  const u = await userDb(a.userId, id);
  await u.db.command({ ping: 1 });
  const { bookshelves } = await adminDb();
  await bookshelves.updateOne({ _id: id }, { $set: { status: "ok", lastCheckedAt: new Date() }, $unset: { lastError: "" } });
  const stats = await u.db.command({ dbStats: 1, scale: 1024 * 1024 }).catch(() => null);
  return { ok: true, sizeMb: stats ? Math.round((stats.dataSize + stats.indexSize) * 10) / 10 : null };
});

export const PATCH = route<P>(async (req, { shelfId }) => {
  const a = await getAuth();
  const { name } = await body(req, z.object({ name: z.string().trim().min(1).max(60) }));
  const { bookshelves } = await adminDb();
  const r = await bookshelves.updateOne({ _id: oid(shelfId), userId: a.userId }, { $set: { name, updatedAt: new Date() } });
  if (!r.matchedCount) throw new ApiError(404, "Không tìm thấy tủ sách.");
  return { ok: true };
});

/** Only forgets the connection; the user's own database is never deleted. */
export const DELETE = route<P>(async (req, { shelfId }) => {
  const a = await getAuth();
  const id = oid(shelfId);
  const { bookshelves } = await adminDb();
  await bookshelves.deleteOne({ _id: id, userId: a.userId });
  dropShelfClient(id);
  await audit("remove_bookshelf", a.userId, clientInfo(req), { shelfId });
  return { ok: true };
});
