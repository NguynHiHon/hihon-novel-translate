import { route, oid, ApiError } from "@/server/lib/http";
import { getAuth } from "@/server/services/auth";
import { adminDb } from "@/server/db/admin";
import { decrypt } from "@/server/lib/crypto";
import { logAiCall } from "@/server/services/aiLogs";
import { listModels, ProviderHttpError, type Provider } from "@/lib/ai/providers";
import { publicKey } from "@/server/services/apiKeys";
import { rateLimit } from "@/server/lib/rateLimit";

/** "Kiểm tra lại": re-validates the key and refreshes its model list. Brings an invalid key back if it works now. */
export const POST = route<{ id: string }>(async (_req, { id }) => {
  const a = await getAuth();
  await rateLimit(`keyrefresh:${a.userId}`, 30, 3600);
  const { apiKeys } = await adminDb();
  const k = await apiKeys.findOne({ _id: oid(id), userId: a.userId });
  if (!k) throw new ApiError(404, "Không tìm thấy key.");
  const now = new Date();
  const t0 = Date.now();
  const log = (ok: boolean, status?: number) => logAiCall({ userId: a.userId, purpose: "validate_key", provider: k.provider, model: "list-models", keyId: String(k._id), keyLabel: k.label, ok, status, latencyMs: Date.now() - t0 });
  try {
    const models = await listModels(k.provider as Provider, decrypt(k.keyEnc));
    void log(true);
    const $set: Record<string, unknown> = { modelsCache: { models, fetchedAt: now }, updatedAt: now };
    if (k.status === "invalid") { $set.status = "active"; $set.lastError = null; }
    const updated = await apiKeys.findOneAndUpdate({ _id: k._id }, { $set }, { returnDocument: "after" });
    return { key: publicKey(updated!) };
  } catch (e) {
    const st = e instanceof ProviderHttpError ? e.status : 0;
    void log(false, st || undefined);
    if (st === 401 || st === 403) {
      const updated = await apiKeys.findOneAndUpdate({ _id: k._id }, { $set: { status: "invalid", lastError: `HTTP ${st}`, lastErrorAt: now } }, { returnDocument: "after" });
      return { key: publicKey(updated!) };
    }
    throw new ApiError(502, "Không liên lạc được nhà cung cấp, thử lại sau.");
  }
});
