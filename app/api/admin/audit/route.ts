import { route } from "@/server/lib/http";
import { requireAdmin } from "@/server/services/auth";
import { adminDb } from "@/server/db/admin";

export const GET = route(async (req) => {
  await requireAdmin();
  const action = req.nextUrl.searchParams.get("action");
  const { audit, users } = await adminDb();
  const logs = await audit.find(action ? { action } : {}).sort({ createdAt: -1 }).limit(200).toArray();
  const ids = [...new Set(logs.map((l) => l.userId).filter(Boolean).map(String))];
  const us = await users.find({ _id: { $in: logs.map((l) => l.userId!).filter(Boolean) } }, { projection: { email: 1 } }).toArray();
  const emails = new Map(us.map((u) => [String(u._id), u.email]));
  void ids;
  return { logs: logs.map((l) => ({ id: String(l._id), action: l.action, user: l.userId ? emails.get(String(l.userId)) ?? String(l.userId) : null, ip: l.ip, meta: l.meta, createdAt: l.createdAt })) };
});
