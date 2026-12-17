"use client";
import { api, shelfApi } from "@/lib/api";
import { KeyPool, type PoolKey } from "./keyPool";
import { AiError, streamText, completeText, type StreamMeta } from "./stream";
import { logAi, flushAiLogs } from "./log";
import { checkParagraph } from "./qa";
import { buildSystemPrompt, buildUserPrompt, parseMarked, buildSummaryPrompt, type TranslateContext } from "./prompt";

export interface ParagraphLite { id: string; order: number; original: string; aiTranslation: string; edited: string | null; version: number }
export interface ChapterLite { id: string; novelId: string; number: number; title: string; translatedTitle?: string }

export interface TranslateEvents {
  /** Called for every streamed update. `partial` = paragraph is still being written. */
  onParagraph?: (order: number, text: string, partial: boolean) => void;
  onTitle?: (title: string) => void;
  onStatus?: (msg: string) => void;
  onProgress?: (done: number, total: number) => void;
}

export interface TranslateOptions extends TranslateEvents {
  shelfId: string; chapter: ChapterLite; paragraphs: ParagraphLite[];
  /** Re-translate everything, not only empty paragraphs. */
  force?: boolean; signal?: AbortSignal;
  /** Generate a summary + suggestions at the end. */
  summarize?: boolean;
  /** Paragraphs per batch (default 10, always capped at ~3000 characters). */
  batchSize?: number;
  /** Stop after this many batches (manual mode = 1, the user presses "Dịch tiếp" for more). Unset = whole chapter. */
  maxBatches?: number;
  /** Keep the rolling chapter summary up to date (false when re-translating a few chosen paragraphs). Default true. */
  rolling?: boolean;
  /** Prefer a fast Flash-Lite model when the key has one ("Tốc độ"). Default false ("Chất lượng"). */
  speedFirst?: boolean;
  /** Re-translate drafts: never fall back to a Lite model. */
  strictQuality?: boolean;
  /** Live view of batches, current request, call counters and recent events. */
  onLive?: (s: LiveState) => void;
}

export interface Suggestions {
  characters: { originalName: string; translatedName: string; gender: string; pronouns?: { self: string; others: string }; description?: string }[];
  glossary: { term: string; translation: string; type?: string }[];
}

const MAX_CHARS_PER_CHUNK = 3000;
const DEFAULT_BATCH = 10;

function chunk(paras: ParagraphLite[], batchSize = DEFAULT_BATCH) {
  const MAX_PARAS_PER_CHUNK = Math.max(1, Math.min(60, Math.round(batchSize)));
  const out: ParagraphLite[][] = [];
  let cur: ParagraphLite[] = [];
  let size = 0;
  for (const p of paras) {
    if (cur.length && (size + p.original.length > MAX_CHARS_PER_CHUNK || cur.length >= MAX_PARAS_PER_CHUNK)) { out.push(cur); cur = []; size = 0; }
    cur.push(p); size += p.original.length;
  }
  if (cur.length) out.push(cur);
  return out;
}

const sleep = (ms: number, signal?: AbortSignal) => new Promise<void>((res, rej) => {
  const t = setTimeout(res, ms);
  signal?.addEventListener("abort", () => { clearTimeout(t); rej(new AiError("aborted", "Đã dừng")); }, { once: true });
});

/** Every model of every key is overloaded right now: skip this chunk and come back later. */
class OverloadedError extends Error {}

export class NoKeyError extends Error {
  constructor(public retryAt: number | null, overloaded = false) {
    super(overloaded && !retryAt ? "Tất cả model AI đang quá tải (lỗi 503 phía Google). Phần đã dịch vẫn được lưu, bấm dịch lại sau vài phút để làm tiếp." : retryAt ? `Tất cả key đang bị giới hạn hoặc model đang quá tải. Key sớm nhất dùng lại lúc ${new Date(retryAt).toLocaleTimeString("vi-VN")}.` : "Chưa có API key dùng được. Thêm key trong Cài đặt.");
  }
}

