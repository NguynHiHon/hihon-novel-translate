import { ObjectId } from "mongodb";
import { route, body, clientInfo, ApiError } from "@/server/lib/http";
import { getAuth } from "@/server/services/auth";
import { adminDb } from "@/server/db/admin";
import { apiKeyCreateSchema } from "@/lib/schemas";
import { encrypt } from "@/server/lib/crypto";
import { audit } from "@/server/services/audit";
import { rateLimit } from "@/server/lib/rateLimit";
import { logAiCall } from "@/server/services/aiLogs";
import { identifyKey, suggestModels, ProviderHttpError } from "@/lib/ai/providers";
import { publicKey } from "@/server/services/apiKeys";

export const GET = route(async () => {
  const a = await getAuth();
  const { apiKeys } = await adminDb();
  const list = await apiKeys.find({ userId: a.userId }).sort({ priority: 1, createdAt: 1 }).toArray();
  return { keys: list.map(publicKey) };
});

export const POST = route(async (req) => {
  const a = await getAuth();
  await rateLimit(`addkey:${a.userId}`, 20, 3600);
  const input = await body(req, apiKeyCreateSchema);
  const { apiKeys } = await adminDb();
  if ((await apiKeys.countDocuments({ userId: a.userId })) >= 20) throw new ApiError(400, "Tối đa 20 key.");
  let found;
  const t0 = Date.now();
  try {
    found = await identifyKey(input.key, input.provider);
    void logAiCall({ userId: a.userId, purpose: "validate_key", provider: found.provider, model: "list-models", keyLabel: `…${input.key.slice(-4)}`, ok: true, latencyMs: Date.now() - t0 });
  } catch (e) {
    void logAiCall({ userId: a.userId, purpose: "validate_key", provider: input.provider ?? "?", model: "list-models", keyLabel: `…${input.key.slice(-4)}`, ok: false, status: e instanceof ProviderHttpError ? e.status : undefined, error: e instanceof ProviderHttpError ? e.message.slice(0, 200) : "check failed", latencyMs: Date.now() - t0 });
    throw new ApiError(400, e instanceof ProviderHttpError ? e.message : "Không kiểm tra được key.", "key_check_failed");
  }
  const last = await apiKeys.find({ userId: a.userId }).sort({ priority: -1 }).limit(1).next();
  const s = suggestModels(found.provider, found.models);
  const now = new Date();
  const doc = {
    _id: new ObjectId(), userId: a.userId, provider: found.provider, keyEnc: encrypt(input.key), keyLast4: input.key.slice(-4),
    label: input.label || `Key ${found.provider} …${input.key.slice(-4)}`, status: "active" as const, priority: (last?.priority ?? -1) + 1,
    cooldownUntil: null, rateLimitHits: 0, usageCount: 0, primaryModel: s.primary, fallbackModel: s.fallback,
    modelsCache: { models: found.models, fetchedAt: now }, createdAt: now, updatedAt: now,
  };
  await apiKeys.insertOne(doc);
  await audit("add_api_key", a.userId, clientInfo(req), { provider: found.provider, keyId: String(doc._id) });
  return { key: publicKey(doc) };
});
