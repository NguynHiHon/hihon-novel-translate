import { ObjectId } from "mongodb";
import { route, body, oid, ApiError } from "@/server/lib/http";
import { shelfCtx } from "@/server/lib/shelf";
import { jobSchema } from "@/lib/schemas";
import { notify } from "@/server/services/notify";

type P = { shelfId: string; chapterId: string };

/** Latest job of the chapter: where translation stopped and the rolling summary so far. */
export const GET = route<P>(async (_req, { shelfId, chapterId }) => {
  const { u } = await shelfCtx(shelfId);
  const j = await u.jobs.find({ chapterId: oid(chapterId) }).sort({ createdAt: -1 }).limit(1).next();
  if (!j) return { job: null };
  return { job: { status: j.status, cursor: j.cursor ?? null, progress: j.progress, runningSummary: j.runningSummary ?? "", summaryUpTo: j.summaryUpTo ?? 0, draftOrders: j.draftOrders ?? [], updatedAt: j.updatedAt } };
});

/** The browser runs the translation; this records the job and (optionally) pushes "translation done". */
export const POST = route<P>(async (req, { shelfId, chapterId }) => {
  const { u, auth } = await shelfCtx(shelfId);
  const input = await body(req, jobSchema);
  const c = await u.chapters.findOne({ _id: oid(chapterId) });
  if (!c) throw new ApiError(404, "Không tìm thấy chương.");
  const now = new Date();
  const finished = input.status === "done" || input.status === "failed" || input.status === "partial";
  const running = await u.jobs.find({ chapterId: c._id, status: { $in: ["queued", "running", "paused"] } }).sort({ createdAt: -1 }).limit(1).next();
  const set = {
    status: input.status, progress: input.progress, cursor: input.cursor,
    ...(input.runningSummary !== undefined ? { runningSummary: input.runningSummary, summaryUpTo: input.summaryUpTo ?? 0 } : {}),
    ...(input.draftOrders !== undefined ? { draftOrders: input.draftOrders } : {}), ...(input.chunks ? { chunks: input.chunks, totalChunks: input.chunks.length } : {}), model: input.model, error: input.error, updatedAt: now,
    ...(input.apiKeyId && ObjectId.isValid(input.apiKeyId) ? { apiKeyId: new ObjectId(input.apiKeyId) } : {}),
    ...(input.status === "running" ? { startedAt: running?.startedAt ?? now } : {}),
    ...(finished ? { finishedAt: now } : {}),
  };
  if (running) await u.jobs.updateOne({ _id: running._id }, { $set: set });
  else await u.jobs.insertOne({ _id: new ObjectId(), novelId: c.novelId, chapterId: c._id, createdAt: now, ...set } as any);
  if (finished && input.notify) {
    const novel = await u.novels.findOne({ _id: c.novelId }, { projection: { title: 1 } });
    await notify(auth.userId, {
      type: "job_done",
      title: input.status === "done" ? "Dịch xong chương" : input.status === "partial" ? "Dịch xong phần lớn chương" : "Dịch chương bị lỗi",
      body: `${novel?.title ?? ""} - Chương ${c.number}${input.error ? `: ${input.error}` : ""}`,
      url: `/shelf/${shelfId}/novel/${String(c.novelId)}/chapter/${chapterId}`,
    });
  }
  return { ok: true };
});