export type ChunkState = { index: number; fromOrder: number; toOrder: number; status: "pending" | "running" | "done" | "skipped" | "failed"; attempts: number; model?: string; keyId?: string; lastError?: string; finishedAt?: string };

/** What the reader shows while translating: every batch, the current request, call counters, recent events. */
export interface LiveState {
  batches: ChunkState[];
  current?: {
    phase: "translate" | "review" | "retranslate" | "selected" | "summary" | "waiting"; batch?: number; fromOrder?: number; toOrder?: number;
    model?: string; keyLabel?: string; attempt?: number; startedAt: number; waitUntil?: number;
    /** connecting: request sent, nothing back yet. thinking: model reasoning. writing: text arriving. */
    stage?: "connecting" | "thinking" | "writing"; receivedChars?: number; firstTokenMs?: number;
    /** Running on a fallback model; `preferred` is the one that was too slow/overloaded. */
    fallback?: boolean; preferred?: string;
  };
  calls: { total: number; ok: number; failed: number; inputTokens: number; outputTokens: number };
  events: { at: number; level: "info" | "warn" | "error"; msg: string }[];
}

export interface TranslateResult {
  suggestions?: Suggestions; usedModel?: string;
  /** Paragraphs still untranslated after this run. */
  remaining?: number;
}

export interface JobState { status: string; cursor: number | null; runningSummary: string; summaryUpTo: number; draftOrders?: number[] }

/** Issues worth one automatic retry. "too short/long" are only flagged for the reader to check. */
const HARD_ISSUES = new Set(["untranslated", "same_as_source", "leftover_marker"]);
const MAX_REVIEW_CALLS = 2;

/**
 * Translates a chapter in the browser with streaming, batch by batch from the cursor (design §3.2, §8.3, §14).
 * Each batch is saved right away; every AI request is logged (design §16).
 */
