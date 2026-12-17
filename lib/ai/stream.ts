// Browser-side streaming adapters. Each yields text deltas. Errors are normalised to AiError.
import type { Provider } from "./providers";

export type AiErrorKind = "timeout" | "overloaded" | "rate_limited" | "invalid_key" | "model_missing" | "blocked" | "network" | "aborted" | "other";
export class AiError extends Error {
  constructor(public kind: AiErrorKind, message: string, public opts: { retryAfterSec?: number; daily?: boolean; status?: number } = {}) { super(message); }
}

export interface StreamRequest {
  provider: Provider; key: string; model: string; system: string; user: string;
  temperature?: number; json?: boolean; signal?: AbortSignal;
  /** Receives token usage / finish reason when the provider reports them (for the AI log). */
  onMeta?: (m: StreamMeta) => void;
  /** Give up when nothing (no text, no thinking) arrives for this long. Default 25s; 45s hard cap for the first text. */
  firstTokenTimeoutMs?: number;
  /** Give up when the stream stalls for this long after it started. Default 30s. */
  idleTimeoutMs?: number;
}

export interface StreamMeta {
  inputTokens?: number; outputTokens?: number; thoughtTokens?: number; finishReason?: string; status?: number;
  /** Progress signals for the live view: the model is thinking / ms until the first text arrived. */
  thinking?: boolean; firstTokenMs?: number;
}

/**
 * Translation needs little reasoning: thinking only makes each batch slower and burns output tokens.
 * Gemini 3+/4 use thinkingLevel, 2.5 Flash uses thinkingBudget (0 = off). Other models: provider default.
 */
function geminiThinking(model: string): Record<string, unknown> | undefined {
  const m = model.toLowerCase();
  if (/lite/.test(m)) return undefined; // Flash-Lite already thinks minimally by default
  if (/gemini-(3|4)/.test(m)) return { thinkingLevel: "low" };
  if (/gemini-2\.5-flash/.test(m)) return { thinkingBudget: 0 };
  if (/gemini-2\.5-pro/.test(m)) return { thinkingBudget: 128 }; // Pro cannot turn thinking off: keep it minimal
  return undefined;
}

async function toAiError(res: Response): Promise<AiError> {
  const text = await res.text().catch(() => "");
  const lower = text.toLowerCase();
  const ra = Number(res.headers.get("retry-after"));
  const m = text.match(/"retryDelay"\s*:\s*"(\d+)(?:\.\d+)?s"/);
  const retryAfterSec = m ? Number(m[1]) : Number.isFinite(ra) && ra > 0 ? ra : undefined;
  const short = text.slice(0, 240);
  if (res.status === 429 || /resource_exhausted|rate.?limit|quota/.test(lower)) {
    return new AiError("rate_limited", "Vượt giới hạn (429)", { retryAfterSec, daily: /perday|per_day|daily/.test(lower), status: res.status });
  }
  if (res.status === 401 || res.status === 403 || /api key not valid|api_key_invalid|invalid x-api-key|incorrect api key|permission_denied/.test(lower)) {
    return new AiError("invalid_key", `Key bị từ chối (${res.status})`, { status: res.status });
  }
  if (res.status === 404 || /not found|does not exist|not supported for generatecontent|model_not_found|no endpoints found/.test(lower)) {
    return new AiError("model_missing", `Model không tồn tại hoặc đã ngừng: ${short}`, { status: res.status });
  }
  if ([500, 502, 503, 504, 529].includes(res.status) || /unavailable|overloaded|high demand|internal error/.test(lower)) {
    return new AiError("overloaded", "Model đang quá tải", { retryAfterSec, status: res.status });
  }
  if (res.status === 402) return new AiError("rate_limited", "Hết tín dụng (402)", { daily: true, status: 402 });
  return new AiError("other", `Lỗi ${res.status}: ${short}`, { status: res.status });
}

/** Reads a text/event-stream body and yields the JSON payload of each `data:` line. */
async function* sse(res: Response): AsyncGenerator<any> {
  const reader = res.body!.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let idx: number;
    while ((idx = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (!data || data === "[DONE]") continue;
      try { yield JSON.parse(data); } catch { /* keep-alive or partial */ }
    }
  }
}

