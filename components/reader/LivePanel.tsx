"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ChevronDown, ChevronUp, Crosshair } from "lucide-react";
import type { LiveState } from "@/lib/ai/translator";
import { Spinner } from "@/components/ui";
import { cn } from "@/lib/utils";

const COLOR: Record<string, string> = { pending: "bg-muted", running: "bg-blue-500 animate-pulse", done: "bg-green-500", skipped: "bg-amber-500", failed: "bg-red-500" };
const PHASE: Record<string, string> = { translate: "Đang dịch", review: "Đang rà soát", retranslate: "Đang dịch lại đoạn sót", selected: "Đang dịch lại đoạn đã chọn", summary: "Đang tóm tắt chương", waiting: "Đang chờ" };
const STAGE: Record<string, string> = { connecting: "đã gửi, chờ AI trả lời", thinking: "AI đang suy nghĩ", writing: "AI đang viết" };

/** Live view of a translation run: batches, the request in flight, AI call counters and recent events. */
export function LivePanel({ live, running, progress, status, logsHref }: { live: LiveState; running: boolean; progress: [number, number] | null; status: string; logsHref: string }) {
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { if (!running) return; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, [running]);
  const c = live.current;
  const doneB = live.batches.filter((b) => b.status === "done").length;
  const goCurrent = () => c?.fromOrder !== undefined && document.querySelector(`[data-order="${c.fromOrder}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" });
  const fmt = (n: number) => (n >= 10_000 ? `${Math.round(n / 1000)}k` : String(n));
  return (
    <div className="space-y-1">
      {live.batches.length > 0 && (
        <div className="flex h-1.5 gap-px overflow-hidden rounded-full" title={`${doneB}/${live.batches.length} lô`}>
          {live.batches.map((b) => <div key={b.index} className={cn("h-full flex-1", COLOR[b.status])} title={`Lô ${b.index + 1}: đoạn ${b.fromOrder + 1}–${b.toOrder + 1} (${b.status})${b.lastError ? ` – ${b.lastError}` : ""}`} />)}
        </div>
      )}
      <div className="flex items-center gap-x-2 gap-y-0.5 text-muted-foreground md:flex-wrap">
        {running && <Spinner className="size-3" />}
        {running && c ? (
          <span className="min-w-0 flex-1 truncate text-foreground md:flex-none md:whitespace-normal">
            {PHASE[c.phase]}{c.batch !== undefined && c.phase !== "waiting" ? ` lô ${c.batch + 1}/${live.batches.length}` : ""}
            {c.fromOrder !== undefined ? ` · đoạn ${c.fromOrder + 1}–${(c.toOrder ?? c.fromOrder) + 1}` : ""}
            {c.model ? ` · ${c.model}` : ""}{c.fallback ? <span className="text-amber-600"> (dự phòng, {c.preferred} đang chậm)</span> : null}{c.keyLabel ? ` · ${c.keyLabel}` : ""}
            {c.attempt && c.attempt > 1 ? ` · lần ${c.attempt}` : ""}
            {c.phase === "waiting" && c.waitUntil ? ` · còn ${Math.max(0, Math.ceil((c.waitUntil - now) / 1000))} giây` : ` · ${Math.round((now - c.startedAt) / 1000)} giây`}
            {c.phase !== "waiting" && c.stage ? ` · ${STAGE[c.stage]}${c.stage === "writing" && c.receivedChars ? ` (${c.receivedChars} ký tự)` : ""}` : ""}
          </span>
        ) : <span className="min-w-0 flex-1 truncate md:flex-none md:whitespace-normal">{status}</span>}
        {progress && <span className="shrink-0">· {progress[0]}/{progress[1]}<span className="hidden md:inline"> đoạn</span></span>}
        <span className="hidden md:inline">· gọi AI {live.calls.total} lần ({live.calls.ok} OK{live.calls.failed ? `, ${live.calls.failed} lỗi` : ""}{live.calls.total - live.calls.ok - live.calls.failed > 0 ? `, ${live.calls.total - live.calls.ok - live.calls.failed} đang chạy` : ""}){live.calls.outputTokens ? ` · token ${fmt(live.calls.inputTokens)} vào / ${fmt(live.calls.outputTokens)} ra` : ""}</span>
        <span className="ml-auto flex shrink-0 items-center gap-1">
          {running && c?.fromOrder !== undefined && <button className="inline-flex min-h-10 min-w-10 items-center justify-center gap-1 rounded-md px-2 hover:bg-muted" onClick={goCurrent} aria-label="Tới đoạn đang dịch"><Crosshair className="size-4" /><span className="hidden md:inline">Tới đoạn đang dịch</span></button>}
          <button className="inline-flex min-h-10 items-center gap-1 rounded-md border border-border px-2 hover:bg-muted" onClick={() => setOpen(!open)}>{open ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}Chi tiết</button>
        </span>
      </div>
      {open && (
        <div className="max-h-[50vh] overflow-y-auto rounded-md border border-border bg-card p-2 font-mono text-[11px] leading-5 md:max-h-48">
          <p className="mb-1 font-sans text-xs text-muted-foreground md:hidden">
            {c?.model ? `${c.model} · ${c.keyLabel ?? ""} · ` : ""}gọi AI {live.calls.total} lần ({live.calls.ok} OK{live.calls.failed ? `, ${live.calls.failed} lỗi` : ""}){live.calls.outputTokens ? ` · token ${fmt(live.calls.inputTokens)}/${fmt(live.calls.outputTokens)}` : ""}
          </p>
          {live.events.slice().reverse().map((e, i) => (
            <p key={i} className={cn(e.level === "error" ? "text-red-600" : e.level === "warn" ? "text-amber-600" : "text-muted-foreground")}>
              {new Date(e.at).toLocaleTimeString("vi-VN")} {e.msg}
            </p>
          ))}
          <Link href={logsHref} className="mt-1 flex min-h-10 items-center font-sans text-primary underline">Xem nhật ký AI của chương này</Link>
        </div>
      )}
    </div>
  );
}
