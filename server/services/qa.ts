import "server-only";
import type { ObjectId } from "mongodb";
import type { UserDb } from "../db/userDb";
import { checkParagraph } from "@/lib/ai/qa";

/** Counts paragraphs of a translated chapter that need review and stores it on the chapter (badge in lists). */
export async function updateReviewCount(u: UserDb, chapterId: ObjectId) {
  const paras = await u.paragraphs.find({ chapterId }, { projection: { order: 1, original: 1, aiTranslation: 1, edited: 1, qaOk: 1 } }).toArray();
  // Untranslated paragraphs after the last translated one are not reached yet (batch mode), not missed.
  const lastDone = paras.reduce((m, p) => (p.aiTranslation || p.edited ? Math.max(m, p.order) : m), -1);
  const reviewCount = paras.filter((p) => !p.qaOk && (p.aiTranslation || p.edited || p.order < lastDone) && checkParagraph(p.original, p.edited ?? p.aiTranslation).length).length;
  await u.chapters.updateOne({ _id: chapterId }, { $set: { reviewCount } });
  return reviewCount;
}
