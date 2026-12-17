// Source sites for "add chapter from link". Shared by client (picker) and server (scraper).
export const SOURCE_SITES = [
  { id: "auto", label: "Tự nhận diện theo link", hosts: [] as string[], note: "" },
  { id: "storyseedling", label: "StorySeedling", hosts: ["storyseedling.com"], note: "Tự giải mã chữ bị mã hoá của trang." },
  { id: "kakuyomu", label: "Kakuyomu (カクヨム)", hosts: ["kakuyomu.jp"], note: "" },
  { id: "syosetsu", label: "Syosetsu (小説家になろう)", hosts: ["syosetu.com"], note: "" },
  { id: "royalroad", label: "Royal Road", hosts: ["royalroad.com"], note: "" },
  { id: "scribblehub", label: "ScribbleHub", hosts: ["scribblehub.com"], note: "" },
  { id: "wattpad", label: "Wattpad", hosts: ["wattpad.com"], note: "Chương dài có thể chỉ lấy được phần đầu." },
  { id: "blog", label: "Blog dịch (Blogspot, WordPress)", hosts: ["blogspot.com", "wordpress.com"], note: "" },
  { id: "generic", label: "Trang khác", hosts: [], note: "Dùng bộ lọc chung, nếu thiếu chữ hãy dùng “Dán nội dung”." },
] as const;

export type SourceSite = (typeof SOURCE_SITES)[number]["id"];
export const SOURCE_SITE_IDS = SOURCE_SITES.map((s) => s.id) as [SourceSite, ...SourceSite[]];

export function hostOf(url: string): string {
  try { return new URL(url.trim()).hostname.toLowerCase(); } catch { return ""; }
}

/** Site that a URL belongs to, by hostname; "generic" when unknown, "" when the URL is not parseable. */
export function detectSite(url: string): SourceSite | "" {
  const h = hostOf(url);
  if (!h) return "";
  for (const s of SOURCE_SITES) if (s.hosts.some((x) => h === x || h.endsWith("." + x))) return s.id;
  return "generic";
}

/** Site actually used: the user's pick, or detection when "auto". */
export function resolveSite(url: string, picked?: SourceSite): SourceSite {
  if (picked && picked !== "auto") return picked;
  return detectSite(url) || "generic";
}

export function siteLabel(id?: string) {
  return SOURCE_SITES.find((s) => s.id === id)?.label ?? "Trang khác";
}
