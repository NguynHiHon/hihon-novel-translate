import { route, clientInfo } from "@/server/lib/http";
import { getAuth } from "@/server/services/auth";
import { adminDb } from "@/server/db/admin";
import { decrypt } from "@/server/lib/crypto";
import { rateLimit } from "@/server/lib/rateLimit";
import { audit } from "@/server/services/audit";

/**
 * Hands the decrypted keys to the browser for one translation session (design §8.4).
 * The client keeps them in memory only and reports 429/401/403 back via /api/keys/:id/report.
 */
export const POST = route(async (req) => {
  const a = await getAuth();
  await rateLimit(`lease:${a.userId}`, 60, 3600);
  const { apiKeys } = await adminDb();
  const now = new Date();
  const list = await apiKeys.find({
    userId: a.userId,
    $or: [{ status: "active" }, { status: "rate_limited", cooldownUntil: { $lte: now } }],
  }).sort({ priority: 1 }).toArray();
  const waiting = await apiKeys.find({ userId: a.userId, status: "rate_limited", cooldownUntil: { $gt: now } }).sort({ cooldownUntil: 1 }).limit(1).next();
  if (list.length) await audit("lease_keys", a.userId, clientInfo(req), { count: list.length });
  return {
    keys: list.map((k) => ({
      id: String(k._id), provider: k.provider, key: decrypt(k.keyEnc), label: k.label,
      primaryModel: k.primaryModel, fallbackModel: k.fallbackModel, models: k.modelsCache?.models ?? [],
    })),
    nextAvailableAt: waiting?.cooldownUntil ?? null,
  };
});
