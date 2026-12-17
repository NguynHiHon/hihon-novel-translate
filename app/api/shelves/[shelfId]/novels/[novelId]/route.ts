import { route, body, oid } from "@/server/lib/http";
import { shelfCtx } from "@/server/lib/shelf";
import { novelUpdateSchema } from "@/lib/schemas";
import { getNovel, publicNovel } from "@/server/services/novels";

type P = { shelfId: string; novelId: string };

export const GET = route<P>(async (_req, { shelfId, novelId }) => {
  const { u } = await shelfCtx(shelfId);
  const id = oid(novelId);
  const [n, p] = await Promise.all([getNovel(u, id), u.progress.findOne({ novelId: id })]);
  return { novel: { ...publicNovel(n), progress: p ? { chapterId: String(p.chapterId), chapterNumber: p.chapterNumber, paragraphOrder: p.paragraphOrder, scrollPercent: p.scrollPercent } : null } };
});

export const PATCH = route<P>(async (req, { shelfId, novelId }) => {
  const { u } = await shelfCtx(shelfId);
  const input = await body(req, novelUpdateSchema);
  const $set: Record<string, unknown> = { updatedAt: new Date() };
  for (const [k, v] of Object.entries(input)) if (v !== undefined) $set[k] = v;
  const n = await u.novels.findOneAndUpdate({ _id: oid(novelId) }, { $set }, { returnDocument: "after" });
  return { novel: n ? publicNovel(n) : null };
});

export const DELETE = route<P>(async (_req, { shelfId, novelId }) => {
  const { u } = await shelfCtx(shelfId);
  const id = oid(novelId);
  const chapterIds = (await u.chapters.find({ novelId: id }, { projection: { _id: 1 } }).toArray()).map((c) => c._id);
  await Promise.all([
    u.paragraphs.deleteMany({ novelId: id }), u.revisions.deleteMany({ chapterId: { $in: chapterIds } }),
    u.chapters.deleteMany({ novelId: id }), u.glossary.deleteMany({ novelId: id }), u.characters.deleteMany({ novelId: id }),
    u.summaries.deleteMany({ novelId: id }), u.progress.deleteMany({ novelId: id }), u.jobs.deleteMany({ novelId: id }),
  ]);
  await u.novels.deleteOne({ _id: id });
  return { ok: true };
});
