import { route, body, oid, ApiError } from "@/server/lib/http";
import { shelfCtx } from "@/server/lib/shelf";
import { chapterCreateSchema } from "@/lib/schemas";
import { createChapter, getNovel, publicChapter, splitParagraphs } from "@/server/services/novels";
import { fetchHtmlFromUrl, extractNovelContent, decodeStorySeedlingText } from "@/server/services/scraper";
import { siteLabel } from "@/lib/sources";
import { UnsafeUrlError } from "@/server/lib/safeUrl";
import { rateLimit } from "@/server/lib/rateLimit";

type P = { shelfId: string; novelId: string };
export const maxDuration = 30;

/** Turns axios/network errors into a message that says what actually happened. */
function scrapeErrorMessage(e: any): string {
  const st: number | undefined = e?.response?.status;
  const server = String(e?.response?.headers?.server ?? "").toLowerCase();
  const code: string = e?.code ?? e?.cause?.code ?? "";
  // axios wraps errors thrown by our DNS guard: show that message as is.
  const unsafe = [e, e?.cause].find((x) => x instanceof UnsafeUrlError);
  if (unsafe) return unsafe.message;
  const tail = " Bạn có thể dùng “Dán nội dung” thay cho link.";
  if (st === 403 || st === 503 || st === 429) {
    return `Trang nguồn từ chối máy chủ (HTTP ${st}${server.includes("cloudflare") ? ", Cloudflare chống bot" : ""}).${tail}`;
  }
  if (st === 404) return "Trang nguồn báo không tồn tại (HTTP 404). Kiểm tra lại link chương.";
  if (st) return `Trang nguồn trả lỗi HTTP ${st}.${tail}`;
  if (code === "ENOTFOUND" || code === "EAI_AGAIN") return `Không tìm thấy tên miền (${code}). Kiểm tra lại link hoặc mạng.`;
  if (code === "ECONNABORTED" || code === "ETIMEDOUT" || /timeout/i.test(e?.message ?? "")) return `Trang nguồn phản hồi quá chậm (quá 15 giây).${tail}`;
  if (code === "ECONNRESET" || code === "ECONNREFUSED") return `Trang nguồn ngắt kết nối (${code}), thường do chặn bot.${tail}`;
  if (/maxContentLength/i.test(e?.message ?? "")) return "Trang quá lớn (hơn 5 MB).";
  if (/certificate|SSL|TLS/i.test(e?.message ?? "")) return `Lỗi chứng chỉ HTTPS của trang nguồn.${tail}`;
  return `Không tải được trang nguồn: ${String(e?.message ?? e).slice(0, 160)}.${tail}`;
}

export const GET = route<P>(async (_req, { shelfId, novelId }) => {
  const { u } = await shelfCtx(shelfId);
  const chapters = await u.chapters.find({ novelId: oid(novelId) }).sort({ number: 1 }).limit(5000).toArray();
  return { chapters: chapters.map(publicChapter) };
});

/** Add a chapter from a URL (scraped server-side with SSRF protection) or from pasted text. */
export const POST = route<P>(async (req, { shelfId, novelId }) => {
  const { u, auth } = await shelfCtx(shelfId);
  const nid = oid(novelId);
  const novel = await getNovel(u, nid);
  const input = await body(req, chapterCreateSchema);
  if ("url" in input) {
    await rateLimit(`scrape:${auth.userId}`, 60, 600, "Bạn tải chương quá nhanh, chờ vài phút.");
    let html: string;
    try {
      html = await fetchHtmlFromUrl(input.url, input.site);
    } catch (e: any) {
      if (e instanceof UnsafeUrlError) throw new ApiError(400, e.message);
      throw new ApiError(502, scrapeErrorMessage(e), "scrape_failed");
    }
    const ex = extractNovelContent(html, input.url, input.site);
    if (!ex.paragraphs.length) throw new ApiError(422, `Tải được trang nhưng không tìm thấy nội dung chương${input.site && input.site !== "auto" ? " (đã đọc theo kiểu " + siteLabel(ex.site) + ", thử chọn lại trang nguồn hoặc “Tự nhận diện”)" : ""}. Trang có thể yêu cầu đăng nhập, captcha hoặc tải nội dung bằng JavaScript. Hãy dùng “Dán nội dung”.`, "scrape_empty");
    const { chapter, created } = await createChapter(u, nid, {
      number: input.number, title: ex.title, paragraphs: ex.paragraphs, sourceUrl: input.url, nextUrl: ex.nextUrl, prevUrl: ex.prevUrl, detectedLanguage: ex.detectedLanguage,
    });
    const set: Record<string, string> = {};
    if (novel.sourceLang === "auto" && ex.detectedLanguage) set.sourceLang = ex.detectedLanguage;
    // Remember the user's explicit pick so "Tải 5 chương tiếp" keeps using it.
    if (input.site && input.site !== "auto" && novel.sourceSite !== input.site) set.sourceSite = input.site;
    if (Object.keys(set).length) await u.novels.updateOne({ _id: nid }, { $set: set });
    return { chapter: publicChapter(chapter), created };
  }
  const cleanParas = splitParagraphs(decodeStorySeedlingText(input.text)).filter((p) => {
    const low = p.toLowerCase();
    return !low.includes("story seedling") && !low.includes("storyseedling") && !low.includes("report it to us") && !/^cls[a-f0-9]+$/i.test(p);
  });
  const { chapter, created } = await createChapter(u, nid, {
    number: input.number,
    title: decodeStorySeedlingText(input.title),
    paragraphs: cleanParas.length ? cleanParas : splitParagraphs(input.text),
    sourceUrl: input.sourceUrl,
    nextUrl: input.nextUrl,
    prevUrl: input.prevUrl,
  });
  return { chapter: publicChapter(chapter), created };
});
