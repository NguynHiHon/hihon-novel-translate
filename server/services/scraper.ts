import "server-only";
import axios from "axios";
import * as cheerio from "cheerio";
import { assertPublicUrl, safeLookup, MAX_HTML_BYTES } from "../lib/safeUrl";
import { resolveSite, type SourceSite } from "@/lib/sources";

// Main-content selectors tried first for a chosen site (falls back to the generic list).
const SITE_SELECTORS: Partial<Record<SourceSite, string[]>> = {
  storyseedling: ["#storyseedling-injected-content", ".prose"],
  kakuyomu: [".widget-episodeBody", ".js-episode-body"],
  syosetsu: [".p-novel__body", "#novel_honbun"],
  royalroad: [".chapter-content", ".chapter-inner"],
  scribblehub: ["#chp_raw", ".chp_raw"],
  wattpad: [".part-content pre", ".part-content", "pre"],
  blog: [".post-body", "#post-body", ".entry-content", ".post-content"],
};

// Cipher decoding helper for sites with font/character offset encryption (e.g., StorySeedling)
export function decodeStorySeedlingText(text: string): string {
  let result = "";
  for (let i = 0; i < text.length; i++) {
    const cp = text.codePointAt(i) || 0;
    // Lowercase shift: 0x2f5c (a) to 0x2f75 (z)
    if (cp >= 0x2f5c && cp <= 0x2f75) {
      result += String.fromCharCode(cp - 0x2f5c + 97);
    }
    // Uppercase shift: 0x2f42 (A) to 0x2f5b (Z)
    else if (cp >= 0x2f42 && cp <= 0x2f5b) {
      result += String.fromCharCode(cp - 0x2f42 + 65);
    } else {
      result += text[i];
    }
  }
  return result;
}

// Helper: Fetch HTML from any target URL with browser-like headers
// Shared options for every outgoing request: SSRF-safe DNS lookup, size cap, http(s)-only redirects.
const safeAxiosOptions = {
  timeout: 15000,
  maxRedirects: 5,
  maxContentLength: MAX_HTML_BYTES,
  maxBodyLength: MAX_HTML_BYTES,
  lookup: safeLookup as any,
  beforeRedirect: (options: Record<string, any>) => {
    if (options.protocol !== "http:" && options.protocol !== "https:") {
      throw new Error("Chuyển hướng tới giao thức không hỗ trợ.");
    }
  },
};

