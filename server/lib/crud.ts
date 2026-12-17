import "server-only";
import { ObjectId } from "mongodb";
import type { ZodType } from "zod";
import { route, body, oid, ApiError } from "./http";
import { shelfCtx } from "./shelf";
import type { UserDb } from "../db/userDb";

type Coll = "glossary" | "characters";
const pub = (d: any) => { const { _id, novelId, ...rest } = d; return { id: String(_id), ...rest }; };

/** List/create/bulk-upsert + update/delete handlers for simple per-novel collections. */
export function novelCrud<T extends Record<string, unknown>>(coll: Coll, schema: ZodType<T>, uniqueField: keyof T & string) {
  const c = (u: UserDb) => u[coll] as any;
  type P = { shelfId: string; novelId: string };
  type PI = P & { itemId: string };
  return {
    list: route<P>(async (_req, { shelfId, novelId }) => {
      const { u } = await shelfCtx(shelfId);
      const items = await c(u).find({ novelId: oid(novelId) }).sort({ [uniqueField]: 1 }).limit(5000).toArray();
      return { items: items.map(pub) };
    }),
    /** Body: one item, or { items: [...] } to upsert many (used when accepting AI suggestions). */
    create: route<P>(async (req, { shelfId, novelId }) => {
      const { u } = await shelfCtx(shelfId);
      const nid = oid(novelId);
      let raw: any;
      try { raw = await req.json(); } catch { throw new ApiError(400, "Body phải là JSON."); }
      const list: T[] = Array.isArray(raw?.items) ? raw.items.slice(0, 500).map((i: unknown) => schema.parse(i)) : [schema.parse(raw)];
      const now = new Date();
      await c(u).bulkWrite(list.map((item) => ({
        updateOne: { filter: { novelId: nid, [uniqueField]: item[uniqueField] }, update: { $set: { ...item, updatedAt: now }, $setOnInsert: { _id: new ObjectId(), novelId: nid, createdAt: now } }, upsert: true },
      })));
      return { ok: true, count: list.length };
    }),
    update: route<PI>(async (req, { shelfId, novelId, itemId }) => {
      const { u } = await shelfCtx(shelfId);
      const input = await body(req, (schema as any).partial());
      try {
        const d = await c(u).findOneAndUpdate({ _id: oid(itemId), novelId: oid(novelId) }, { $set: { ...(input as object), updatedAt: new Date() } }, { returnDocument: "after" });
        if (!d) throw new ApiError(404, "Không tìm thấy.");
        return { item: pub(d) };
      } catch (e: any) {
        if (e?.code === 11000) throw new ApiError(409, "Mục này đã tồn tại.");
        throw e;
      }
    }),
    remove: route<PI>(async (_req, { shelfId, novelId, itemId }) => {
      const { u } = await shelfCtx(shelfId);
      await c(u).deleteOne({ _id: oid(itemId), novelId: oid(novelId) });
      return { ok: true };
    }),
  };
}
