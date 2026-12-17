import { ObjectId } from "mongodb";
import { z } from "zod";
import { route, body, oid } from "@/server/lib/http";
import { shelfCtx } from "@/server/lib/shelf";
import { summarySchema } from "@/lib/schemas";

type P = { shelfId: string; novelId: string };
const pub = (s: any) => ({ id: String(s._id), chapterNumber: s.chapterNumber, chapterId: s.chapterId ? String(s.chapterId) : undefined, content: s.content, source: s.source, status: s.status, history: s.history ?? [], updatedAt: s.updatedAt });

export const GET = route<P>(async (req, { shelfId, novelId }) => {
  const { u } = await shelfCtx(shelfId);
  const all = req.nextUrl.searchParams.get("all") === "1";
  const list = await u.summaries.find({ novelId: oid(novelId), ...(all ? {} : { status: "active" }) }).sort({ chapterNumber: 1 }).toArray();
  return { summaries: list.map(pub) };
});

/** Create or replace the summary of a chapter. The previous content is pushed to history. */
export const PUT = route<P>(async (req, { shelfId, novelId }) => {
  const { u } = await shelfCtx(shelfId);
  const nid = oid(novelId);
  const input = await body(req, summarySchema);
  const now = new Date();
  const cur = await u.summaries.findOne({ novelId: nid, chapterNumber: input.chapterNumber });
  const history = cur ? [...(cur.history ?? []), { content: cur.content, source: cur.source, at: cur.updatedAt }].slice(-10) : [];
  const s = await u.summaries.findOneAndUpdate({ novelId: nid, chapterNumber: input.chapterNumber }, {
    $set: { content: input.content, source: input.source, status: "active", history, updatedAt: now, ...(input.chapterId ? { chapterId: oid(input.chapterId) } : {}) },
    $setOnInsert: { _id: new ObjectId(), createdAt: now },
  }, { upsert: true, returnDocument: "after" });
  return { summary: pub(s) };
});

/** Soft delete (status=deleted) so it is no longer fed to the AI but can be restored. */
export const DELETE = route<P>(async (req, { shelfId, novelId }) => {
  const { u } = await shelfCtx(shelfId);
  const { chapterNumber, restore } = await body(req, z.object({ chapterNumber: z.number().int(), restore: z.boolean().optional() }));
  await u.summaries.updateOne({ novelId: oid(novelId), chapterNumber }, { $set: { status: restore ? "active" : "deleted", updatedAt: new Date() } });
  return { ok: true };
});
