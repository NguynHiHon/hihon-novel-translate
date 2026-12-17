import { route, body, oid, ApiError } from "@/server/lib/http";
import { shelfCtx } from "@/server/lib/shelf";
import { paragraphEditSchema } from "@/lib/schemas";
import { publicParagraph } from "@/server/services/novels";
import { updateReviewCount } from "@/server/services/qa";

type P = { shelfId: string; paragraphId: string };

/** Edit one paragraph with optimistic locking (version). Old text goes to paragraph_revisions. */
export const PATCH = route<P>(async (req, { shelfId, paragraphId }) => {
  const { u } = await shelfCtx(shelfId);
  const pid = oid(paragraphId);
  const { edited, version, qaOk } = await body(req, paragraphEditSchema);
  const cur = await u.paragraphs.findOne({ _id: pid });
  if (!cur) throw new ApiError(404, "Không tìm thấy đoạn.");
  if (edited === undefined) {
    // "Bỏ qua cảnh báo" from the review panel: no new version, no revision.
    const p = await u.paragraphs.findOneAndUpdate({ _id: pid }, { $set: { qaOk: !!qaOk } }, { returnDocument: "after" });
    await updateReviewCount(u, cur.chapterId);
    return { paragraph: publicParagraph(p!) };
  }
  if (cur.version !== version) throw new ApiError(409, "Đoạn này vừa được sửa ở thiết bị khác. Tải lại để xem bản mới.", "version_conflict");
  const now = new Date();
  const prevText = cur.edited ?? cur.aiTranslation;
  const updated = await u.paragraphs.findOneAndUpdate({ _id: pid, version },
    { $set: { edited, editedAt: edited === null ? null : now, updatedAt: now }, $inc: { version: 1 } }, { returnDocument: "after" });
  if (!updated) throw new ApiError(409, "Đoạn này vừa được sửa ở thiết bị khác.", "version_conflict");
  if (prevText) await u.revisions.insertOne({ paragraphId: pid, chapterId: cur.chapterId, text: prevText, source: cur.edited !== null ? "user" : "ai", version: cur.version, createdAt: now });
  // Keep at most 20 revisions per paragraph so the free Atlas tier does not fill up.
  const old = await u.revisions.find({ paragraphId: pid }, { projection: { _id: 1 } }).sort({ version: -1, createdAt: -1 }).skip(20).toArray();
  if (old.length) await u.revisions.deleteMany({ _id: { $in: old.map((o) => o._id!) } });
  if (edited !== null) await u.chapters.updateOne({ _id: cur.chapterId, status: "translated" }, { $set: { status: "edited", updatedAt: now } });
  await updateReviewCount(u, cur.chapterId);
  return { paragraph: publicParagraph(updated) };
});
