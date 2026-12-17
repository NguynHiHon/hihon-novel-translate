import { z } from "zod";
import { SOURCE_SITE_IDS } from "./sources";

export const registerSchema = z.object({
  email: z.email("Email không hợp lệ").max(200),
  password: z.string().min(8, "Mật khẩu tối thiểu 8 ký tự").max(200),
  displayName: z.string().trim().min(1, "Nhập tên hiển thị").max(60),
  push: z.object({ endpoint: z.url(), keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }) }).optional(),
});
export const loginSchema = z.object({ email: z.email().max(200), password: z.string().min(1).max(200) });

export const pushSubSchema = z.object({
  endpoint: z.url().max(1000),
  keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }),
});

export const bookshelfCreateSchema = z.object({
  name: z.string().trim().min(1).max(60),
  mongoUri: z.string().trim().regex(/^mongodb(\+srv)?:\/\//, "Connection string phải bắt đầu bằng mongodb:// hoặc mongodb+srv://").max(1000),
  /** Empty = auto: <APP_DB_PREFIX>_Data_<tên tủ sách>. */
  dbName: z.string().trim().regex(/^[A-Za-z0-9_-]{1,38}$/, "Tên database chỉ gồm chữ, số, _ và - (tối đa 38 ký tự)").optional().or(z.literal("")),
});

export const apiKeyCreateSchema = z.object({
  key: z.string().trim().min(10).max(500),
  label: z.string().trim().max(60).optional(),
  provider: z.enum(["gemini", "openai", "anthropic", "openrouter", "deepseek"]).optional(),
});
export const apiKeyUpdateSchema = z.object({
  label: z.string().trim().max(60).optional(),
  priority: z.number().int().min(0).max(1000).optional(),
  status: z.enum(["active", "disabled"]).optional(),
  primaryModel: z.string().max(120).optional(),
  fallbackModel: z.string().max(120).optional(),
});
export const keyReportSchema = z.object({
  kind: z.enum(["rate_limited", "invalid", "ok", "model_missing"]),
  retryAfterSec: z.number().int().min(0).max(48 * 3600).optional(),
  daily: z.boolean().optional(),
  message: z.string().max(300).optional(),
});

export const GENRES = ["doi_thuong", "standard", "tien_hiep", "ngon_tinh", "do_thi", "bach_hop", "dam_my", "light_novel", "fantasy"] as const;
export const GENRE_LABELS: Record<(typeof GENRES)[number], string> = {
  doi_thuong: "Đời thường / Light novel hiện đại (mặc định)", standard: "Tiêu chuẩn", tien_hiep: "Tiên hiệp / Kiếm hiệp", ngon_tinh: "Ngôn tình", do_thi: "Đô thị",
  bach_hop: "Bách hợp (GL)", dam_my: "Đam mỹ (BL)", light_novel: "Light novel Nhật", fantasy: "Fantasy phương Tây",
};

export const novelSchema = z.object({
  title: z.string().trim().min(1).max(300),
  originalTitle: z.string().trim().max(300).optional(),
  author: z.string().trim().max(200).optional(),
  sourceUrl: z.url().max(1000).optional(),
  sourceLang: z.string().max(20).default("auto"),
  targetLang: z.string().max(20).default("vi"),
  coverUrl: z.url().max(1000).optional().or(z.literal("")),
  description: z.string().max(5000).optional(),
  translationStyle: z.object({
    genre: z.enum(GENRES).default("doi_thuong"),
    pronouns: z.string().max(2000).default(""),
    notes: z.string().max(2000).default(""),
    noteMode: z.boolean().default(false),
  }).default({ genre: "doi_thuong", pronouns: "", notes: "", noteMode: false }),
});
export const novelUpdateSchema = novelSchema.partial();

/** Accepts "example.com/chap-1" too (adds https://, like the old app). */
const looseUrl = z.preprocess((v) => (typeof v === "string" && v.trim() && !/^https?:\/\//i.test(v.trim()) ? `https://${v.trim()}` : typeof v === "string" ? v.trim() : v), z.url().max(2000));

export const chapterCreateSchema = z.union([
  z.object({ url: looseUrl, number: z.number().int().min(0).optional(), site: z.enum(SOURCE_SITE_IDS).optional() }),
  z.object({
    title: z.string().trim().min(1).max(300),
    text: z.string().min(1).max(500_000),
    number: z.number().int().min(0).optional(),
    sourceUrl: looseUrl.optional(),
    nextUrl: looseUrl.optional(),
    prevUrl: looseUrl.optional(),
  }),
]);

export const translationSaveSchema = z.object({
  model: z.string().max(120),
  translatedTitle: z.string().max(300).optional(),
  paragraphs: z.array(z.object({ order: z.number().int().min(0), aiTranslation: z.string().max(20_000) })).max(5000),
  done: z.boolean().default(false),
});

export const paragraphEditSchema = z.object({
  /** Omit to change only qaOk. */
  edited: z.string().max(20_000).nullable().optional(),
  version: z.number().int().min(0),
  qaOk: z.boolean().optional(),
});

export const glossarySchema = z.object({
  term: z.string().trim().min(1).max(200),
  translation: z.string().trim().min(1).max(200),
  type: z.enum(["name", "place", "skill", "item", "other"]).default("other"),
  note: z.string().max(500).default(""),
});

export const characterSchema = z.object({
  originalName: z.string().trim().min(1).max(200),
  translatedName: z.string().trim().max(200).default(""),
  aliases: z.array(z.string().max(100)).max(20).default([]),
  gender: z.enum(["male", "female", "other", "unknown"]).default("unknown"),
  pronouns: z.object({ self: z.string().max(50).default(""), others: z.string().max(50).default("") }).default({ self: "", others: "" }),
  relationships: z.array(z.object({ name: z.string().max(200), relation: z.string().max(100), addressAs: z.string().max(100) })).max(50).default([]),
  description: z.string().max(2000).default(""),
  firstChapter: z.number().int().min(0).optional(),
});

export const summarySchema = z.object({
  chapterNumber: z.number().int().min(0),
  chapterId: z.string().optional(),
  content: z.string().min(1).max(5000),
  source: z.enum(["ai", "user"]),
});

export const progressSchema = z.object({
  chapterId: z.string(),
  chapterNumber: z.number().int().min(0),
  paragraphOrder: z.number().int().min(0),
  scrollPercent: z.number().min(0).max(100),
});

export const jobSchema = z.object({
  chapterId: z.string(),
  status: z.enum(["queued", "running", "paused", "done", "partial", "failed"]),
  chunks: z.array(z.object({
    index: z.number().int().min(0), fromOrder: z.number().int().min(0), toOrder: z.number().int().min(0),
    status: z.enum(["pending", "running", "done", "skipped", "failed"]), attempts: z.number().int().min(0),
    model: z.string().max(120).optional(), keyId: z.string().max(60).optional(), lastError: z.string().max(300).optional(), finishedAt: z.string().optional(),
  })).max(500).optional(),
  progress: z.object({ done: z.number().int().min(0), total: z.number().int().min(0) }),
  /** First untranslated paragraph order: where the next run continues. */
  cursor: z.number().int().min(0).optional(),
  /** Rolling summary of the chapter up to paragraph `summaryUpTo` (exclusive), sent with the next batch. */
  runningSummary: z.string().max(4000).optional(),
  summaryUpTo: z.number().int().min(0).optional(),
  /** Paragraphs translated by a Lite fallback in quality mode: shown as drafts, re-translated with the main model. */
  draftOrders: z.array(z.number().int().min(0)).max(5000).optional(),
  model: z.string().max(120).optional(),
  apiKeyId: z.string().optional(),
  error: z.string().max(500).optional(),
  notify: z.boolean().default(false),
});

export type NovelInput = z.infer<typeof novelSchema>;
export type GlossaryInput = z.infer<typeof glossarySchema>;
export type CharacterInput = z.infer<typeof characterSchema>;

export const AI_PURPOSES = ["translate", "review", "retranslate", "selected", "summary", "validate_key", "suggest"] as const;
export const aiLogEntrySchema = z.object({
  shelfId: z.string().max(40).optional(), novelId: z.string().max(40).optional(), chapterId: z.string().max(40).optional(),
  chapterNumber: z.number().int().min(0).optional(), jobId: z.string().max(60).optional(),
  batch: z.number().int().min(0).max(10_000).optional(), fromOrder: z.number().int().min(0).optional(), toOrder: z.number().int().min(0).optional(),
  purpose: z.enum(AI_PURPOSES), provider: z.string().max(30), model: z.string().max(120),
  /** Server key id, or "browser" for keys kept only in this browser. Never the key itself. */
  keyId: z.string().max(60).optional(), keyLabel: z.string().max(80).optional(),
  ok: z.boolean(), status: z.number().int().optional(), errorKind: z.string().max(40).optional(), error: z.string().max(300).optional(),
  latencyMs: z.number().int().min(0).max(3_600_000), firstTokenMs: z.number().int().min(0).max(3_600_000).optional(),
  inputTokens: z.number().int().min(0).optional(), outputTokens: z.number().int().min(0).optional(), thoughtTokens: z.number().int().min(0).optional(),
  paragraphsRequested: z.number().int().min(0).optional(), paragraphsTranslated: z.number().int().min(0).optional(),
});
export const aiLogBatchSchema = z.object({ entries: z.array(aiLogEntrySchema).min(1).max(50) });
