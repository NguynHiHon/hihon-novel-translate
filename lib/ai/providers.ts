// Provider detection and model listing. Plain fetch, so it runs on the server (validation) and in the browser.

export type Provider = "gemini" | "openai" | "anthropic" | "openrouter" | "deepseek";
export const PROVIDER_LABELS: Record<Provider, string> = {
  gemini: "Google Gemini", openai: "OpenAI", anthropic: "Anthropic Claude", openrouter: "OpenRouter", deepseek: "DeepSeek",
};

/** Guess from the key prefix. Returns several candidates when the prefix is shared (plain `sk-`). */
export function detectProviders(key: string): Provider[] {
  const k = key.trim();
  if (k.startsWith("AIza")) return ["gemini"];
  if (k.startsWith("sk-ant-")) return ["anthropic"];
  if (k.startsWith("sk-or-")) return ["openrouter"];
  if (k.startsWith("sk-proj-") || k.startsWith("sk-svcacct-")) return ["openai"];
  if (k.startsWith("sk-")) return ["openai", "deepseek"];
  return [];
}

export class ProviderHttpError extends Error {
  constructor(public status: number, message: string, public retryAfterSec?: number) { super(message); }
}

async function getJson(url: string, headers: Record<string, string>, signal?: AbortSignal) {
  const res = await fetch(url, { headers, signal, cache: "no-store" });
  if (!res.ok) {
    const ra = Number(res.headers.get("retry-after"));
    const text = await res.text().catch(() => "");
    // Google answers 400 API_KEY_INVALID for a bad key: treat it as 401.
    const status = res.status === 400 && /api_key_invalid|api key not valid/i.test(text) ? 401 : res.status;
    throw new ProviderHttpError(status, `${res.status} ${text.slice(0, 200)}`, Number.isFinite(ra) ? ra : undefined);
  }
  return res.json();
}

/** Sort newest first by the first version number found in the id (gemini-3.1-flash > gemini-2.5-pro). */
function versionOf(id: string) {
  const m = id.match(/(\d+(?:\.\d+)?)/);
  return m ? Number.parseFloat(m[1]) : 0;
}
function sortModels(ids: string[]) {
  const rank = (id: string) => (/preview|exp|latest/.test(id) ? 1 : 0);
  return [...new Set(ids)].sort((a, b) => versionOf(b) - versionOf(a) || rank(a) - rank(b) || a.localeCompare(b));
}
const NOT_TEXT = /embed|tts|audio|image|imagen|vision-only|live|realtime|transcribe|whisper|dall-e|moderation|search|computer-use|robotics|veo|aqa|native-audio|lyria/i;

/** Lists text-generation models the key can use. Throws ProviderHttpError on 401/403 (bad key). */
export async function listModels(provider: Provider, key: string, signal?: AbortSignal): Promise<string[]> {
  switch (provider) {
    case "gemini": {
      const j = await getJson("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000", { "x-goog-api-key": key }, signal);
      const ids = (j.models ?? [])
        .filter((m: any) => (m.supportedGenerationMethods ?? []).includes("generateContent"))
        .map((m: any) => String(m.name).replace(/^models\//, ""))
        .filter((id: string) => id.startsWith("gemini") && !NOT_TEXT.test(id));
      return sortModels(ids);
    }
    case "openai":
    case "deepseek": {
      const base = provider === "openai" ? "https://api.openai.com/v1" : "https://api.deepseek.com";
      const j = await getJson(`${base}/models`, { Authorization: `Bearer ${key}` }, signal);
      const ids = (j.data ?? []).map((m: any) => String(m.id))
        .filter((id: string) => (provider === "deepseek" || /^(gpt|o\d|chatgpt)/.test(id)) && !NOT_TEXT.test(id));
      return sortModels(ids);
    }
    case "openrouter": {
      // /models is public, so validate the key first.
      await getJson("https://openrouter.ai/api/v1/key", { Authorization: `Bearer ${key}` }, signal);
      const j = await getJson("https://openrouter.ai/api/v1/models", {}, signal);
      return (j.data ?? []).map((m: any) => String(m.id)).filter((id: string) => !NOT_TEXT.test(id)).slice(0, 300);
    }
    case "anthropic": {
      const j = await getJson("https://api.anthropic.com/v1/models?limit=100", {
        "x-api-key": key, "anthropic-version": "2023-06-01", "anthropic-dangerous-direct-browser-access": "true",
      }, signal);
      return (j.data ?? []).map((m: any) => String(m.id)); // already newest first
    }
  }
}

/** Default pick: newest Flash for speed/cost, newest Pro as fallback (Gemini); otherwise first two. */
export function suggestModels(provider: Provider, models: string[]): { primary?: string; fallback?: string } {
  const stable = models.filter((m) => !/exp|preview/.test(m));
  const pool = stable.length ? stable : models;
  if (provider === "gemini") {
    // Speed first: Flash-Lite translates light novels well and answers several times faster; Flash is the fallback.
    const lite = pool.find((m) => /flash-lite/.test(m));
    const flash = pool.find((m) => /flash/.test(m) && !/lite|thinking|image|tts|audio|live/.test(m)) ?? pool.find((m) => /flash/.test(m) && m !== lite);
    const pro = pool.find((m) => /pro/.test(m));
    const primary = lite ?? flash ?? pool[0];
    return { primary, fallback: (lite ? flash : pro) ?? pool.find((m) => m !== primary) };
  }
  if (provider === "anthropic") {
    return { primary: pool.find((m) => /sonnet/.test(m)) ?? pool[0], fallback: pool.find((m) => /haiku/.test(m)) ?? pool[1] };
  }
  return { primary: pool[0], fallback: pool[1] };
}

/** Finds the provider for a key by trying each candidate's list-models endpoint. */
export async function identifyKey(key: string, forced?: Provider): Promise<{ provider: Provider; models: string[] }> {
  const candidates = forced ? [forced] : detectProviders(key);
  if (!candidates.length) throw new ProviderHttpError(400, "Không nhận ra loại key. Hãy chọn nhà cung cấp.");
  let last: unknown;
  for (const p of candidates) {
    try {
      return { provider: p, models: await listModels(p, key) };
    } catch (e) {
      last = e;
    }
  }
  const status = last instanceof ProviderHttpError ? last.status : 400;
  throw new ProviderHttpError(status, status === 401 || status === 403 ? "Key không hợp lệ hoặc đã bị thu hồi." : candidates.length > 1 ? "Không xác định được nhà cung cấp, hãy chọn thủ công." : "Không kiểm tra được key.");
}
