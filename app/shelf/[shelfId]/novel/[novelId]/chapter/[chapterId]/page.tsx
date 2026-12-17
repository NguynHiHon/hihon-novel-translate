"use client";
import Link from "next/link";
import { Fragment, use, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ChevronLeft, ChevronRight, Languages, ListChecks, PanelRight, RefreshCw, Square, Type } from "lucide-react";
import { checkParagraph, QA_LABELS } from "@/lib/ai/qa";
import { api, shelfApi } from "@/lib/api";
import { cacheChapter, getCachedChapter } from "@/lib/cache";
import { qk, type ChapterFull } from "@/hooks/queries";
import { translateChapter, type JobState, type LiveState, type Suggestions } from "@/lib/ai/translator";
import { LivePanel } from "@/components/reader/LivePanel";
import { useApp } from "@/stores/app";
import { ParagraphView, type PState } from "@/components/reader/ParagraphView";
import { ReaderSettings } from "@/components/reader/ReaderSettings";
import { SuggestionsPanel } from "@/components/reader/SuggestionsPanel";
import { CharactersPanel, GlossaryPanel, SummariesPanel } from "@/components/novel/ContextPanels";
import { Button, ErrorText, Sheet, Spinner, Tabs } from "@/components/ui";
import { cn } from "@/lib/utils";

type Side = "summaries" | "characters" | "glossary" | "suggest";
const WIDTH = { narrow: "max-w-xl", normal: "max-w-2xl", wide: "max-w-4xl" };

// Background "translate next chapter" runs once per chapter id per tab.
const prefetched = new Set<string>();

async function loadChapter(shelfId: string, chapterId: string): Promise<ChapterFull> {
  try {
    const data = await api<ChapterFull>(`${shelfApi(shelfId)}/chapters/${chapterId}`);
    void cacheChapter(chapterId, data);
    return data;
  } catch (e) {
    const cached = await getCachedChapter<ChapterFull>(chapterId);
    if (cached) return cached; // offline: read the copy saved on this device
    throw e;
  }
}

function SidePanel({ shelfId, novelId, chapterNumber, side, setSide, suggestions, setSuggestions }: {
  shelfId: string; novelId: string; chapterNumber: number; side: Side; setSide: (s: Side) => void; suggestions: Suggestions | null; setSuggestions: (s: Suggestions | null) => void;
}) {
  const n = (suggestions?.characters.length ?? 0) + (suggestions?.glossary.length ?? 0);
  return (
    <div className="space-y-3">
      <Tabs value={side} onChange={setSide} items={[
        { value: "summaries", label: "Tóm tắt" }, { value: "characters", label: "Nhân vật" }, { value: "glossary", label: "Thuật ngữ" },
        { value: "suggest", label: n ? `Gợi ý (${n})` : "Gợi ý" },
      ]} />
      {side === "summaries" && <SummariesPanel shelfId={shelfId} novelId={novelId} highlight={chapterNumber} />}
      {side === "characters" && <CharactersPanel shelfId={shelfId} novelId={novelId} />}
      {side === "glossary" && <GlossaryPanel shelfId={shelfId} novelId={novelId} />}
      {side === "suggest" && <SuggestionsPanel shelfId={shelfId} novelId={novelId} s={suggestions} onChange={setSuggestions} />}
    </div>
  );
}

