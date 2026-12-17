import { route, body, oid } from "@/server/lib/http";
import { shelfCtx } from "@/server/lib/shelf";
import { progressSchema } from "@/lib/schemas";

type P = { shelfId: string; novelId: string };

export const GET = route<P>(async (_req, { shelfId, novelId }) => {
  const { u } = await shelfCtx(shelfId);
  const p = await u.progress.findOne({ novelId: oid(novelId) });
  return { progress: p ? { chapterId: String(p.chapterId), chapterNumber: p.chapterNumber, paragraphOrder: p.paragraphOrder, scrollPercent: p.scrollPercent, updatedAt: p.updatedAt } : null };
});

/** Reading position by paragraph, synced across devices. */
export const PUT = route<P>(async (req, { shelfId, novelId }) => {
  const { u } = await shelfCtx(shelfId);
  const nid = oid(novelId);
  const input = await body(req, progressSchema);
  const now = new Date();
  await u.progress.updateOne({ novelId: nid }, { $set: { ...input, chapterId: oid(input.chapterId), updatedAt: now } }, { upsert: true });
  await u.novels.updateOne({ _id: nid }, { $set: { lastReadAt: now } });
  return { ok: true };
});