export async function translateChapter(o: TranslateOptions): Promise<TranslateResult> {
  const base = shelfApi(o.shelfId);
  const todo = o.force ? o.paragraphs : o.paragraphs.filter((p) => !p.aiTranslation);
  const total = o.paragraphs.length;
  let done = total - todo.length;
  o.onProgress?.(done, total);
  if (!todo.length) return { remaining: 0 };

  const live: LiveState = { batches: [], calls: { total: 0, ok: 0, failed: 0, inputTokens: 0, outputTokens: 0 }, events: [] };
  const emit = () => o.onLive?.({ ...live, batches: live.batches.map((b) => ({ ...b })), events: live.events.slice(-30) });
  const event = (msg: string, level: "info" | "warn" | "error" = "info") => { live.events.push({ at: Date.now(), level, msg }); if (live.events.length > 60) live.events.shift(); o.onStatus?.(msg); emit(); };

  event("Đang chuẩn bị ngữ cảnh (tóm tắt, nhân vật, thuật ngữ)…");
  const jobUrl = `${base}/chapters/${o.chapter.id}/job`;
  const [ctx, pool, last] = await Promise.all([
    api<TranslateContext>(`${base}/novels/${o.chapter.novelId}/context?chapter=${o.chapter.number}`, { signal: o.signal }),
    KeyPool.load({ speedFirst: o.speedFirst, strictQuality: o.strictQuality }),
    api<{ job: JobState | null }>(jobUrl, { signal: o.signal }).catch(() => ({ job: null })),
  ]);
  const system = buildSystemPrompt(ctx);
  // Rolling summary of this chapter so far: sent with every batch so the AI knows the plot,
  // who is speaking and how they address each other.
  const rollingOn = o.rolling !== false;
  const fresh = o.force && rollingOn;
  let chapterSoFar = !fresh && last.job?.runningSummary ? last.job.runningSummary : "";
  let summaryUpTo = chapterSoFar ? last.job!.summaryUpTo : 0;
  // Paragraphs written by a Lite fallback in quality mode ("bản nháp"), carried over between runs.
  const drafts = new Set<number>(o.force && rollingOn ? [] : last.job?.draftOrders ?? []);
  const summaryFields = () => ({ ...(rollingOn ? { runningSummary: chapterSoFar, summaryUpTo } : {}), draftOrders: [...drafts].sort((a, b) => a - b) });

  const results = new Map<number, string>();
  /** Paragraphs the provider refuses on their own (safety filter): left in the original, not retried again. */
  const blockedOrders = new Set<number>();
  const altTried = new Set<number>();
  const suspects = new Set<number>();
  let usedModel = "";
  let usedKey: PoolKey | undefined;
  let titleOut: string | undefined;
  const needTitle = !o.chapter.translatedTitle;
  const logBase = { shelfId: o.shelfId, novelId: o.chapter.novelId, chapterId: o.chapter.id, chapterNumber: o.chapter.number };

  const previousOf = (order: number) => o.paragraphs
    .filter((p) => p.order < order && (results.get(p.order) || p.edited || p.aiTranslation))
    .slice(-3)
    .map((p) => ({ original: p.original.slice(0, 400), translated: (results.get(p.order) || p.edited || p.aiTranslation).slice(0, 400) }));

  const isTranslated = (p: ParagraphLite) => results.has(p.order) || (!o.force && !!p.aiTranslation);
  const cursor = () => o.paragraphs.find((p) => !isTranslated(p))?.order ?? total;
  const remainingCount = () => o.paragraphs.filter((p) => !isTranslated(p)).length;
  const reportJob = (status: string, extra: Record<string, unknown> = {}) =>
    api(jobUrl, { method: "POST", body: { chapterId: o.chapter.id, status, progress: { done: Math.min(done, total), total }, cursor: cursor(), chunks: live.batches, ...summaryFields(), ...extra } }).catch(() => {});

  const wait = async (ms: number, why: string) => {
    live.current = { ...(live.current ?? { startedAt: Date.now() }), phase: "waiting", waitUntil: Date.now() + ms };
    event(why, "warn");
    await sleep(ms, o.signal);
  };

  /**
   * One batch of paragraphs → AI → parse → save. Retries in place for short waits (network, overload,
   * per-minute 429), switches model/key via the pool otherwise. Every request is logged.
   */
  const runChunk = async (paras: ParagraphLite[], phase0: "translate" | "review" | "retranslate", batchIdx?: number, withTitle = false): Promise<ParagraphLite[]> => {
    // Re-translating a few paragraphs picked by the user: not a batch of the chapter.
    const phase = rollingOn ? phase0 : "selected";
    let networkRetries = 0, overloadRetries = 0, rateWaits = 0, attempt = 0;
    const rolling = phase === "translate" && rollingOn;
    for (;;) {
      if (o.signal?.aborted) throw new AiError("aborted", "Đã dừng");
      const pick = pool.current();
      if (!pick && pool.onlyOverloaded()) throw new OverloadedError();
      if (!pick) throw new NoKeyError(pool.earliestRetry(), pool.sawOverload);
      const { key, model } = pick;
      attempt++;
      const preferred = pool.preferredOf(key);
      live.current = { phase, batch: phase === "selected" ? undefined : batchIdx, fromOrder: paras[0].order, toOrder: paras[paras.length - 1].order, model, keyLabel: key.label, attempt, startedAt: Date.now(), stage: "connecting", receivedChars: 0, fallback: !!preferred && preferred !== model, preferred };
      event(`${phase === "translate" ? `Lô ${(batchIdx ?? 0) + 1}/${live.batches.length}` : phase === "review" ? "Rà soát" : phase === "selected" ? `Dịch lại ${paras.length} đoạn đã chọn` : "Dịch lại đoạn sót"}: đoạn ${paras[0].order + 1}–${paras[paras.length - 1].order + 1} bằng ${model} (${key.label})${attempt > 1 ? `, lần ${attempt}` : ""}`);
      const meta: StreamMeta = {};
      const t0 = performance.now();
      live.calls.total++; emit(); // counted when sent, so a slow request shows as "đang chạy"
      let raw = "";
      const log = (ok: boolean, extra: Partial<Parameters<typeof logAi>[0]> = {}) => {
        if (ok) live.calls.ok++; else live.calls.failed++;
        live.calls.inputTokens += meta.inputTokens ?? 0; live.calls.outputTokens += meta.outputTokens ?? 0;
        logAi({ ...logBase, purpose: phase, batch: batchIdx, fromOrder: paras[0].order, toOrder: paras[paras.length - 1].order, provider: key.provider, model,
          keyId: key.source === "server" ? key.id : "browser", keyLabel: key.label.slice(0, 80), ok, latencyMs: performance.now() - t0, firstTokenMs: meta.firstTokenMs,
          status: meta.status, inputTokens: meta.inputTokens, outputTokens: meta.outputTokens, thoughtTokens: meta.thoughtTokens, paragraphsRequested: paras.length, ...extra });
      };
      try {
        const user = buildUserPrompt(paras.map((p) => ({ order: p.order, text: p.original })), {
          title: withTitle ? o.chapter.title : undefined, previous: previousOf(paras[0].order), chapterSoFar, wantSummary: rolling,
        });
        let lastEmit = 0;
        const cur = live.current!;
        const onMeta = (m: StreamMeta) => {
          Object.assign(meta, Object.fromEntries(Object.entries(m).filter(([, v]) => v !== undefined)));
          if (m.thinking && cur.stage === "connecting") { cur.stage = "thinking"; emit(); }
          if (m.firstTokenMs !== undefined) cur.firstTokenMs = m.firstTokenMs;
        };
        for await (const delta of streamText({ provider: key.provider, key: key.key, model, system, user, signal: o.signal, onMeta })) {
          raw += delta;
          cur.stage = "writing"; cur.receivedChars = raw.length;
          if (Date.now() - lastEmit > 400) { lastEmit = Date.now(); emit(); }
          const parsed = parseMarked(raw);
          if (parsed.title && withTitle) o.onTitle?.(parsed.title);
          for (const [ord, text] of parsed.paras) o.onParagraph?.(ord, text, ord === parsed.lastOrder);
        }
        pool.ok(key);
        usedModel = model; usedKey = key;
        const parsed = parseMarked(raw);
        if (withTitle && parsed.title) titleOut = parsed.title;
        if (rolling && parsed.summary && parsed.summary.length > 10) {
          chapterSoFar = parsed.summary.slice(0, 3000);
          summaryUpTo = paras[paras.length - 1].order + 1;
        }
        const wanted = new Set(paras.map((p) => p.order));
        const got: { order: number; aiTranslation: string }[] = [];
        const byOrder = new Map(paras.map((p) => [p.order, p]));
        for (const [ord, text] of parsed.paras) {
          if (!wanted.has(ord) || !text) continue;
          const prevBest = results.get(ord) ?? (phase === "review" ? byOrder.get(ord)!.aiTranslation : undefined);
          const issues = checkParagraph(byOrder.get(ord)!.original, text);
          if (prevBest && issues.length >= checkParagraph(byOrder.get(ord)!.original, prevBest).length) continue;
          results.set(ord, text); got.push({ order: ord, aiTranslation: text }); o.onParagraph?.(ord, text, false);
          if (pool.isDraftModel(key, model)) drafts.add(ord); else drafts.delete(ord);
          if (issues.some((i) => HARD_ISSUES.has(i))) suspects.add(ord); else suspects.delete(ord);
        }
        const left = paras.filter((p) => !results.has(p.order));
        const noMarkers = parsed.paras.size === 0;
        log(true, { paragraphsTranslated: got.length, ...(noMarkers ? { errorKind: "no_markers", error: `Không đọc được nhãn [[số]] (finish ${meta.finishReason ?? "?"}, ${raw.length} ký tự)` } : left.length ? { errorKind: "partial", error: `Thiếu ${left.length}/${paras.length} đoạn (finish ${meta.finishReason ?? "?"})` } : {}) });
        if (noMarkers) event(`AI trả về sai định dạng (không có nhãn đoạn), finishReason=${meta.finishReason ?? "?"}`, "warn");
        else if (left.length) event(`AI bỏ sót ${left.length} đoạn trong lô, sẽ dịch lại sau`, "warn");
        done = o.paragraphs.filter(isTranslated).length;
        o.onProgress?.(Math.min(done, total), total);
        if (got.length || titleOut) await api(`${base}/chapters/${o.chapter.id}/translation`, { method: "PUT", body: { model, paragraphs: got, ...(titleOut ? { translatedTitle: titleOut } : {}) } });
        return left;
      } catch (e) {
        if (e instanceof OverloadedError || e instanceof NoKeyError) throw e;
        const err = e instanceof AiError ? e : new AiError("other", String((e as any)?.message ?? e));
        if (err.kind === "aborted") { log(false, { errorKind: "aborted", error: "Người dùng dừng" }); throw err; }
        log(false, { errorKind: err.kind, error: err.message, status: err.opts.status ?? meta.status });
        if (err.kind === "network" && networkRetries < 2) {
          networkRetries++;
          await wait(1500 * networkRetries, "Mất kết nối, đang thử lại…");
          continue;
        }
        if (err.kind === "timeout") {
          // Slow model: do not wait again on the same one, switch model/key right away.
          event(`${model}: ${err.message}.`, "warn");
          event(await pool.fail(key, err), "warn");
          continue;
        }
        if (err.kind === "overloaded") {
          if (overloadRetries < 1) {
            overloadRetries++;
            await wait(Math.min(err.opts.retryAfterSec ? err.opts.retryAfterSec * 1000 : 3000, 15_000), `${model} đang quá tải (503), thử lại sau vài giây…`);
            continue;
          }
          overloadRetries = 0;
          event(await pool.fail(key, err), "warn");
          continue;
        }
        if (err.kind === "rate_limited") {
          // Per-minute limit with a short retry delay: wait on the same model instead of burning other models.
          const sec = err.opts.retryAfterSec ?? (err.opts.daily ? undefined : 20);
          if (!err.opts.daily && sec !== undefined && sec <= 60 && rateWaits < 2) {
            rateWaits++;
            await wait((sec + 1) * 1000, `${model} vượt giới hạn mỗi phút (429), chờ ${sec + 1} giây rồi dịch tiếp…`);
            continue;
          }
          event(await pool.fail(key, err), "warn");
          continue;
        }
        if (err.kind === "invalid_key" || err.kind === "model_missing") {
          event(await pool.fail(key, err), "error");
          continue;
        }
        if (err.kind === "blocked") {
          // Keep the paragraphs finished before the block (the last one may be cut off), then narrow it down.
          const parsed = parseMarked(raw);
          const byOrder = new Map(paras.map((p) => [p.order, p]));
          const got: { order: number; aiTranslation: string }[] = [];
          for (const [ord, text] of parsed.paras) {
            if (!byOrder.has(ord) || !text || ord === parsed.lastOrder || results.has(ord)) continue;
            results.set(ord, text); got.push({ order: ord, aiTranslation: text }); o.onParagraph?.(ord, text, false);
          }
          for (const p of paras) if (!results.has(p.order)) o.onParagraph?.(p.order, "", false); // drop the half-written text
          if (got.length) await api(`${base}/chapters/${o.chapter.id}/translation`, { method: "PUT", body: { model, paragraphs: got } }).catch(() => {});
          done = o.paragraphs.filter(isTranslated).length; o.onProgress?.(Math.min(done, total), total);
          const left = paras.filter((p) => !results.has(p.order));
          if (left.length === 1) {
            // Another provider (Claude/OpenAI...) may accept what Gemini refuses: try it once for this paragraph.
            const alt = pool.keys.find((k) => k.provider !== key.provider && !k.invalid && (k.cooldownUntil ?? 0) < Date.now());
            if (alt && !altTried.has(left[0].order)) {
              altTried.add(left[0].order);
              event(`Đoạn ${left[0].order + 1} bị ${key.provider} chặn, thử bằng ${alt.label}…`, "warn");
              const saved = pool.keys;
              pool.keys = [alt, ...saved.filter((k) => k !== alt)];
              try { if (!(await runChunk(left, phase0)).length) return []; } finally { pool.keys = saved; }
            }
            blockedOrders.add(left[0].order);
            event(`Đoạn ${left[0].order + 1} bị Gemini chặn an toàn, giữ bản gốc. Bạn có thể tự dịch đoạn này hoặc dùng key Claude/OpenAI.`, "error");
            return left;
          }
          // The block is almost always the paragraph being written: try it alone, then the rest.
          event(`Gemini chặn nội dung ở đoạn ${left[0].order + 1}–${left[left.length - 1].order + 1}${got.length ? ` (đã giữ ${got.length} đoạn dịch xong)` : ""}, tách nhỏ để tìm đúng đoạn bị chặn…`, "warn");
          const sub = phase === "translate" ? "retranslate" : phase0;
          const first = await runChunk([left[0]], sub);
          const rest = left.length > 1 ? await runChunk(left.slice(1), sub) : [];
          return [...first, ...rest];
        }
        throw err;
      }
    }
  };

  /** Waits for a key when the only blocker is a short cooldown (per-minute quota). */
  const runWithPatience = async (fn: () => Promise<ParagraphLite[]>) => {
    let overloadPauses = 0;
    for (;;) {
      try { return await fn(); } catch (e) {
        if (e instanceof OverloadedError && overloadPauses < 1) {
          overloadPauses++;
          await wait(20_000, "Tất cả model đang quá tải, nghỉ 20 giây rồi thử lại…");
          pool.resetOverload();
          continue;
        }
        if (e instanceof NoKeyError && e.retryAt && e.retryAt - Date.now() < 70_000) {
          await wait(Math.max(1000, e.retryAt - Date.now() + 500), `Tất cả key đang chờ hết giới hạn mỗi phút, tiếp tục lúc ${new Date(e.retryAt).toLocaleTimeString("vi-VN")}…`);
          continue;
        }
        throw e;
      }
    }
  };

  const manual = !!o.maxBatches;
  const stopPaused = async (msg: string) => {
    for (const b of live.batches) if (b.status === "running") b.status = "pending";
    live.current = undefined;
    await reportJob("paused", { error: msg.slice(0, 400), model: usedModel || undefined });
    event(msg, "warn");
    flushAiLogs();
    return { usedModel, remaining: remainingCount() };
  };

  try {
    const chunks = chunk(todo, o.batchSize);
    chunks.forEach((c, index) => live.batches.push({ index, fromOrder: c[0].order, toOrder: c[c.length - 1].order, status: "pending", attempts: 0 }));
    emit();
    void reportJob("running");
    let missing: ParagraphLite[] = [];
    const limit = manual ? Math.min(chunks.length, o.maxBatches!) : chunks.length;
    for (let i = 0; i < limit; i++) {
      const st = live.batches[i];
      // Every 5th batch on a fallback model, try the preferred (better) model again.
      if (i > 0 && i % 5 === 0) { const back = pool.probePreferred(); if (back) event(`Thử lại model chính ${back} xem Google đã hết quá tải chưa…`); }
      st.status = "running"; st.attempts++; emit();
      try {
        const left = await runWithPatience(() => runChunk(chunks[i], "translate", i, i === 0 && needTitle));
        Object.assign(st, { status: left.length ? "failed" : "done", model: usedModel, keyId: usedKey?.source === "server" ? usedKey.id : undefined, finishedAt: new Date().toISOString(), lastError: left.length ? `${left.length} đoạn bị sót` : undefined });
        missing.push(...left);
      } catch (e) {
        if (e instanceof OverloadedError) {
          st.status = "skipped"; st.lastError = "Tất cả model quá tải";
          return await stopPaused("Model AI vẫn quá tải. Phần đã dịch đã lưu, lát nữa bấm “Dịch tiếp” để làm tiếp từ chỗ dừng.");
        }
        st.status = "failed"; st.lastError = String((e as Error)?.message ?? e).slice(0, 300);
        throw e;
      }
      emit();
      void reportJob("running");
    }
    // Re-translate paragraphs with hard issues (still CJK, identical to source...) together, at most 2 requests.
    const sus = o.paragraphs.filter((p) => suspects.has(p.order) && !blockedOrders.has(p.order));
    if (sus.length) {
      event(`Rà soát: dịch lại ${sus.length} đoạn còn lỗi rõ ràng (còn chữ gốc, chưa dịch)…`);
      for (const c of chunk(sus, o.batchSize).slice(0, MAX_REVIEW_CALLS)) {
        try { await runChunk(c, "review"); } catch (e) { if (e instanceof AiError && e.kind === "aborted") throw e; break; }
      }
    }
    // Paragraphs the model skipped: one more pass, grouped.
    missing = missing.filter((p) => !blockedOrders.has(p.order));
    if (missing.length) {
      event(`Dịch lại ${missing.length} đoạn bị sót…`);
      const again: ParagraphLite[] = [];
      for (const c of chunk(missing, o.batchSize)) {
        try { again.push(...(await runWithPatience(() => runChunk(c, "retranslate")))); } catch (e) { if (e instanceof AiError && e.kind === "aborted") throw e; again.push(...c.filter((p) => !results.has(p.order))); break; }
      }
      missing = o.paragraphs.filter((p) => !isTranslated(p) && missing.some((m) => m.order === p.order));
      // A batch whose skipped paragraphs were filled in by the second pass is complete after all.
      for (const b of live.batches) if (b.status === "failed" && !o.paragraphs.some((p) => p.order >= b.fromOrder && p.order <= b.toOrder && !isTranslated(p))) { b.status = "done"; b.lastError = undefined; }
      emit();
    }
    missing.push(...o.paragraphs.filter((p) => blockedOrders.has(p.order) && !missing.includes(p)));
    live.current = undefined;
    const remaining = remainingCount();
    if (remaining > missing.length) {
      // Batch mode: more batches left. Keep the job "paused" at the cursor until the user presses "Dịch tiếp".
      await api(`${base}/chapters/${o.chapter.id}/translation`, { method: "PUT", body: { model: usedModel || "-", paragraphs: [], done: false } });
      await reportJob("paused", { model: usedModel || undefined });
      event(`Đã dịch xong lô này. Còn ${remaining} đoạn, bấm “Dịch tiếp” để dịch từ đoạn ${cursor() + 1}.`);
      flushAiLogs();
      return { usedModel, remaining };
    }
    await api(`${base}/chapters/${o.chapter.id}/translation`, { method: "PUT", body: { model: usedModel, paragraphs: [], done: missing.length === 0 } });
    void api(jobUrl, { method: "POST", body: {
      chapterId: o.chapter.id, status: missing.length ? "partial" : "done", progress: { done: total - missing.length, total }, cursor: cursor(), chunks: live.batches, model: usedModel, ...summaryFields(),
      apiKeyId: usedKey?.source === "server" ? usedKey.id : undefined, notify: typeof document !== "undefined" && document.hidden,
      ...(missing.length ? { error: `${missing.length} đoạn chưa dịch được` } : {}),
    } }).catch(() => {});
    const blockedTxt = blockedOrders.size ? ` ${blockedOrders.size} đoạn bị Gemini chặn an toàn (đoạn ${[...blockedOrders].map((x) => x + 1).join(", ")}), cần dịch tay hoặc dùng AI khác.` : "";
    event(missing.length ? `Xong phần lớn, còn ${missing.length} đoạn chưa dịch được.${blockedTxt}` : "Đã dịch xong chương.", blockedOrders.size ? "warn" : "info");
  } catch (e) {
    live.current = undefined;
    flushAiLogs();
    const msg = e instanceof Error ? e.message : String(e);
    if (e instanceof AiError && e.kind === "aborted") {
      for (const b of live.batches) if (b.status === "running") b.status = "pending";
      void reportJob("paused");
      event("Đã dừng. Phần đã dịch vẫn được lưu.", "warn");
    } else {
      event(msg, "error");
      void api(jobUrl, { method: "POST", body: { chapterId: o.chapter.id, status: "failed", progress: { done: Math.min(done, total), total }, cursor: cursor(), chunks: live.batches, ...summaryFields(), error: msg.slice(0, 400), notify: typeof document !== "undefined" && document.hidden } }).catch(() => {});
    }
    throw e;
  }

  const remaining = remainingCount();
  if (!o.summarize || !usedKey || remaining) { flushAiLogs(); return { usedModel, remaining }; }
  try {
    live.current = { phase: "summary", model: usedModel, keyLabel: usedKey.label, startedAt: Date.now() };
    event("Đang tạo tóm tắt chương và gợi ý nhân vật…");
    const suggestions = await summarizeChapter(o.shelfId, o.chapter, o.paragraphs.map((p) => ({ ...p, aiTranslation: results.get(p.order) ?? p.aiTranslation })), ctx, usedKey, usedModel, o.signal);
    live.calls.total++; live.calls.ok++;
    live.current = undefined;
    event("Đã dịch xong và tạo tóm tắt.");
    return { usedModel, suggestions, remaining: 0 };
  } catch {
    live.calls.total++; live.calls.failed++;
    live.current = undefined;
    event("Đã dịch xong (chưa tạo được tóm tắt).", "warn");
    return { usedModel, remaining: 0 };
  } finally { flushAiLogs(); }
}

