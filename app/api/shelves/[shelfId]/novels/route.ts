import { ObjectId } from "mongodb";
import { route, body, ApiError } from "@/server/lib/http";
import { shelfCtx } from "@/server/lib/shelf";
import { novelSchema } from "@/lib/schemas";
import { publicNovel } from "@/server/services/novels";

type P = { shelfId: string };

export const GET = route<P>(async (_req, { shelfId }) => {
  const { u } = await shelfCtx(shelfId);
  const [novels, progress] = await Promise.all([
    u.novels.find({}, { projection: { description: 0 } }).sort({ lastReadAt: -1, updatedAt: -1 }).limit(500).toArray(),
    u.progress.find({}).toArray(),
  ]);
  const pm = new Map(progress.map((p) => [String(p.novelId), p]));
  return {
    novels: novels.map((n) => {
      const p = pm.get(String(n._id));
      return { ...publicNovel(n), progress: p ? { chapterId: String(p.chapterId), chapterNumber: p.chapterNumber, paragraphOrder: p.paragraphOrder, scrollPercent: p.scrollPercent } : null };
    }),
  };
});

export const POST = route<P>(async (req, { shelfId }) => {
  const { u } = await shelfCtx(shelfId);
  const input = await body(req, novelSchema);
  const now = new Date();
  const doc = {
    _id: new ObjectId(), ...input, coverUrl: input.coverUrl || undefined,
    sourceSite: input.sourceUrl ? new URL(input.sourceUrl).hostname : undefined, chapterCount: 0, createdAt: now, updatedAt: now,
  };
  try {
    await u.novels.insertOne(doc);
  } catch (e: any) {
    if (e?.code === 11000) throw new ApiError(409, "Truyện với link này đã có trong tủ sách.");
    throw e;
  }
  return { novel: publicNovel(doc) };
});
