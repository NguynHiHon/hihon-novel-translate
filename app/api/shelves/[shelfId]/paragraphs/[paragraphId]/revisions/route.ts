import { route, oid } from "@/server/lib/http";
import { shelfCtx } from "@/server/lib/shelf";

type P = { shelfId: string; paragraphId: string };

export const GET = route<P>(async (_req, { shelfId, paragraphId }) => {
  const { u } = await shelfCtx(shelfId);
  const list = await u.revisions.find({ paragraphId: oid(paragraphId) }).sort({ createdAt: -1 }).limit(20).toArray();
  return { revisions: list.map((r) => ({ id: String(r._id), text: r.text, source: r.source, version: r.version, createdAt: r.createdAt })) };
});
