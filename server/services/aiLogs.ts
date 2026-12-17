import "server-only";
import { ObjectId, type Filter } from "mongodb";
import { adminDb, type AiLogDoc } from "../db/admin";

/** Server-side log entry (key validation). Best effort: never breaks the request. */
export async function logAiCall(entry: Omit<AiLogDoc, "_id" | "createdAt">) {
  try { const { aiLogs } = await adminDb(); await aiLogs.insertOne({ ...entry, createdAt: new Date() }); } catch { /* ignore */ }
}

export interface AiLogQuery { userId?: ObjectId | null; days: number; purpose?: string; ok?: boolean; model?: string; chapterId?: string; page: number }

export async function queryAiLogs(q: AiLogQuery) {
  const { aiLogs, users } = await adminDb();
  const since = new Date(Date.now() - q.days * 86400_000);
  const match: Filter<AiLogDoc> = { createdAt: { $gte: since } };
  if (q.userId) match.userId = q.userId;
  if (q.purpose) match.purpose = q.purpose as AiLogDoc["purpose"];
  if (q.ok !== undefined) match.ok = q.ok;
  if (q.model) match.model = q.model;
  if (q.chapterId) match.chapterId = q.chapterId;
  const sumFields = {
    calls: { $sum: 1 }, ok: { $sum: { $cond: ["$ok", 1, 0] } },
    inputTokens: { $sum: { $ifNull: ["$inputTokens", 0] } }, outputTokens: { $sum: { $ifNull: ["$outputTokens", 0] } },
    thoughtTokens: { $sum: { $ifNull: ["$thoughtTokens", 0] } },
    paragraphs: { $sum: { $ifNull: ["$paragraphsTranslated", 0] } }, latencyMs: { $avg: "$latencyMs" },
  };
  const PAGE = 50;
  const [agg] = await aiLogs.aggregate<any>([
    { $match: match },
    { $facet: {
      totals: [{ $group: { _id: null, ...sumFields } }],
      byModel: [{ $group: { _id: "$model", ...sumFields } }, { $sort: { calls: -1 } }, { $limit: 20 }],
      byPurpose: [{ $group: { _id: "$purpose", ...sumFields } }, { $sort: { calls: -1 } }],
      byError: [{ $match: { ok: false } }, { $group: { _id: { $ifNull: ["$errorKind", "other"] }, calls: { $sum: 1 } } }, { $sort: { calls: -1 } }],
      byDay: [{ $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt", timezone: "+07:00" } }, ...sumFields } }, { $sort: { _id: -1 } }, { $limit: 31 }],
      items: [{ $sort: { createdAt: -1 } }, { $skip: q.page * PAGE }, { $limit: PAGE }],
      count: [{ $count: "n" }],
    } },
  ]).toArray();
  const ids = [...new Set((agg.items as AiLogDoc[]).map((i) => String(i.userId)))];
  const emails = q.userId ? new Map<string, string>() : new Map((await users.find({ _id: { $in: ids.map((i) => new ObjectId(i)) } }, { projection: { email: 1 } }).toArray()).map((u) => [String(u._id), u.email]));
  const row = (r: any) => ({ key: r._id, calls: r.calls, ok: r.ok, inputTokens: r.inputTokens, outputTokens: r.outputTokens, thoughtTokens: r.thoughtTokens, paragraphs: r.paragraphs, avgLatencyMs: Math.round(r.latencyMs ?? 0) });
  return {
    totals: agg.totals[0] ? row(agg.totals[0]) : { calls: 0, ok: 0, inputTokens: 0, outputTokens: 0, thoughtTokens: 0, paragraphs: 0, avgLatencyMs: 0 },
    byModel: agg.byModel.map(row), byPurpose: agg.byPurpose.map(row), byDay: agg.byDay.map(row),
    byError: agg.byError.map((r: any) => ({ key: r._id, calls: r.calls })),
    total: agg.count[0]?.n ?? 0, pageSize: PAGE,
    items: (agg.items as AiLogDoc[]).map(({ _id, userId, ...r }) => ({ id: String(_id), user: emails.get(String(userId)), ...r })),
  };
}
