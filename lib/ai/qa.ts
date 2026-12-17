// Quality checks for one translated paragraph. Pure functions: used in the browser after each chunk
// and on the server to count paragraphs that need review.

export type QaIssue = "missing" | "same_as_source" | "untranslated" | "too_short" | "too_long" | "leftover_marker";

export const QA_LABELS: Record<QaIssue, string> = {
  missing: "Chưa dịch",
  same_as_source: "Giống hệt bản gốc",
  untranslated: "Còn chữ Trung/Nhật/Hàn",
  too_short: "Ngắn bất thường (có thể bị bỏ sót ý)",
  too_long: "Dài bất thường (có thể gộp đoạn khác)",
  leftover_marker: "Còn nhãn [[số]] trong bản dịch",
};

const CJK = /[぀-ヿ㐀-䶿一-鿿가-힯]/g;
const LETTER = /\p{L}/gu;

/** Rough length of a text in "Vietnamese characters": one CJK character is worth ~3. */
function weight(s: string) {
  const cjk = (s.match(CJK) ?? []).length;
  return s.replace(/\s+/g, "").length - cjk + cjk * 3;
}

export function checkParagraph(original: string, translated: string | null | undefined): QaIssue[] {
  const o = original.trim();
  const t = (translated ?? "").trim();
  if (!o) return [];
  if (!t) return ["missing"];
  const issues: QaIssue[] = [];
  if (/\[\[(\d+|T)\]\]/.test(t)) issues.push("leftover_marker");
  // Only judge real sentences: skip separators, numbers, "――", "***".
  const letters = (o.match(LETTER) ?? []).length;
  if (letters < 4) return issues;
  // Short Latin lines ("Sendai-san.") are often names kept as is: only flag real sentences.
  if (t === o && ((o.match(CJK) ?? []).length > 0 || letters >= 20)) issues.push("same_as_source");
  const tLetters = (t.match(LETTER) ?? []).length || 1;
  const cjkLeft = (t.match(CJK) ?? []).length;
  // A few CJK characters can be names kept on purpose; a large share means it was not translated.
  if (cjkLeft >= 4 && cjkLeft / tLetters > 0.2) issues.push("untranslated");
  const ratio = weight(t) / Math.max(1, weight(o));
  if (weight(o) >= 30 && ratio < 0.3) issues.push("too_short");
  if (weight(o) >= 10 && ratio > 3.5 && weight(t) > 120) issues.push("too_long");
  return issues;
}
