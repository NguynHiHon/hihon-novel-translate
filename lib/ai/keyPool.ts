"use client";
import { api } from "@/lib/api";
import { useLocalKeys } from "@/stores/keys";
import type { Provider } from "./providers";
import type { AiError } from "./stream";

export interface PoolKey {
  id: string; provider: Provider; key: string; label: string; source: "server" | "browser";
  primaryModel?: string; fallbackModel?: string; models: string[];
  /** Local state for this translation session. */
  cooldownUntil?: number; invalid?: boolean; modelIdx: number; overloaded?: boolean;
}

// Models that just timed out (no text for 25s+) are skipped for 15 minutes, across runs in this browser.
const SLOW_KEY = "hihon-slow-models";
const SLOW_MS = 15 * 60_000;
function slowMap(): Record<string, number> {
  try { return JSON.parse(localStorage.getItem(SLOW_KEY) || "{}"); } catch { return {}; }
}
export function markSlow(model: string) {
  try { const m = slowMap(); m[model] = Date.now() + SLOW_MS; localStorage.setItem(SLOW_KEY, JSON.stringify(m)); } catch { /* private mode */ }
}
function isSlow(model: string) { return (slowMap()[model] ?? 0) > Date.now(); }
function unmarkSlow(model: string) {
  try { const m = slowMap(); delete m[model]; localStorage.setItem(SLOW_KEY, JSON.stringify(m)); } catch { /* ignore */ }
}

/** Keys for one translation session. Server keys live in memory only (design §8.4). */
export class KeyPool {
  keys: PoolKey[] = [];
  nextAvailableAt: number | null = null;
  sawOverload = false;
  speedFirst = false;
  /** Re-translating drafts: never use Lite models (unless the key has nothing else). */
  strictQuality = false;

  static async load(opts: { speedFirst?: boolean; strictQuality?: boolean } = {}): Promise<KeyPool> {
    const pool = new KeyPool();
    pool.strictQuality = !!opts.strictQuality;
    pool.speedFirst = !!opts.speedFirst;
    const res = await api<{ keys: any[]; nextAvailableAt: string | null }>("/api/keys/lease", { method: "POST", body: {} }).catch(() => ({ keys: [], nextAvailableAt: null }));
    pool.keys.push(...res.keys.map((k) => ({ ...k, source: "server" as const, modelIdx: 0 })));
    if (res.nextAvailableAt) pool.nextAvailableAt = new Date(res.nextAvailableAt).getTime();
    const now = Date.now();
    for (const k of useLocalKeys.getState().keys) {
      if (k.status === "invalid") continue;
      if (k.status === "rate_limited" && (k.cooldownUntil ?? 0) > now) {
        pool.nextAvailableAt = Math.min(pool.nextAvailableAt ?? Infinity, k.cooldownUntil!);
        continue;
      }
      pool.keys.push({ ...k, source: "browser", modelIdx: 0 });
    }
    return pool;
  }

  /** Models to try for a key, in order: primary, fallback, then the newest models from the list. */
  modelsOf(k: PoolKey, opts: { all?: boolean } = {}): string[] {
    // Primary + fallback chosen by the user; one more from the list only when nothing was chosen.
    let chosen = [k.primaryModel, k.fallbackModel].filter(Boolean) as string[];
    if (k.provider === "gemini") {
      const stable = k.models.filter((m) => !/exp|preview/.test(m));
      const pick = (re: RegExp, not?: RegExp) => stable.find((m) => re.test(m) && !(not && not.test(m))) ?? k.models.find((m) => re.test(m) && !(not && not.test(m)));
      const lite = pick(/flash-lite/);
      const flash = pick(/flash/, /lite|thinking|image|tts|audio|live/);
      if (this.speedFirst) {
        // "Tốc độ": Flash-Lite first, the user's models after it.
        if (lite) chosen = [lite, ...chosen];
      } else {
        // "Chất lượng": a full Flash (or the user's non-Lite model) first, then another Flash version
        // (often less busy), Lite as the fast last resort.
        const main = chosen.find((m) => !/lite/.test(m)) ?? flash;
        const ver = (m?: string) => m?.match(/\d+(\.\d+)?/)?.[0];
        const otherFlash = stable.find((m) => /flash/.test(m) && !/lite|thinking|image|tts|audio|live/.test(m) && ver(m) !== ver(main));
        // Order: user's main model → user's fallback (e.g. a Pro) → another Flash → Lite (draft) last.
        const userFallback = chosen.find((m) => m !== main && !/lite/.test(m));
        chosen = [main, userFallback, otherFlash, lite].filter(Boolean) as string[];
      }
      let list = [...new Set(chosen)];
      if (this.strictQuality && list.some((m) => !/lite/.test(m))) list = list.filter((m) => !/lite/.test(m));
      if (opts.all) return list.slice(0, 4);
      const fast = list.filter((m) => !isSlow(m));
      return (fast.length ? fast : list).slice(0, 4);
    }
    return [...new Set(chosen.length >= 2 ? chosen : [...chosen, ...k.models.slice(0, 2)])].slice(0, 3);
  }

  /** True when `model` is a Lite fallback while the user asked for quality. */
  isDraftModel(k: PoolKey, model: string): boolean {
    return !this.speedFirst && /lite/.test(model) && !/lite/.test(this.preferredOf(k) ?? "");
  }

