import { route } from "@/server/lib/http";
import { requireAdmin } from "@/server/services/auth";
import { adminDb } from "@/server/db/admin";

export const GET = route(async (req) => {
  await requireAdmin();
  const status = req.nextUrl.searchParams.get("status");
  const { users } = await adminDb();
  const filter = status && ["pending", "approved", "rejected", "locked"].includes(status) ? { status: status as any } : {};
  const list = await users.find(filter, { projection: { passwordHash: 0 } }).sort({ createdAt: -1 }).limit(200).toArray();
  return { users: list.map((u) => ({ id: String(u._id), email: u.email, displayName: u.displayName, role: u.role, status: u.status, createdAt: u.createdAt, lastLoginAt: u.lastLoginAt })) };
});