const OPENAI_BASE: Record<string, string> = {
  openai: "https://api.openai.com/v1",
  openrouter: "https://openrouter.ai/api/v1",
  deepseek: "https://api.deepseek.com",
};

/** Models that rejected our thinking setting: sent without it from then on (this tab). */
const noThinking = new Set<string>();

async function* streamTextRaw(r: StreamRequest): AsyncGenerator<string> {
  let res: Response;
  try {
    if (r.provider === "gemini") {
      const gem = (thinking?: Record<string, unknown>) => fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(r.model)}:streamGenerateContent?alt=sse`, {
        method: "POST", signal: r.signal,
        headers: { "Content-Type": "application/json", "x-goog-api-key": r.key },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: r.system }] },
          contents: [{ role: "user", parts: [{ text: r.user }] }],
          generationConfig: { temperature: r.temperature ?? 0.4, ...(r.json ? { responseMimeType: "application/json" } : {}), ...(thinking ? { thinkingConfig: { ...thinking, includeThoughts: true } } : {}) },
          safetySettings: ["HARM_CATEGORY_HARASSMENT", "HARM_CATEGORY_HATE_SPEECH", "HARM_CATEGORY_SEXUALLY_EXPLICIT", "HARM_CATEGORY_DANGEROUS_CONTENT"]
            // Fiction often has romance/violence: lowest blocking the API allows. Google still blocks some content itself.
            .map((category) => ({ category, threshold: "BLOCK_NONE" })),
        }),
      });
      const thinking = noThinking.has(r.model) ? undefined : geminiThinking(r.model);
      res = await gem(thinking);
      if (thinking && res.status === 400) {
        const t = await res.clone().text().catch(() => "");
        if (/thinking/i.test(t)) { noThinking.add(r.model); res = await gem(undefined); }
      }
    } else if (r.provider === "anthropic") {
      res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST", signal: r.signal,
        headers: { "Content-Type": "application/json", "x-api-key": r.key, "anthropic-version": "2023-06-01", "anthropic-dangerous-direct-browser-access": "true" },
        body: JSON.stringify({ model: r.model, max_tokens: 16000, stream: true, temperature: r.temperature ?? 0.4, system: r.system, messages: [{ role: "user", content: r.user }] }),
      });
    } else {
      res = await fetch(`${OPENAI_BASE[r.provider]}/chat/completions`, {
        method: "POST", signal: r.signal,
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${r.key}` },
        body: JSON.stringify({
          model: r.model, stream: true, ...(r.provider === "openai" || r.provider === "openrouter" || r.provider === "deepseek" ? { stream_options: { include_usage: true } } : {}),
          messages: [{ role: "system", content: r.system }, { role: "user", content: r.user }],
          ...(r.json ? { response_format: { type: "json_object" } } : {}),
        }),
      });
    }
  } catch (e: any) {
    if (e?.name === "AbortError") throw new AiError("aborted", "Đã dừng");
    throw new AiError("network", "Mất kết nối tới nhà cung cấp AI");
  }
  r.onMeta?.({ status: res.status });
  if (!res.ok) throw await toAiError(res);

  try {
    for await (const ev of sse(res)) {
      if (ev?.error) {
        const msg = JSON.stringify(ev.error).toLowerCase();
        if (/503|500|unavailable|overloaded|high demand/.test(msg)) throw new AiError("overloaded", "Model đang quá tải");
        if (/429|rate|quota|exhausted/.test(msg)) throw new AiError("rate_limited", "Vượt giới hạn (429)", { daily: /day/.test(msg) });
        throw new AiError("other", String(ev.error.message ?? "Lỗi AI"));
      }
      let delta = "";
      if (r.provider === "gemini") {
        const um = ev.usageMetadata;
        if (um) r.onMeta?.({ inputTokens: um.promptTokenCount, outputTokens: um.candidatesTokenCount, thoughtTokens: um.thoughtsTokenCount });
        const cand = ev.candidates?.[0];
        if (cand?.finishReason) r.onMeta?.({ finishReason: cand.finishReason });
        const parts = cand?.content?.parts ?? [];
        if (parts.some((p: any) => p.thought)) r.onMeta?.({ thinking: true });
        delta = parts.filter((p: any) => !p.thought).map((p: any) => p.text ?? "").join("");
        const reason = ev.promptFeedback?.blockReason || (/^(SAFETY|PROHIBITED_CONTENT|BLOCKLIST|SPII|RECITATION|IMAGE_SAFETY)$/.test(cand?.finishReason ?? "") ? cand.finishReason : "");
        if (reason) {
          if (delta) yield delta; // keep what was written before the block
          throw new AiError("blocked", `Gemini chặn nội dung (${reason})`);
        }
      } else if (r.provider === "anthropic") {
        if (ev.type === "content_block_delta" && ev.delta?.type === "text_delta") delta = ev.delta.text;
        if (ev.type === "message_start" && ev.message?.usage) r.onMeta?.({ inputTokens: ev.message.usage.input_tokens });
        if (ev.type === "message_delta") r.onMeta?.({ outputTokens: ev.usage?.output_tokens, finishReason: ev.delta?.stop_reason });
      } else {
        delta = ev.choices?.[0]?.delta?.content ?? "";
        if (ev.usage) r.onMeta?.({ inputTokens: ev.usage.prompt_tokens, outputTokens: ev.usage.completion_tokens, thoughtTokens: ev.usage.completion_tokens_details?.reasoning_tokens });
        if (ev.choices?.[0]?.finish_reason) r.onMeta?.({ finishReason: ev.choices[0].finish_reason });
      }
      if (delta) yield delta;
    }
  } catch (e: any) {
    if (e instanceof AiError) throw e;
    if (e?.name === "AbortError") throw new AiError("aborted", "Đã dừng");
    throw new AiError("network", "Kết nối bị ngắt giữa chừng");
  }
}