  /** The model this key would use if nothing were slow or failing. */
  preferredOf(k: PoolKey): string | undefined { return this.modelsOf(k, { all: true })[0]; }

  /** Give the preferred model another chance after running on a fallback (Google may have recovered). */
  probePreferred(): string | null {
    const pick = this.current();
    if (!pick) return null;
    const pref = this.preferredOf(pick.key);
    if (!pref || pref === pick.model) return null;
    unmarkSlow(pref);
    pick.key.modelIdx = 0; pick.key.overloaded = false;
    return this.current()?.model === pref ? pref : null;
  }

  current(): { key: PoolKey; model: string } | null {
    const now = Date.now();
    for (const k of this.keys) {
      if (k.invalid || (k.cooldownUntil ?? 0) > now) continue;
      const models = this.modelsOf(k);
      if (k.modelIdx >= models.length) continue;
      return { key: k, model: models[k.modelIdx] };
    }
    return null;
  }

  /** True when nothing is usable only because models are overloaded (worth waiting and retrying). */
  onlyOverloaded(): boolean {
    return !this.current() && this.keys.some((k) => k.overloaded && !k.invalid);
  }

  /** Give overloaded keys their model list back (after a pause). */
  resetOverload() {
    for (const k of this.keys) if (k.overloaded) { k.overloaded = false; k.modelIdx = 0; }
  }

  earliestRetry(): number | null {
    const times = this.keys.filter((k) => !k.invalid && k.cooldownUntil).map((k) => k.cooldownUntil!);
    if (this.nextAvailableAt) times.push(this.nextAvailableAt);
    return times.length ? Math.min(...times) : null;
  }

  /** Applies an error to the key and tells the server (or the local store). Returns a status message for the UI. */
  async fail(k: PoolKey, err: AiError): Promise<string> {
    if (err.kind === "rate_limited") {
      // Gemini quotas are per model: try the key's next model before putting the whole key on cooldown.
      const models = this.modelsOf(k);
      if (k.modelIdx + 1 < models.length) {
        const from = models[k.modelIdx];
        k.modelIdx++;
        return `${from} hết lượt (429), chuyển sang ${models[k.modelIdx]}…`;
      }
      k.modelIdx = 0; // after the cooldown the key starts again from its primary model
      const sec = err.opts.daily ? 6 * 3600 : Math.max(30, err.opts.retryAfterSec ?? 60);
      k.cooldownUntil = Date.now() + sec * 1000;
      this.report(k, { kind: "rate_limited", retryAfterSec: err.opts.retryAfterSec, daily: err.opts.daily });
      return `${k.label} bị giới hạn, đang đổi sang key khác…`;
    }
    if (err.kind === "invalid_key") {
      k.invalid = true;
      this.report(k, { kind: "invalid", message: err.message });
      return `${k.label} không hợp lệ, đang đổi key…`;
    }
    if (err.kind === "timeout") {
      // Remember the slow model: it drops out of modelsOf(), so the same index now points to the next model.
      const models = this.modelsOf(k);
      const from = models[k.modelIdx];
      if (from) markSlow(from);
      const after = this.modelsOf(k);
      if (after.length === models.length) k.modelIdx++; // nothing else left to drop: move on
      const to = after[k.modelIdx];
      if (!to) k.overloaded = true;
      return to ? `${from} trả lời quá chậm, bỏ qua model này 15 phút, chuyển sang ${to}…` : `${from} quá chậm, thử key khác…`;
    }
    if (err.kind === "overloaded") {
      this.sawOverload = true;
      // Temporary: switch to the next model for this session only, nothing is reported to the server.
      const from = this.modelsOf(k)[k.modelIdx];
      k.modelIdx++;
      const to = this.modelsOf(k)[k.modelIdx];
      if (!to) k.overloaded = true;
      return to ? `Model ${from} đang quá tải, chuyển sang ${to}…` : `${from} đang quá tải, thử key khác…`;
    }
    if (err.kind === "model_missing") {
      const from = this.modelsOf(k)[k.modelIdx];
      k.modelIdx++;
      this.report(k, { kind: "model_missing", message: `${from}: ${err.message}`.slice(0, 280) });
      const to = this.modelsOf(k)[k.modelIdx];
      return to ? `Model ${from} không dùng được, chuyển sang ${to}…` : `${k.label}: không còn model dùng được.`;
    }
    return err.message;
  }

  ok(k: PoolKey) {
    if ((k as any)._reportedOk) return;
    (k as any)._reportedOk = true;
    this.report(k, { kind: "ok" });
  }

  private report(k: PoolKey, body: { kind: string; retryAfterSec?: number; daily?: boolean; message?: string }) {
    if (k.source === "server") {
      void api(`/api/keys/${k.id}/report`, { method: "POST", body }).catch(() => {});
    } else {
      const upd = useLocalKeys.getState().update;
      if (body.kind === "rate_limited") upd(k.id, { status: "rate_limited", cooldownUntil: k.cooldownUntil, lastError: "429" });
      if (body.kind === "invalid") upd(k.id, { status: "invalid", lastError: body.message });
      if (body.kind === "ok") upd(k.id, { status: "active", cooldownUntil: undefined });
    }
  }
}
