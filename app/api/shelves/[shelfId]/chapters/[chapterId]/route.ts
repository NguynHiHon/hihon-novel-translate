import { z } from "zod";
import { route, body, oid, ApiError } from "@/server/lib/http";
import { shelfCtx } from "@/server/lib/shelf";
import { deleteChapter, publicChapter, publicParagraph } from "@/server/services/novels";

type P = { shelfId: string; chapterId: string };

/** Chapter with all paragraphs + ids of neighbours (for instant prev/next). */
export const GET = route<P>(async (_req, { shelfId, chapterId }) => {
  const { u } = await shelfCtx(shelfId);
  const c = await u.chapters.findOne({ _id: oid(chapterId) });
  if (!c) throw new ApiError(404, "Không tìm thấy chương.");
  const [paragraphs, prev, next] = await Promise.all([
    u.paragraphs.find({ chapterId: c._id }).sort({ order: 1 }).toArray(),
    u.chapters.find({ novelId: c.novelId, number: { $lt: c.number } }, { projection: { _id: 1, number: 1, title: 1 } }).sort({ number: -1 }).limit(1).next(),
    u.chapters.find({ novelId: c.novelId, number: { $gt: c.number } }, { projection: { _id: 1, number: 1, title: 1, status: 1 } }).sort({ number: 1 }).limit(1).next(),
  ]);
  return {
    chapter: publicChapter(c),
    paragraphs: paragraphs.map(publicParagraph),
    prev: prev ? { id: String(prev._id), number: prev.number, title: prev.title } : null,
    next: next ? { id: String(next._id), number: next.number, title: next.title, status: next.status } : null,
  };
});

export const PATCH = route<P>(async (req, { shelfId, chapterId }) => {
  const { u } = await shelfCtx(shelfId);
  const input = await body(req, z.object({ title: z.string().max(300).optional(), translatedTitle: z.string().max(300).optional(), number: z.number().int().min(0).optional() }));
  const c = await u.chapters.findOneAndUpdate({ _id: oid(chapterId) }, { $set: { ...input, updatedAt: new Date() } }, { returnDocument: "after" });
  if (!c) throw new ApiError(404, "Không tìm thấy chương.");
  return { chapter: publicChapter(c) };
});

export const DELETE = route<P>(async (_req, { shelfId, chapterId }) => {
  const { u } = await shelfCtx(shelfId);
  const c = await u.chapters.findOne({ _id: oid(chapterId) });
  if (c) await deleteChapter(u, c);
  return { ok: true };
});
