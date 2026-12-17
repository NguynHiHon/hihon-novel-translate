import { z } from "zod";
import { route, body, oid } from "@/server/lib/http";
import { getAuth } from "@/server/services/auth";
import { adminDb } from "@/server/db/admin";

const schema = z.object({ ids: z.array(z.string()).max(100).optional() });

export const POST = route(async (req) => {
  const a = await getAuth();
  const { ids } = await body(req, schema);
  const { notifications } = await adminDb();
  const filter = ids?.length ? { userId: a.userId, _id: { $in: ids.map((i) => oid(i)) } } : { userId: a.userId, readAt: null };
  await notifications.updateMany(filter, { $set: { readAt: new Date() } });
  return { ok: true };
});
