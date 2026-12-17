import { route, body, oid, clientInfo, ApiError } from "@/server/lib/http";
import { getAuth } from "@/server/services/auth";
import { adminDb } from "@/server/db/admin";
import { apiKeyUpdateSchema } from "@/lib/schemas";
import { audit } from "@/server/services/audit";
import { publicKey } from "@/server/services/apiKeys";

type P = { id: string };

export const PATCH = route<P>(async (req, { id }) => {
  const a = await getAuth();
  const input = await body(req, apiKeyUpdateSchema);
  const { apiKeys } = await adminDb();
  const $set: Record<string, unknown> = { updatedAt: new Date() };
  for (const [k, v] of Object.entries(input)) if (v !== undefined) $set[k] = v;
  if (input.status === "active") { $set.cooldownUntil = null; $set.rateLimitHits = 0; }
  const k = await apiKeys.findOneAndUpdate({ _id: oid(id), userId: a.userId }, { $set }, { returnDocument: "after" });
  if (!k) throw new ApiError(404, "Không tìm thấy key.");
  return { key: publicKey(k) };
});

export const DELETE = route<P>(async (req, { id }) => {
  const a = await getAuth();
  const { apiKeys } = await adminDb();
  await apiKeys.deleteOne({ _id: oid(id), userId: a.userId });
  await audit("delete_api_key", a.userId, clientInfo(req), { keyId: id });
  return { ok: true };
});