export async function fetchHtmlFromUrl(targetUrl: string, picked?: SourceSite) {
  const site = resolveSite(targetUrl, picked);
  const origin = assertPublicUrl(targetUrl).origin;

  const headers = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9,ja;q=0.8,vi;q=0.7,zh-CN;q=0.6",
    "Cache-Control": "no-cache",
    "Pragma": "no-cache",
    "Referer": origin + "/",
    "Sec-Ch-Ua": '"Chromium";v="124", "Google Chrome";v="124", "Not-A.Brand";v="99"',
    "Sec-Ch-Ua-Mobile": "?0",
    "Sec-Ch-Ua-Platform": '"Windows"',
    "Sec-Fetch-Dest": "document",
    "Sec-Fetch-Mode": "navigate",
    "Sec-Fetch-Site": "cross-site",
    "Sec-Fetch-User": "?1",
    "Upgrade-Insecure-Requests": "1"
  };

  const response = await axios.get(targetUrl, { ...safeAxiosOptions, headers, responseType: "text" });

  let htmlData = response.data;

  // Special handling for StorySeedling / dynamic chapter endpoints
  if (typeof htmlData === "string" && site === "storyseedling") {
    try {
      const match = htmlData.match(/loadChapter\s*\(\s*[\x27"][^\x27"]+[\x27"]\s*,\s*[\x27"]([^\x27"]+)[\x27"]/i);
      if (match && match[1]) {
        const nonce = match[1];
        const contentUrl = targetUrl.replace(/\/$/, "") + "/content";
        const cookies = response.headers["set-cookie"] || [];
        const cookieHeader = Array.isArray(cookies) ? cookies.map((c: string) => c.split(";")[0]).join("; ") : "";
        const contentRes = await axios.post(contentUrl, { captcha_response: "" }, {
          headers: {
            ...headers,
            "Referer": targetUrl,
            "X-Nonce": nonce,
            "Content-Type": "application/json",
            ...(cookieHeader ? { "Cookie": cookieHeader } : {})
          },
          ...safeAxiosOptions,
        });
        if (contentRes.data) {
          const contentHtml = typeof contentRes.data === "string" ? contentRes.data : JSON.stringify(contentRes.data);
          const $ = cheerio.load(htmlData);
          // Remove static skeleton / author thoughts if separate, and inject full chapter content
          if ($(".prose").length > 0) {
            $(".prose").empty().html(`<div id="storyseedling-injected-content">${contentHtml}</div>`);
          } else {
            $("body").prepend(`<div id="storyseedling-injected-content">${contentHtml}</div>`);
          }
          htmlData = $.html();
        }
      }
    } catch (err: any) {
      console.warn("StorySeedling extra fetch warning:", err?.message || err);
    }
  }

  return htmlData;
}

// Smart text & title extraction logic
export function extractNovelContent(html: string, url: string, picked?: SourceSite) {
  const $ = cheerio.load(html);

  const hostname = new URL(url).hostname.toLowerCase();
  const site = resolveSite(url, picked);
  const isKakuyomu = site === "kakuyomu";
  const isSyosetsu = site === "syosetsu";

  // Drop elements hidden by the page's own CSS (e.g. Royal Road's anti-copy lines) before styles are removed.
  const hiddenClasses = new Set<string>();
  $("style").each((_, el) => {
    const css = $(el).html() || "";
    for (const m of css.matchAll(/\.([A-Za-z_][\w-]*)\s*\{[^}]*display\s*:\s*none/g)) hiddenClasses.add(m[1]);
  });
  // Only short p/span lines: utility classes like "hidden" can also sit on real containers that JS reveals.
  const dropIfLine = (el: any) => { if ($(el).text().length < 400) $(el).remove(); };
  for (const c of hiddenClasses) if (!/^(hidden|collapse|d-none|is-hidden|invisible)$/.test(c)) $(`p.${c}, span.${c}`).each((_, el) => dropIfLine(el));
  $("p[style*='display:none'], p[style*='display: none'], span[style*='display:none'], span[style*='display: none']").each((_, el) => dropIfLine(el));

  let title = "";
  let paragraphs: string[] = [];
  let nextUrl = "";
  let prevUrl = "";

  // Pre-extract site-specific metadata before stripping header/nav/footer/svg
  if (isKakuyomu) {
    const epTitle = $(".widget-episodeTitle").first().text().trim();
    const chTitle = $(".chapterTitle").first().text().trim();
    const headTitle = $("head > title").first().text().trim();
    if (epTitle && chTitle) {
      title = `${epTitle} — ${chTitle}`;
    } else if (epTitle) {
      title = epTitle;
    } else if (headTitle) {
      title = headTitle.replace(/\s*-\s*カクヨム\s*$/, "").trim();
    }

    const nextHref = $("#contentMain-readNextEpisode").attr("href") || $("a.js-read-next-episode").attr("href");
    const prevHref = $("#contentMain-readPreviousEpisode").attr("href");
    if (nextHref) {
      try {
        nextUrl = new URL(nextHref, url).toString().replace(/#.*$/, "");
      } catch (e) {}
    }
    if (prevHref) {
      try {
        prevUrl = new URL(prevHref, url).toString().replace(/#.*$/, "");
      } catch (e) {}
    }
  } else if (isSyosetsu) {
    const epTitle = $(".p-novel__title, .novel_subtitle").first().text().trim();
    if (epTitle) title = epTitle;
    const nextHref = $(".c-pager__item--next, .novel_bn a").filter((_, el) => $(el).text().includes("次へ")).first().attr("href");
    const prevHref = $(".c-pager__item--before, .novel_bn a").filter((_, el) => $(el).text().includes("前へ")).first().attr("href");
    if (nextHref) {
      try { nextUrl = new URL(nextHref, url).toString(); } catch (e) {}
    }
    if (prevHref) {
      try { prevUrl = new URL(prevHref, url).toString(); } catch (e) {}
    }
  }

  // Remove furigana annotations (<rt>, <rp>) so kanji text is not duplicated with readings
  $("rt, rp").remove();

  // Remove noise span elements (e.g. obfuscation class text spans)
  $("span").each((_, span) => {
    const t = $(span).text().trim();
    if (t.startsWith("cls") && t.length > 10) {
      $(span).remove();
    }
  });

  // Remove garbage tags & non-reading elements
  $("script, style, iframe, noscript, svg, header, footer, nav, .ads, .ad, .advertisement, #comments, .comments, .sidebar, .menu, .share-buttons, .social-share, .nav-links, .pagination, .post-footer, .blog-pager, .post-feeds, .widget").remove();

  // Selector candidates for main content (including Kakuyomu, Syosetsu, StorySeedling, Blogspot/Blogger, Avelilium, Madara, WordPress novel themes)
  const contentSelectors = [
    ...(SITE_SELECTORS[site] ?? []),
    ".widget-episodeBody", ".js-episode-body", "#novel_honbun", ".p-novel__body", // Kakuyomu & Syosetsu (JP)
    "#storyseedling-injected-content", ".prose", "#chapter-content", ".chapter-content", ".chapter-body", ".chapter-inner", // StorySeedling, RoyalRoad, etc.
    ".post-body", ".post-body-container", "#post-body", ".entry-content", ".post-content", // Blogspot / Blogger / Wordpress
    "#readerarea", ".epcontent", ".ep-content", ".reader-content", "#reader-content", "#reader", // Avelilium & Novelium
    ".part-content", ".story-body", "pre", // Wattpad
    "#chr-content", ".cha-words", ".cha-content", // RoyalRoad, Webnovel, Wuxiaworld, ReadNovelFull
    "#chp_raw", ".chp_content", // ScribbleHub
    ".book-content", ".chapter-c", "#chapter-c", ".content-box", ".box-chap", ".reading-content", "#content", // Wikidich, TruyenHD, Metruyencv
    ".chapter-text", ".text-content", ".text-left", ".econtent", "[data-chapter]",
    "article", ".page-content", "main"
  ];

  let selectedContainer: any = null;

  for (const selector of contentSelectors) {
    const found = $(selector);
    if (found.length > 0 && found.text().trim().length > 100) {
      selectedContainer = found.first();
      break;
    }
  }

  // Fallback: search for container with highest density of text or <p> tags
  if (!selectedContainer) {
    let maxLen = 0;
    $("div, section, article").each((_, el) => {
      const txt = $(el).clone().children("script, style, nav, footer, header").remove().end().text().trim();
      const pCount = $(el).find("p").length;
      const score = txt.length + (pCount * 100);
      if (score > maxLen && !$(el).is("body") && !$(el).is("html")) {
        maxLen = score;
        selectedContainer = $(el);
      }
    });
  }

  // Extract paragraphs from selected container
  if (selectedContainer) {
    // Convert <br> and <br/> tags to newlines in HTML first
    $(selectedContainer).find("br").replaceWith("\n");
    
    // Check if it has <p>, <div dir="ltr">, or <div> paragraph elements
    const pElements = $(selectedContainer).find("p, div.p, .paragraph, div[dir='ltr'], div[style*='text-align']");
    if (pElements.length > 0) {
      pElements.each((_, el) => {
        const text = decodeStorySeedlingText($(el).text()).replace(/^[\s\u3000]+|[\s\u3000]+$/g, "");
        if (
          text.length > 0 &&
          !text.includes("googletag") &&
          !text.includes("window.adsbygoogle") &&
          !$(el).hasClass("ads") &&
          !$(el).hasClass("comments")
        ) {
          // split multi-line <p>
          text.split(/\n+/).forEach((line) => {
            const cleanLine = decodeStorySeedlingText(line).replace(/^[\s\u3000]+|[\s\u3000]+$/g, "");
            if (cleanLine.length > 0) paragraphs.push(cleanLine);
          });
        }
      });
    }

    // If no <p> or paragraph count is very small (< 3), extract text lines directly
    if (paragraphs.length < 3) {
      paragraphs = [];
      const containerText = $(selectedContainer).text();
      const lines = containerText.split(/\n+/).map((l) => decodeStorySeedlingText(l.trim())).filter((l) => l.length > 0);
      paragraphs = lines;
    }
  }

  // Fallback if paragraphs list is empty: extract plain body text separated by linebreaks
  if (paragraphs.length === 0) {
    const rawBody = $("body").text();
    const lines = rawBody.split(/\n+/).map((l) => decodeStorySeedlingText(l.trim())).filter((l) => l.length > 5);
    paragraphs = lines;
  }

  // Clean and filter noise
  paragraphs = paragraphs.filter((p, index) => {
    // Filter out obvious scripts or ad codes
    if (p.includes("googletag") || p.includes("window.adsbygoogle") || p.startsWith("http://") || p.startsWith("https://")) return false;
    // Filter out StorySeedling watermarks and honeypots
    const lower = p.toLowerCase();
    if (
      lower.includes("story seedling") ||
      lower.includes("storyseedling") ||
      lower.includes("report it to us") ||
      /^cls[a-f0-9]+$/i.test(p)
    ) return false;
    // Remove duplicate consecutive lines
    if (index > 0 && paragraphs[index - 1] === p) return false;
    return p.length > 0;
  });

  // Extract Title if not already captured by site-specific strategy
  if (!title) {
    const titleCandidates = [
      "h1.post-title", "h3.post-title", ".post-title", ".cat-series", ".entry-title", "h1.chapter-title", "h1.entry-title", "h1.title", "h1",
      "head > title", "title", ".chapter-heading", ".book-title", ".ep-title"
    ];
    for (const tSel of titleCandidates) {
      const tText = $(tSel).first().text().trim();
      if (tText.length > 2 && tText.length < 180) {
        title = tText;
        break;
      }
    }
    if (!title) {
      title = $("head > title").first().text().trim() || $("title").first().text().trim() || "Chương Truyện Web";
    }
  }

  // Detect Next & Prev chapter links (including Blogspot pager links)
  $("a").each((_, el) => {
    const text = $(el).text().toLowerCase().trim();
    const rel = ($(el).attr("rel") || "").toLowerCase();
    const href = $(el).attr("href");
    if (!href || href.startsWith("javascript") || href === "#") return;

    let fullHref = href;
    try {
      fullHref = new URL(href, url).toString();
    } catch (e) {
      // ignore invalid relative url
    }

    const isNext = rel === "next" || $(el).hasClass("blog-pager-newer-link") || $(el).hasClass("next") || $(el).hasClass("next-chapter") || $(el).parent().hasClass("nav-next") || text === "next" || text.includes("next chapter") || text.includes("chương sau") || text.includes("tiếp theo") || text.includes("chương tiếp") || text === "sau" || text === "→" || text === "»" || text.includes("下一章") || text.includes("下一页");
    const isPrev = rel === "prev" || $(el).hasClass("blog-pager-older-link") || $(el).hasClass("prev") || $(el).hasClass("prev-chapter") || $(el).parent().hasClass("nav-prev") || text === "prev" || text.includes("prev chapter") || text.includes("previous chapter") || text.includes("chương trước") || text.includes("trước đó") || text === "trước" || text === "←" || text === "«" || text.includes("上一章") || text.includes("上一页");

    if (isNext && !nextUrl && fullHref !== url) {
      nextUrl = fullHref;
    } else if (isPrev && !prevUrl && fullHref !== url) {
      prevUrl = fullHref;
    }
  });

  // URL pattern fallback for next/prev chapter links if not found on page
  if (!nextUrl || !prevUrl) {
    // Pattern 1: /series/{seriesId}/{chapterNum}/
    const seriesMatch = url.match(/^(https?:\/\/[^\/]+\/series\/\d+\/)(\d+)\/?$/i);
    if (seriesMatch) {
      const baseUrl = seriesMatch[1];
      const currentChap = parseInt(seriesMatch[2], 10);
      if (!nextUrl) nextUrl = `${baseUrl}${currentChap + 1}/`;
      if (!prevUrl && currentChap > 1) prevUrl = `${baseUrl}${currentChap - 1}/`;
    }

    // Pattern 2: /chapter-{num} or -{num}/
    const chapMatch = url.match(/^(.*[-_\/])chapter[-_]?(\d+)(\/.*|\.html)?$/i);
    if (chapMatch) {
      const prefix = chapMatch[1];
      const currentChap = parseInt(chapMatch[2], 10);
      const suffix = chapMatch[3] || "";
      if (!nextUrl) nextUrl = `${prefix}chapter-${currentChap + 1}${suffix}`;
      if (!prevUrl && currentChap > 1) prevUrl = `${prefix}chapter-${currentChap - 1}${suffix}`;
    }
  }

  // Detect language hint (check Japanese Kana before Kanji since Japanese mixes Kanji & Kana)
  const fullText = paragraphs.join(" ");
  let detectedLanguage = "English";
  if (/[\u3040-\u30ff]/.test(fullText)) {
    detectedLanguage = "Japanese";
  } else if (/[\uac00-\ud7af]/.test(fullText)) {
    detectedLanguage = "Korean";
  } else if (/[\u4e00-\u9fa5]/.test(fullText)) {
    detectedLanguage = "Chinese";
  }

  return {
    title,
    paragraphs,
    rawText: paragraphs.join("\n\n"),
    wordCount: fullText.split(/\s+/).length,
    nextUrl,
    prevUrl,
    detectedLanguage,
    sourceUrl: url,
    hostname,
    site,
  };
}

