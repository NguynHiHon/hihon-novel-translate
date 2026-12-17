import { route, body, oid, clientInfo } from "@/server/lib/http";
import { getAuth } from "@/server/services/auth";
import { adminDb } from "@/server/db/admin";
import { keyReportSchema } from "@/lib/schemas";
import { cooldownFor } from "@/server/services/apiKeys";
import { audit } from "@/server/services/audit";
import { notify } from "@/server/services/notify";

/** Client reports what happened with a leased key so rotation state is shared across devices. */
export const POST = route<{ id: string }>(async (req, { id }) => {
  const a = await getAuth();
  const r = await body(req, keyReportSchema);
  const { apiKeys } = await adminDb();
  const k = await apiKeys.findOne({ _id: oid(id), userId: a.userId });
  if (!k) return { ok: true };
  const now = new Date();
  if (r.kind === "ok") {
    await apiKeys.updateOne({ _id: k._id }, { $set: { lastUsedAt: now, rateLimitHits: 0, ...(k.status === "rate_limited" ? { status: "active", cooldownUntil: null } : {}) }, $inc: { usageCount: 1 } });
  } else if (r.kind === "rate_limited") {
    await apiKeys.updateOne({ _id: k._id }, {
      $set: { status: "rate_limited", cooldownUntil: cooldownFor(k.rateLimitHits, r.retryAfterSec, r.daily), lastError: r.daily ? "Hết hạn mức ngày (429)" : "Vượt giới hạn (429)", lastErrorAt: now },
      $inc: { rateLimitHits: 1 },
    });
  } else if (r.kind === "invalid") {
    if (k.status !== "invalid") {
      await apiKeys.updateOne({ _id: k._id }, { $set: { status: "invalid", lastError: r.message?.slice(0, 120) || "Key bị từ chối (401/403)", lastErrorAt: now } });
      await audit("key_invalid", a.userId, clientInfo(req), { keyId: id, provider: k.provider });
      await notify(a.userId, { type: "key_invalid", title: "API key không còn dùng được", body: `${k.label} (…${k.keyLast4}) bị từ chối. Hãy thay key trong Cài đặt.`, url: "/settings?tab=keys" });
    }
  } else if (r.kind === "model_missing") {
    await apiKeys.updateOne({ _id: k._id }, { $set: { lastError: r.message?.slice(0, 120) || "Model không tồn tại", lastErrorAt: now } });
  }
  return { ok: true };
});
