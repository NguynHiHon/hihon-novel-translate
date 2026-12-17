"use client";
// Client-side AI call log: every request the browser makes to an AI provider is reported to
// /api/ai-logs in small batches (no key, no text). Best effort, never blocks translation.
import { api } from "@/lib/api";

export interface AiLogEntry {
  shelfId?: string; novelId?: string; chapterId?: string; chapterNumber?: number; jobId?: string;
  batch?: number; fromOrder?: number; toOrder?: number;
  purpose: "translate" | "review" | "retranslate" | "selected" | "summary" | "suggest";
  provider: string; model: string; keyId?: string; keyLabel?: string;
  ok: boolean; status?: number; errorKind?: string; error?: string; latencyMs: number; firstTokenMs?: number;
  inputTokens?: number; outputTokens?: number; thoughtTokens?: number;
  paragraphsRequested?: number; paragraphsTranslated?: number;
}

let queue: AiLogEntry[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;

export function flushAiLogs() {
  if (timer) { clearTimeout(timer); timer = null; }
  while (queue.length) {
    const entries = queue.splice(0, 50);
    void api("/api/ai-logs", { method: "POST", body: { entries }, keepalive: true }).catch(() => {});
  }
}

export function logAi(e: AiLogEntry) {
  queue.push({ ...e, error: e.error?.slice(0, 300), latencyMs: Math.max(0, Math.round(e.latencyMs)) });
  if (queue.length >= 20) flushAiLogs();
  else if (!timer) timer = setTimeout(flushAiLogs, 3000);
}

if (typeof window !== "undefined") window.addEventListener("pagehide", flushAiLogs);
