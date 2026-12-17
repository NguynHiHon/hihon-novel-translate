import { route, oid, clientInfo } from "@/server/lib/http";
import { getAuth, forgetSessionCache } from "@/server/services/auth";
import { adminDb } from "@/server/db/admin";
import { audit } from "@/server/services/audit";

export const DELETE = route<{ id: string }>(async (req, { id }) => {
  const a = await getAuth();
  const sid = oid(id);
  const { sessions, pushSubs } = await adminDb();
  await sessions.updateOne({ _id: sid, userId: a.userId }, { $set: { revokedAt: new Date(), revokeReason: "user_revoked" } });
  await pushSubs.deleteMany({ sessionId: sid });
  forgetSessionCache(id);
  await audit("revoke_session", a.userId, clientInfo(req), { sessionId: id });
  return { ok: true };
});
