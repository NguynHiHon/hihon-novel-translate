import { route, body, clientInfo } from "@/server/lib/http";
import { getAuth } from "@/server/services/auth";
import { adminDb } from "@/server/db/admin";
import { pushSubSchema } from "@/lib/schemas";
import { z } from "zod";

export const POST = route(async (req) => {
  const a = await getAuth();
  const sub = await body(req, pushSubSchema);
  const { pushSubs } = await adminDb();
  await pushSubs.updateOne({ endpoint: sub.endpoint },
    { $set: { userId: a.userId, sessionId: a.sessionId, keys: sub.keys, userAgent: clientInfo(req).userAgent }, $setOnInsert: { createdAt: new Date() } }, { upsert: true });
  return { ok: true };
});

export const DELETE = route(async (req) => {
  const a = await getAuth();
  const { endpoint } = await body(req, z.object({ endpoint: z.string().max(1000) }));
  const { pushSubs } = await adminDb();
  await pushSubs.deleteOne({ endpoint, userId: a.userId });
  return { ok: true };
});
