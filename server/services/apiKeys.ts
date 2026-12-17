import "server-only";
import type { ApiKeyDoc } from "../db/admin";

export function publicKey(k: ApiKeyDoc) {
  return {
    id: String(k._id), provider: k.provider, label: k.label, keyLast4: k.keyLast4, status: k.status, priority: k.priority,
    cooldownUntil: k.cooldownUntil, lastError: k.lastError, lastErrorAt: k.lastErrorAt, lastUsedAt: k.lastUsedAt, usageCount: k.usageCount,
    primaryModel: k.primaryModel, fallbackModel: k.fallbackModel, models: k.modelsCache?.models ?? [], modelsFetchedAt: k.modelsCache?.fetchedAt,
  };
}

/** 60s, 120s, 240s... capped at 1h; a daily-quota error waits until next UTC midnight (Gemini resets at Pacific midnight; close enough + retry). */
export function cooldownFor(hits: number, retryAfterSec?: number, daily?: boolean) {
  if (daily) {
    const d = new Date();
    d.setUTCHours(24, 0, 0, 0);
    return d;
  }
  const sec = retryAfterSec && retryAfterSec > 0 ? retryAfterSec : Math.min(3600, 60 * 2 ** Math.min(hits, 6));
  return new Date(Date.now() + sec * 1000);
}
