import { route } from "@/server/lib/http";
import { getAuth } from "@/server/services/auth";
import { adminDb } from "@/server/db/admin";

export const GET = route(async () => {
  const a = await getAuth();
  const { notifications } = await adminDb();
  const list = await notifications.find({ userId: a.userId }).sort({ createdAt: -1 }).limit(50).toArray();
  return {
    unread: list.filter((n) => !n.readAt).length,
    notifications: list.map((n) => ({ id: String(n._id), type: n.type, title: n.title, body: n.body, url: n.url, readAt: n.readAt, createdAt: n.createdAt })),
  };
});