function parseJsonLoose(raw: string): any {
  let t = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  const s = t.indexOf("{"), e = t.lastIndexOf("}");
  if (s >= 0 && e > s) t = t.slice(s, e + 1);
  return JSON.parse(t);
}

/** AI summary of the chapter (saved, user can keep/edit/delete) + suggested new characters/terms (user accepts). */
export async function summarizeChapter(shelfId: string, chapter: ChapterLite, paras: ParagraphLite[], ctx: TranslateContext, key: PoolKey, model: string, signal?: AbortSignal): Promise<Suggestions> {
  const pairs = paras.filter((p) => p.aiTranslation || p.edited).slice(0, 400)
    .map((p) => `${p.original}\n=> ${p.edited ?? p.aiTranslation}`).join("\n");
  const prompt = buildSummaryPrompt(chapter.number, pairs, {
    characters: ctx.characters.map((c) => c.originalName), terms: ctx.glossary.map((g) => g.term),
  });
  const meta: StreamMeta = {};
  const t0 = performance.now();
  const logIt = (ok: boolean, err?: unknown) => logAi({ shelfId, novelId: chapter.novelId, chapterId: chapter.id, chapterNumber: chapter.number, purpose: "summary", provider: key.provider, model,
    keyId: key.source === "server" ? key.id : "browser", keyLabel: key.label.slice(0, 80), ok, latencyMs: performance.now() - t0, status: meta.status,
    inputTokens: meta.inputTokens, outputTokens: meta.outputTokens, thoughtTokens: meta.thoughtTokens,
    ...(err ? { errorKind: err instanceof AiError ? err.kind : "other", error: String((err as Error)?.message ?? err) } : {}) });
  let raw: string;
  try {
    raw = await completeText({ provider: key.provider, key: key.key, model, system: "Bạn là biên tập viên truyện. Chỉ trả về JSON hợp lệ.", user: prompt, json: true, temperature: 0.3, signal, onMeta: (m) => Object.assign(meta, Object.fromEntries(Object.entries(m).filter(([, v]) => v !== undefined))) });
    logIt(true);
  } catch (e) { logIt(false, e); throw e; }
  const j = parseJsonLoose(raw);
  if (typeof j.summary === "string" && j.summary.trim()) {
    await api(`${shelfApi(shelfId)}/novels/${chapter.novelId}/summaries`, { method: "PUT", body: { chapterNumber: chapter.number, chapterId: chapter.id, content: j.summary.trim().slice(0, 5000), source: "ai" } });
  }
  const knownC = new Set(ctx.characters.map((c) => c.originalName));
  const knownT = new Set(ctx.glossary.map((g) => g.term));
  return {
    characters: (Array.isArray(j.characters) ? j.characters : []).filter((c: any) => c?.originalName && !knownC.has(c.originalName)).slice(0, 20),
    glossary: (Array.isArray(j.glossary) ? j.glossary : []).filter((g: any) => g?.term && g?.translation && !knownT.has(g.term)).slice(0, 40),
  };
}
