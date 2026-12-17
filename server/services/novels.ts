import "server-only";
import { ObjectId, type AnyBulkWriteOperation } from "mongodb";
import type { UserDb, ChapterDoc, ParagraphDoc, NovelDoc } from "../db/userDb";
import { ApiError } from "../lib/http";

/** Splits pasted text into paragraphs (blank line or single newline). */
export function splitParagraphs(text: string): string[] {
  const normalized = text.replace(/\r\n?/g, "\n");
  const byBlank = normalized.split(/\n\s*\n/);
  const parts = byBlank.length > 1 ? byBlank : normalized.split(/\n/);
  return parts.map((p) => p.replace(/^[\s　]+|[\s　]+$/g, "").replace(/\n+/g, " ")).filter(Boolean);
}

export function publicNovel(n: NovelDoc) {
  const { _id, ...rest } = n;
  return { id: String(_id), ...rest };
}

export function publicChapter(c: ChapterDoc) {
  return {
    id: String(c._id), novelId: String(c.novelId), number: c.number, title: c.title, translatedTitle: c.translatedTitle,
    sourceUrl: c.sourceUrl, nextUrl: c.nextUrl, prevUrl: c.prevUrl, detectedLanguage: c.detectedLanguage,
    paragraphCount: c.paragraphCount, translatedCount: c.translatedCount ?? 0, reviewCount: c.reviewCount ?? 0, status: c.status, translatedAt: c.translatedAt, model: c.model, updatedAt: c.updatedAt,
  };
}

export function publicParagraph(p: ParagraphDoc) {
  return { id: String(p._id), order: p.order, original: p.original, aiTranslation: p.aiTranslation, edited: p.edited, version: p.version, qaOk: !!p.qaOk };
}

export async function getNovel(u: UserDb, novelId: ObjectId) {
  const n = await u.novels.findOne({ _id: novelId });
  if (!n) throw new ApiError(404, "Không tìm thấy truyện.");
  return n;
}

/** Creates a chapter and its paragraphs. Number defaults to last + 1. */
export async function createChapter(u: UserDb, novelId: ObjectId, data: {
  number?: number; title: string; paragraphs: string[]; sourceUrl?: string; nextUrl?: string; prevUrl?: string; detectedLanguage?: string;
}) {
  if (!data.paragraphs.length) throw new ApiError(422, "Không tìm thấy nội dung chương.");
  if (data.paragraphs.length > 5000) throw new ApiError(422, "Chương quá dài (hơn 5000 đoạn).");
  if (data.sourceUrl) {
    const existing = await u.chapters.findOne({ novelId, sourceUrl: data.sourceUrl });
    if (existing) return { chapter: existing, created: false };
  }
  let number = data.number;
  if (number === undefined) {
    const last = await u.chapters.find({ novelId }).sort({ number: -1 }).limit(1).next();
    number = (last?.number ?? 0) + 1;
  }
  const now = new Date();
  const chapter: ChapterDoc = {
    _id: new ObjectId(), novelId, number, title: data.title.slice(0, 300), sourceUrl: data.sourceUrl, nextUrl: data.nextUrl || undefined,
    prevUrl: data.prevUrl || undefined, detectedLanguage: data.detectedLanguage,
    paragraphCount: data.paragraphs.length, translatedCount: 0, status: "raw", createdAt: now, updatedAt: now,
  };
  try {
    await u.chapters.insertOne(chapter);
  } catch (e: any) {
    if (e?.code === 11000) throw new ApiError(409, `Chương số ${number} đã tồn tại.`);
    throw e;
  }
  const ops: AnyBulkWriteOperation<ParagraphDoc>[] = data.paragraphs.map((text, order) => ({
    insertOne: { document: { _id: new ObjectId(), novelId, chapterId: chapter._id, order, original: text.slice(0, 20_000), aiTranslation: "", edited: null, editedAt: null, version: 0, createdAt: now, updatedAt: now } },
  }));
  await u.paragraphs.bulkWrite(ops, { ordered: false });
  await u.novels.updateOne({ _id: novelId }, { $inc: { chapterCount: 1 }, $set: { updatedAt: now } });
  return { chapter, created: true };
}

export async function deleteChapter(u: UserDb, chapter: ChapterDoc) {
  await Promise.all([
    u.paragraphs.deleteMany({ chapterId: chapter._id }),
    u.revisions.deleteMany({ chapterId: chapter._id }),
    u.summaries.deleteMany({ novelId: chapter.novelId, chapterNumber: chapter.number }),
    u.jobs.deleteMany({ chapterId: chapter._id }),
  ]);
  await u.chapters.deleteOne({ _id: chapter._id });
  await u.novels.updateOne({ _id: chapter.novelId }, { $inc: { chapterCount: -1 }, $set: { updatedAt: new Date() } });
}