export default function ReaderPage({ params }: { params: Promise<{ shelfId: string; novelId: string; chapterId: string }> }) {
  const { shelfId, novelId, chapterId } = use(params);
  const router = useRouter();
  const sp = useSearchParams();
  const qc = useQueryClient();
  const { reader } = useApp();
  const { data, error, isLoading } = useQuery({ queryKey: qk.chapter(shelfId, chapterId), queryFn: () => loadChapter(shelfId, chapterId), staleTime: 60_000 });

  // Local paragraph state so streaming and edits update one paragraph at a time.
  const [paras, setParas] = useState<PState[]>([]);
  const [title, setTitle] = useState("");
  const [active, setActive] = useState<number | null>(null);
  const [status, setStatus] = useState(""); const [progress, setProgress] = useState<[number, number] | null>(null);
  const [running, setRunning] = useState(false); const [err, setErr] = useState("");
  const [showSettings, setShowSettings] = useState(false); const [showSide, setShowSide] = useState(false);
  const [side, setSide] = useState<Side>("summaries");
  const [suggestions, setSuggestions] = useState<Suggestions | null>(null);
  const [live, setLive] = useState<LiveState | null>(null);
  const [barHidden, setBarHidden] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const autoStarted = useRef(false);
  const manual = reader.translateMode !== "auto";
  const batchSize = reader.batchSize || 10;
  // Rolling summary of this chapter so far (what the AI is told before each batch).
  const { data: jobData, refetch: refetchJob } = useQuery({
    queryKey: ["job", shelfId, chapterId], staleTime: 30_000,
    queryFn: () => api<{ job: JobState | null }>(`${shelfApi(shelfId)}/chapters/${chapterId}/job`).catch(() => ({ job: null })),
  });
  const soFar = jobData?.job?.runningSummary ?? "";
  const drafts = jobData?.job?.draftOrders ?? [];

  useEffect(() => {
    if (!data || running) return;
    setParas(data.paragraphs.map((p) => ({ id: p.id, order: p.order, original: p.original, ai: p.aiTranslation, edited: p.edited, version: p.version, qaOk: p.qaOk })));
    setTitle(data.chapter.translatedTitle || data.chapter.title);
  }, [data]); // eslint-disable-line react-hooks/exhaustive-deps

  const onParagraph = useCallback((order: number, text: string, partial: boolean) => {
    setParas((prev) => {
      const i = prev.findIndex((p) => p.order === order);
      if (i < 0 || (prev[i].ai === text && !!prev[i].streaming === partial)) return prev;
      const next = prev.slice(); next[i] = { ...prev[i], ai: text, streaming: partial }; return next;
    });
  }, []);
  const onSaved = useCallback((order: number, patch: Partial<PState>) => {
    setParas((prev) => prev.map((p) => (p.order === order ? { ...p, ...patch } : p)));
    qc.setQueryData<ChapterFull>(qk.chapter(shelfId, chapterId), (old) => old && { ...old, paragraphs: old.paragraphs.map((p) => (p.order === order ? { ...p, ...("edited" in patch ? { edited: patch.edited ?? null } : {}), version: patch.version ?? p.version, ...("qaOk" in patch ? { qaOk: patch.qaOk } : {}) } : p)) });
  }, [qc, shelfId, chapterId]);

  const start = useCallback(async (force = false, only?: number[], all = false, strictQuality = false) => {
    if (!data) return;
    const ac = new AbortController(); abortRef.current = ac;
    setRunning(true); setErr(""); setLive(null);
    const source = data.paragraphs.map((p) => ({ ...p, aiTranslation: force ? "" : p.aiTranslation }));
    try {
      const r = await translateChapter({
        shelfId, chapter: data.chapter,
        paragraphs: only ? source.filter((p) => only.includes(p.order)).map((p) => ({ ...p, aiTranslation: "" })) : source,
        force: force || !!only, signal: ac.signal, summarize: reader.autoSummary && !only,
        batchSize, maxBatches: manual && !force && !only && !all ? 1 : undefined, rolling: !only, speedFirst: !!reader.speedFirst && !strictQuality, strictQuality,
        onParagraph, onTitle: setTitle, onStatus: setStatus, onProgress: (d, t) => setProgress([d, t]), onLive: setLive,
      });
      if (r.suggestions && (r.suggestions.characters.length || r.suggestions.glossary.length)) { setSuggestions(r.suggestions); setSide("suggest"); }
      qc.invalidateQueries({ queryKey: qk.summaries(shelfId, novelId) });
      void refetchJob();
    } catch (e: any) {
      if (e?.kind !== "aborted") setErr(e?.message ?? String(e));
      else setStatus("Đã dừng. Phần đã dịch vẫn được lưu.");
    } finally {
      setRunning(false); setParas((prev) => prev.map((p) => (p.streaming ? { ...p, streaming: false } : p)));
      abortRef.current = null;
      const fresh = await loadChapter(shelfId, chapterId).catch(() => null);
      if (fresh) qc.setQueryData(qk.chapter(shelfId, chapterId), fresh);
      qc.invalidateQueries({ queryKey: qk.chapters(shelfId, novelId) });
    }
  }, [data, shelfId, novelId, chapterId, reader.autoSummary, reader.speedFirst, manual, batchSize, onParagraph, qc, refetchJob]);

  // Auto-translate on open (off by default; in manual mode only the first batch).
  useEffect(() => {
    if (!data || autoStarted.current || !reader.autoTranslate || !navigator.onLine) return;
    if (data.paragraphs.some((p) => !p.aiTranslation)) { autoStarted.current = true; void start(false); }
  }, [data, reader.autoTranslate, start]);
  useEffect(() => () => abortRef.current?.abort(), []);

  // Restore position (?p=order) once.
  const restored = useRef(false);
  useEffect(() => {
    if (!paras.length || restored.current) return;
    restored.current = true;
    const p = Number(sp.get("p"));
    if (p > 0) requestAnimationFrame(() => document.querySelector(`[data-order="${p}"]`)?.scrollIntoView({ block: "start" }));
    else window.scrollTo(0, 0);
  }, [paras.length, sp]);

  // Track reading position by paragraph + 70% prefetch + toolbar auto-hide.
  const lastSaved = useRef<string>("");
  useEffect(() => {
    if (!data) return;
    let lastY = window.scrollY; let timer: ReturnType<typeof setTimeout> | null = null;
    const save = () => {
      const els = Array.from(document.querySelectorAll<HTMLElement>("[data-order]"));
      const top = els.find((el) => el.getBoundingClientRect().bottom > 80);
      const order = top ? Number(top.dataset.order) : 0;
      const pct = Math.round(Math.min(100, (window.scrollY / Math.max(1, document.body.scrollHeight - window.innerHeight)) * 100));
      const key = `${chapterId}:${order}`;
      if (key === lastSaved.current) return;
      lastSaved.current = key;
      void api(`${shelfApi(shelfId)}/novels/${novelId}/progress`, { method: "PUT", body: { chapterId, chapterNumber: data.chapter.number, paragraphOrder: order, scrollPercent: pct } }).catch(() => {});
    };
    const onScroll = () => {
      const y = window.scrollY;
      setBarHidden(y > lastY && y > 120); lastY = y;
      if (timer) clearTimeout(timer);
      timer = setTimeout(save, 2500);
      const ratio = y / Math.max(1, document.body.scrollHeight - window.innerHeight);
      if (ratio > 0.7) void prefetchNext();
    };
    const onHide = () => { if (document.visibilityState === "hidden") save(); };
    window.addEventListener("scroll", onScroll, { passive: true });
    document.addEventListener("visibilitychange", onHide);
    save();
    return () => { window.removeEventListener("scroll", onScroll); document.removeEventListener("visibilitychange", onHide); if (timer) clearTimeout(timer); };
  }, [data, chapterId]); // eslint-disable-line react-hooks/exhaustive-deps

  /**
   * At 70%: cache the next chapter the user ALREADY added (for instant open / offline), and translate it
   * in the background only if "Dịch trước chương kế tiếp" is on. Never adds new chapters by itself.
   */
  const prefetchNext = async () => {
    if (!data || prefetched.has(chapterId) || !navigator.onLine) return;
    prefetched.add(chapterId);
    const nextId = data.next?.id;
    if (!nextId) return;
    const next = await qc.fetchQuery({ queryKey: qk.chapter(shelfId, nextId), queryFn: () => loadChapter(shelfId, nextId!) }).catch(() => null);
    if (!next || !reader.prefetchNext || !reader.autoTranslate || running) return;
    if (next.paragraphs.some((p) => !p.aiTranslation)) {
      await translateChapter({ shelfId, chapter: next.chapter, paragraphs: next.paragraphs, summarize: reader.autoSummary, batchSize, maxBatches: manual ? 1 : undefined }).catch(() => {});
      qc.removeQueries({ queryKey: qk.chapter(shelfId, nextId) });
      void qc.prefetchQuery({ queryKey: qk.chapter(shelfId, nextId), queryFn: () => loadChapter(shelfId, nextId!) });
    }
  };

  const go = useCallback((id?: string) => { if (id) router.push(`/shelf/${shelfId}/novel/${novelId}/chapter/${id}`); }, [router, shelfId, novelId]);

  // Keyboard arrows and horizontal swipe change chapter.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest("textarea,input,select")) return;
      if (e.key === "ArrowLeft") go(data?.prev?.id);
      if (e.key === "ArrowRight") go(data?.next?.id);
    };
    let sx = 0, sy = 0, st = 0;
    const ts = (e: TouchEvent) => { sx = e.touches[0].clientX; sy = e.touches[0].clientY; st = Date.now(); };
    const te = (e: TouchEvent) => {
      if ((e.target as HTMLElement)?.closest("textarea,input")) return;
      const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy;
      if (Math.abs(dx) > 90 && Math.abs(dy) < 50 && Date.now() - st < 600) go(dx < 0 ? data?.next?.id : data?.prev?.id);
    };
    window.addEventListener("keydown", onKey); window.addEventListener("touchstart", ts, { passive: true }); window.addEventListener("touchend", te);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("touchstart", ts); window.removeEventListener("touchend", te); };
  }, [data, go]);

  const onActivate = useCallback((order: number | null) => {
    setActive(order);
    if (order !== null) {
      const p = paras.find((x) => x.order === order);
      // Tap an untranslated paragraph to translate just it (auto mode only; in batch mode use "Dịch tiếp").
      if (p && !p.ai && !running && !manual) void start(false, [order]);
    }
  }, [paras, running, start, manual]);

  const untranslated = useMemo(() => paras.filter((p) => !p.ai).length, [paras]);
  /** The "Dịch tiếp" box sits right where translation stopped, not at the end of the chapter. */
  const firstUntranslated = useMemo(() => paras.find((p) => !p.ai)?.order ?? -1, [paras]);
  // Review: paragraphs that look wrong (missing, still Chinese, too short/long...). Only once something is translated.
  const review = useMemo(() => {
    if (running || !paras.some((p) => p.ai)) return [];
    // Paragraphs after the last translated one are simply not reached yet (batch mode), not "missed".
    const lastDone = paras.reduce((m, p) => (p.ai || p.edited ? Math.max(m, p.order) : m), -1);
    return paras.filter((p) => !p.qaOk && !p.streaming && (p.ai || p.edited || p.order < lastDone)).map((p) => ({ p, issues: checkParagraph(p.original, p.edited ?? p.ai) })).filter((x) => x.issues.length);
  }, [paras, running]);
  const flaggedSet = useMemo(() => new Set(review.filter((r) => !r.issues.includes("missing")).map((r) => r.p.order)), [review]);
  const [showReview, setShowReview] = useState(false);
  const style = { fontSize: reader.fontSize, lineHeight: reader.lineHeight };

  if (isLoading) return <div className="flex min-h-dvh items-center justify-center"><Spinner /></div>;
  const continueBox = (
    <div className="my-6 flex flex-col gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 font-sans text-sm sm:flex-row sm:flex-wrap sm:items-center">
          <span className="flex-1">
            {untranslated === paras.length ? `Chương chưa dịch (${paras.length} đoạn).` : `Còn ${untranslated} đoạn chưa dịch (đang hiện bản gốc).`}{" "}
            {manual ? `Mỗi lần bấm dịch ${Math.min(batchSize, untranslated)} đoạn tiếp theo, có kèm tóm tắt phần trước để AI hiểu mạch truyện.` : `Dịch từng lô ${batchSize} đoạn liên tục đến hết chương, xong lô nào lưu lô đó. Dừng giữa chừng thì lần sau bấm là dịch tiếp từ chỗ dừng.`}
          </span>
          <Button size="sm" className="w-full sm:w-auto" onClick={() => start(false)}><Languages className="size-4" />{untranslated === paras.length ? (manual ? `Dịch ${Math.min(batchSize, untranslated)} đoạn đầu` : "Dịch chương") : `Dịch tiếp (từ đoạn ${firstUntranslated + 1})`}</Button>
          {manual && untranslated > batchSize && <Button size="sm" variant="outline" onClick={() => start(false, undefined, true)}>Dịch hết phần còn lại</Button>}
          {soFar && (
            <details className="w-full text-xs text-muted-foreground">
              <summary className="cursor-pointer">Tóm tắt chương đến chỗ đang dịch (AI dùng làm ngữ cảnh)</summary>
              <p className="mt-1 whitespace-pre-wrap">{soFar}</p>
            </details>
          )}
              </div>
  );

  if (error || !data) return <div className="mx-auto max-w-md p-6"><ErrorText>{(error as Error)?.message ?? "Không tải được chương"}</ErrorText><Link href={`/shelf/${shelfId}/novel/${novelId}`} className="mt-4 block text-primary underline">Về trang truyện</Link></div>;

  return (
    <div className="min-h-dvh">
      <header className={cn("sticky top-0 z-30 border-b border-border bg-background/95 backdrop-blur transition-transform safe-top", barHidden && "-translate-y-full")}>
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-1 px-2">
          <Link href={`/shelf/${shelfId}/novel/${novelId}`} aria-label="Về trang truyện" className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg hover:bg-muted"><ArrowLeft className="size-5" /></Link>
          <div className="min-w-0 flex-1 leading-tight">
            <p className="text-xs text-muted-foreground">Chương {data.chapter.number}{progress && running ? ` · đang dịch ${progress[0]}/${progress[1]}` : untranslated ? ` · còn ${untranslated} đoạn chưa dịch` : ""}</p>
            <p className="truncate text-sm font-semibold">{title.replace(/^(Chương|Chapter)\s*\d+\s*[:–-]\s*/i, "")}</p>
          </div>
          <span className="hidden items-center gap-1 md:flex">
          {running ? <Button variant="ghost" size="icon" aria-label="Dừng dịch" onClick={() => abortRef.current?.abort()}><Square className="size-5 text-red-600" /></Button>
            : untranslated ? <Button variant="ghost" size="icon" aria-label={manual ? "Dịch lô tiếp theo" : "Dịch chương"} onClick={() => start(false)}><Languages className="size-5" /></Button>
            : <Button variant="ghost" size="icon" aria-label="Dịch lại cả chương" onClick={() => confirm("Dịch lại toàn bộ chương? Bản AI cũ được lưu vào lịch sử, bản bạn đã sửa vẫn giữ.") && start(true)}><RefreshCw className="size-5" /></Button>}
          {review.length > 0 && (
            <Button variant="ghost" size="icon" aria-label="Rà soát" className="relative" onClick={() => setShowReview(true)}>
              <ListChecks className="size-5 text-amber-600" />
              <span className="absolute right-1 top-1 min-w-4 rounded-full bg-amber-500 px-1 text-[10px] leading-4 text-white">{review.length}</span>
            </Button>
          )}
          </span>
          <Button variant="ghost" size="icon" aria-label="Hiển thị" className="hidden md:inline-flex" onClick={() => setShowSettings(true)}><Type className="size-5" /></Button>
          <Button variant="ghost" size="icon" aria-label="Tóm tắt, nhân vật" className={reader.mode === "edit" ? "" : "lg:hidden"} onClick={() => setShowSide(true)}><PanelRight className="size-5" /></Button>
        </div>
        {(running || status || err || live) && (
          <div className="mx-auto max-w-6xl px-3 pb-2 text-xs">
            {progress && running && !live && <div className="mb-1 h-1 rounded-full bg-muted"><div className="h-1 rounded-full bg-primary transition-all" style={{ width: `${(progress[0] / Math.max(1, progress[1])) * 100}%` }} /></div>}
            {live ? <LivePanel live={live} running={running} progress={progress} status={status} logsHref={`/logs?chapter=${chapterId}`} />
              : <p className="flex items-center gap-2 text-muted-foreground">{running && <Spinner className="size-3" />}{status}{progress && running ? ` (${progress[0]}/${progress[1]} đoạn)` : ""}</p>}
            {err && <p className="mt-1 text-red-600">{err} {/key|Cài đặt/i.test(err) && <Link href="/settings?tab=keys" className="underline">Mở Cài đặt</Link>}</p>}
          </div>
        )}
      </header>

      <div className="mx-auto flex max-w-6xl gap-6 px-4">
        <article className={cn("mx-auto w-full flex-1 pb-28 pt-6 md:pb-6", reader.mode === "edit" ? "max-w-5xl" : WIDTH[reader.width], reader.font === "serif" ? "font-serif" : "font-sans")} style={style}>
          <h1 className="mb-6 text-[1.4em] font-semibold leading-snug">{title}</h1>
          {paras.map((p) => (
            <Fragment key={p.id}>
              {!running && p.order === firstUntranslated && continueBox}
              <ParagraphView p={flaggedSet.has(p.order) ? { ...p, flagged: true } : p} mode={reader.mode} shelfId={shelfId} active={active === p.order} onActivate={onActivate} onSaved={onSaved} />
            </Fragment>
          ))}
          {!running && drafts.length > 0 && (
            <div className="mt-6 flex flex-wrap items-center gap-3 rounded-lg border border-blue-500/40 bg-blue-500/10 p-3 font-sans text-sm">
              <span className="flex-1">{drafts.length} đoạn được dịch bằng Flash-Lite lúc model chính quá tải (bản nháp, có thể kém chính xác): đoạn {drafts.slice(0, 12).map((d) => d + 1).join(", ")}{drafts.length > 12 ? "…" : ""}.</span>
              <Button size="sm" onClick={() => start(false, drafts, false, true)}><Languages className="size-4" />Dịch lại bằng model chính</Button>
            </div>
          )}
          <nav className="mt-10 grid gap-2 border-t border-border pt-6 font-sans sm:grid-cols-2">
            <button type="button" disabled={!data.prev} onClick={() => go(data.prev?.id)}
              className="order-2 flex min-h-16 items-center gap-3 rounded-xl border border-border bg-card px-4 text-left active:bg-muted disabled:opacity-40 sm:order-1">
              <ChevronLeft className="size-5 shrink-0" />
              <span className="min-w-0"><span className="block text-xs text-muted-foreground">Chương trước</span><span className="block truncate text-sm font-medium">{data.prev ? `Chương ${data.prev.number}` : "Không có"}</span></span>
            </button>
            <button type="button" disabled={!data.next && !data.chapter.nextUrl} onClick={async () => {
              if (data.next) return go(data.next.id);
              setStatus("Đang tải chương tiếp theo…");
              try {
                const r = await api<{ chapter: { id: string } }>(`${shelfApi(shelfId)}/novels/${novelId}/chapters`, { body: { url: data.chapter.nextUrl } });
                go(r.chapter.id);
              } catch (e: any) { setErr(e.message); setStatus(""); }
            }} className="order-1 flex min-h-16 items-center justify-end gap-3 rounded-xl bg-primary px-4 text-right text-primary-foreground active:opacity-90 disabled:opacity-40 sm:order-2">
              <span className="min-w-0"><span className="block text-xs opacity-80">{data.next ? "Chương sau" : "Chưa có chương sau"}</span><span className="block truncate text-sm font-semibold">{data.next ? `Chương ${data.next.number}` : data.chapter.nextUrl ? "Tải từ web" : "Đã hết"}</span></span>
              <ChevronRight className="size-5 shrink-0" />
            </button>
          </nav>
        </article>
        {reader.mode !== "edit" && (
          <aside className="sticky top-16 hidden h-[calc(100dvh-5rem)] w-80 shrink-0 overflow-y-auto py-6 lg:block">
            <SidePanel shelfId={shelfId} novelId={novelId} chapterNumber={data.chapter.number} side={side} setSide={setSide} suggestions={suggestions} setSuggestions={setSuggestions} />
          </aside>
        )}
      </div>

      {/* Mobile: labelled tab bar with the translate action raised in the middle. */}
      <nav className={cn("fixed inset-x-0 bottom-0 z-30 border-t border-border bg-background/95 backdrop-blur transition-transform safe-bottom md:hidden", ((barHidden && !running) || showSettings || showSide || showReview) && "translate-y-full")} aria-label="Thanh công cụ đọc">
        <div className="mx-auto grid h-16 max-w-xl grid-cols-5 items-end font-sans text-[11px]">
          {([
            { key: "prev", label: "Trước", icon: <ChevronLeft className="size-6" />, onClick: () => go(data.prev?.id), disabled: !data.prev },
            { key: "review", label: review.length ? `Rà soát (${review.length})` : "Rà soát", icon: <ListChecks className={cn("size-6", review.length ? "text-amber-600" : "")} />, onClick: () => setShowReview(true), disabled: !review.length },
            null,
            { key: "display", label: "Hiển thị", icon: <Type className="size-6" />, onClick: () => setShowSettings(true) },
            { key: "next", label: "Sau", icon: <ChevronRight className="size-6" />, onClick: () => go(data.next?.id), disabled: !data.next },
          ] as const).map((it, i) => it ? (
            <button key={it.key} type="button" onClick={it.onClick} disabled={"disabled" in it && it.disabled}
              className="flex h-16 flex-col items-center justify-center gap-0.5 text-muted-foreground active:bg-muted disabled:opacity-35">
              {it.icon}<span className="max-w-full truncate px-1">{it.label}</span>
            </button>
          ) : (
            <div key={i} className="flex justify-center">
              <button type="button"
                onClick={() => running ? abortRef.current?.abort() : untranslated ? start(false) : confirm("Dịch lại toàn bộ chương? Bản AI cũ được lưu vào lịch sử, bản bạn đã sửa vẫn giữ.") && start(true)}
                className={cn("-mt-6 mb-1 flex size-16 flex-col items-center justify-center rounded-full border-4 border-background text-white shadow-lg active:scale-95",
                  running ? "bg-red-600" : untranslated ? "bg-primary" : "bg-muted-foreground")}
                aria-label={running ? "Dừng dịch" : untranslated ? "Dịch" : "Dịch lại"}>
                {running ? <Square className="size-5" /> : untranslated ? <Languages className="size-6" /> : <RefreshCw className="size-5" />}
                <span className="text-[10px] font-semibold leading-none">{running ? "Dừng" : untranslated ? (untranslated === paras.length ? "Dịch" : "Dịch tiếp") : "Dịch lại"}</span>
              </button>
            </div>
          ))}
        </div>
      </nav>

      <Sheet open={showReview} onClose={() => setShowReview(false)} title={`Rà soát: ${review.length} đoạn cần xem`}>
        <p className="mb-3 text-sm text-muted-foreground">Các đoạn có dấu hiệu dịch sót hoặc lỗi. Bạn có thể dịch lại riêng đoạn đó, tự sửa, hoặc bỏ qua nếu thấy ổn.</p>
        <ul className="space-y-3">
          {review.map(({ p, issues }) => (
            <li key={p.id} className="rounded-lg border border-border p-3 text-sm">
              <div className="mb-1 flex flex-wrap gap-1">
                <span className="font-medium">Đoạn {p.order + 1}</span>
                {issues.map((i) => <span key={i} className="rounded-full bg-amber-500/15 px-2 text-xs text-amber-700 dark:text-amber-400">{QA_LABELS[i]}</span>)}
              </div>
              <p className="line-clamp-3 text-muted-foreground">{p.original}</p>
              {(p.edited ?? p.ai) && <p className="mt-1 line-clamp-3">{p.edited ?? p.ai}</p>}
              <div className="mt-2 flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={() => { setShowReview(false); document.querySelector(`[data-order="${p.order}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" }); }}>Đi tới</Button>
                <Button size="sm" disabled={running} onClick={() => { setShowReview(false); void start(false, [p.order]); }}><Languages className="size-4" />Dịch lại đoạn này</Button>
                {!issues.includes("missing") && <Button size="sm" variant="ghost" onClick={async () => {
                  await api(`${shelfApi(shelfId)}/paragraphs/${p.id}`, { method: "PATCH", body: { version: p.version, qaOk: true } }).catch(() => {});
                  onSaved(p.order, { qaOk: true });
                }}>Bỏ qua, đoạn này ổn</Button>}
              </div>
            </li>
          ))}
        </ul>
        {review.length > 1 && <Button className="mt-4 w-full" disabled={running} onClick={() => { setShowReview(false); void start(false, review.map((r) => r.p.order)); }}>Dịch lại tất cả {review.length} đoạn</Button>}
      </Sheet>
      <ReaderSettings open={showSettings} onClose={() => setShowSettings(false)} />
      <Sheet open={showSide} onClose={() => setShowSide(false)} title="Ngữ cảnh truyện" side="bottom">
        <SidePanel shelfId={shelfId} novelId={novelId} chapterNumber={data.chapter.number} side={side} setSide={setSide} suggestions={suggestions} setSuggestions={setSuggestions} />
      </Sheet>
    </div>
  );
}
