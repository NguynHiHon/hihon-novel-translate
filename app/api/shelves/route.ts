import { ObjectId } from "mongodb";
import { route, body, clientInfo, ApiError } from "@/server/lib/http";
import { getAuth } from "@/server/services/auth";
import { adminDb } from "@/server/db/admin";
import { openClient, ensureUserIndexes } from "@/server/db/userDb";
import { bookshelfCreateSchema } from "@/lib/schemas";
import { encrypt } from "@/server/lib/crypto";
import { audit } from "@/server/services/audit";
import { rateLimit } from "@/server/lib/rateLimit";
import { env } from "@/server/env";

export const GET = route(async () => {
  const a = await getAuth();
  const { bookshelves } = await adminDb();
  const list = await bookshelves.find({ userId: a.userId }, { projection: { mongoUriEnc: 0 } }).sort({ createdAt: 1 }).toArray();
  return { shelves: list.map((s) => ({ id: String(s._id), name: s.name, dbName: s.dbName, status: s.status, lastError: s.lastError, lastCheckedAt: s.lastCheckedAt })) };
});

export const POST = route(async (req) => {
  const a = await getAuth();
  await rateLimit(`shelf:${a.userId}`, 10, 3600);
  const input = await body(req, bookshelfCreateSchema);
  // Clear, predictable database names in Atlas: HiHonNovel_Data_TuChinh
  const slug = input.name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D")
    .split(/[^A-Za-z0-9]+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join("") || "Main";
  const dbName = input.dbName || `${env.dbPrefix}_Data_${slug}`.slice(0, 38);
  const { bookshelves } = await adminDb();
  if ((await bookshelves.countDocuments({ userId: a.userId })) >= 5) throw new ApiError(400, "Tối đa 5 tủ sách.");
  // Test the connection and create indexes before saving.
  let client;
  try {
    client = await openClient(input.mongoUri);
    const db = client.db(dbName);
    await db.command({ ping: 1 });
    await ensureUserIndexes(db);
  } catch (e: any) {
    if (e instanceof ApiError) throw e;
    const msg = String(e?.message ?? "");
    const hint = /auth/i.test(msg) ? "Sai tên đăng nhập hoặc mật khẩu database." : /timed out|ENOTFOUND|selection/i.test(msg) ? "Không tới được cluster. Vào Atlas > Network Access, thêm 0.0.0.0/0." : "Kiểm tra lại connection string.";
    throw new ApiError(400, `Không kết nối được MongoDB. ${hint}`);
  } finally {
    await client?.close().catch(() => {});
  }
  const now = new Date();
  const doc = { _id: new ObjectId(), userId: a.userId, name: input.name, dbName: dbName, mongoUriEnc: encrypt(input.mongoUri), status: "ok" as const, lastCheckedAt: now, createdAt: now, updatedAt: now };
  await bookshelves.insertOne(doc);
  await audit("add_bookshelf", a.userId, clientInfo(req), { shelfId: String(doc._id) });
  return { shelf: { id: String(doc._id), name: doc.name, dbName: doc.dbName, status: doc.status } };
});