/**
 * Streams text deltas with timeouts: no first token within `firstTokenTimeoutMs` or a stall longer than
 * `idleTimeoutMs` aborts the request with AiError("timeout") so the caller can retry or switch model.
 */
export async function* streamText(r: StreamRequest): AsyncGenerator<string> {
  const ac = new AbortController();
  const onOuterAbort = () => ac.abort();
  r.signal?.addEventListener("abort", onOuterAbort, { once: true });
  const t0 = Date.now();
  let gotFirst = false, timedOut = "";
  let timer: ReturnType<typeof setTimeout> | null = null;
  const arm = (ms: number, why: string) => { if (timer) clearTimeout(timer); timer = setTimeout(() => { timedOut = why; ac.abort(); }, ms); };
  const firstMs = r.firstTokenTimeoutMs ?? 25_000;
  const hardCap = Math.max(firstMs, 45_000);
  arm(firstMs, "first");
  const onMeta = (m: StreamMeta) => {
    // Still alive while thinking, but never wait more than `hardCap` for the first text.
    if (m.thinking && !gotFirst) arm(Math.min(firstMs, Math.max(1000, hardCap - (Date.now() - t0))), "first");
    r.onMeta?.(m);
  };
  try {
    for await (const d of streamTextRaw({ ...r, signal: ac.signal, onMeta })) {
      if (!gotFirst) { gotFirst = true; r.onMeta?.({ firstTokenMs: Date.now() - t0 }); }
      arm(r.idleTimeoutMs ?? 30_000, "idle");
      yield d;
    }
  } catch (e) {
    if (timedOut && !r.signal?.aborted) {
      throw new AiError("timeout", timedOut === "first"
        ? `AI không trả chữ nào sau ${Math.round((Date.now() - t0) / 1000)} giây`
        : "AI ngừng trả chữ giữa chừng quá 30 giây");
    }
    throw e;
  } finally {
    if (timer) clearTimeout(timer);
    r.signal?.removeEventListener("abort", onOuterAbort);
  }
}

export async function completeText(r: StreamRequest): Promise<string> {
  let out = "";
  for await (const d of streamText(r)) out += d;
  return out;
}
