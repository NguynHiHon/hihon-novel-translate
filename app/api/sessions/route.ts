import { route } from "@/server/lib/http";
import { getAuth } from "@/server/services/auth";
import { adminDb } from "@/server/db/admin";

export const GET = route(async () => {
  const a = await getAuth();
  const { sessions } = await adminDb();
  const list = await sessions.find({ userId: a.userId, revokedAt: null, expiresAt: { $gt: new Date() } }).sort({ lastUsedAt: -1 }).toArray();
  return {
    sessions: list.map((s) => ({
      id: String(s._id), deviceName: s.deviceName, ip: s.ip, createdAt: s.createdAt, lastUsedAt: s.lastUsedAt,
      current: String(s._id) === String(a.sessionId),
    })),
  };
});
