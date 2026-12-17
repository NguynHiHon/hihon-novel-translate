import "server-only";
import * as webpushNs from "web-push";

// CJS module: the default export is missing under some bundlers.
const webpush: typeof import("web-push") = (webpushNs as any).default ?? webpushNs;
import type { ObjectId } from "mongodb";
import { adminDb } from "../db/admin";
import { env } from "../env";

let vapidSet = false;
function push() {
  const v = env.vapid;
  if (!v) return null;
  if (!vapidSet) { webpush.setVapidDetails(v.subject, v.publicKey, v.privateKey); vapidSet = true; }
  return webpush;
}

export type NotificationType = "account_approved" | "account_rejected" | "new_device" | "device_signed_out" | "job_done" | "key_invalid" | "signup_pending";

/** Stores an in-app notification and sends Web Push to every device of the user (best effort). */
export async function notify(userId: ObjectId, n: { type: NotificationType; title: string; body: string; url?: string }) {
  const { notifications, pushSubs } = await adminDb();
  await notifications.insertOne({ userId, ...n, readAt: null, createdAt: new Date() });
  let wp: ReturnType<typeof push> = null;
  try { wp = push(); } catch (e) { console.error("[push] VAPID config invalid", e); }
  if (!wp) return;
  const subs = await pushSubs.find({ userId }).toArray();
  await Promise.all(subs.map(async (s) => {
    try {
      await wp.sendNotification({ endpoint: s.endpoint, keys: s.keys }, JSON.stringify({ title: n.title, body: n.body, url: n.url || "/" }), { TTL: 24 * 3600 });
    } catch (e: any) {
      if (e?.statusCode === 404 || e?.statusCode === 410) await pushSubs.deleteOne({ _id: s._id });
      else console.warn("[push] failed", e?.statusCode);
    }
  }));
}

export async function notifyAdmins(n: { type: NotificationType; title: string; body: string; url?: string }) {
  try {
    const { users } = await adminDb();
    const admins = await users.find({ role: "admin", status: "approved" }, { projection: { _id: 1 } }).toArray();
    await Promise.all(admins.map((a) => notify(a._id, n)));
  } catch (e) {
    console.error("[notify] admins failed", e);
  }
}
