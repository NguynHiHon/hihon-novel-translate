import { route, body, oid, ApiError } from "@/server/lib/http";
import { shelfCtx } from "@/server/lib/shelf";
import { translationSaveSchema } from "@/lib/schemas";
import { publicChapter } from "@/server/services/novels";
import { updateReviewCount } from "@/server/services/qa";

type P = { shelfId: string; chapterId: string };

/**
 * Saves AI output by paragraph order (bulkWrite). Called in batches while streaming, so a crash keeps progress.
 * The previous AI text is kept in paragraph_revisions when it gets overwritten by a re-translation.
 */
export const PUT = route<P>(async (req, { shelfId, chapterId }) => {
  const { u } = await shelfCtx(shelfId);
  const cid = oid(chapterId);
  const input = await body(req, translationSaveSchema);
  const c = await u.chapters.findOne({ _id: cid });
  if (!c) throw new ApiError(404, "Không tìm thấy chương.");
  const now = new Date();
  if (input.paragraphs.length) {
    const orders = input.paragraphs.map((p) => p.order);
    const existing = await u.paragraphs.find({ chapterId: cid, order: { $in: orders }, aiTranslation: { $ne: "" } }, { projection: { _id: 1, aiTranslation: 1, version: 1 } }).toArray();
    if (existing.length) {
      await u.revisions.insertMany(existing.map((p) => ({ paragraphId: p._id, chapterId: cid, text: p.aiTranslation, source: "ai" as const, version: p.version, createdAt: now })));
    }
    await u.paragraphs.bulkWrite(input.paragraphs.map((p) => ({
      updateOne: { filter: { chapterId: cid, order: p.order }, update: { $set: { aiTranslation: p.aiTranslation, updatedAt: now }, $unset: { qaOk: "" } } },
    })), { ordered: false });
  }
  const translatedCount = await u.paragraphs.countDocuments({ chapterId: cid, aiTranslation: { $ne: "" } });
  const edited = await u.paragraphs.countDocuments({ chapterId: cid, edited: { $ne: null } });
  const status = input.done || translatedCount >= c.paragraphCount ? (edited ? "edited" : "translated") : "translating";
  const updated = await u.chapters.findOneAndUpdate({ _id: cid }, {
    $set: { translatedCount, status, model: input.model, updatedAt: now, ...(input.translatedTitle ? { translatedTitle: input.translatedTitle } : {}), ...(status !== "translating" ? { translatedAt: now } : {}) },
  }, { returnDocument: "after" });
  // Final save of a run (or of a batch): recount paragraphs needing review.
  if (input.done || input.paragraphs.length === 0) updated!.reviewCount = await updateReviewCount(u, cid);
  return { chapter: publicChapter(updated!) };
});
