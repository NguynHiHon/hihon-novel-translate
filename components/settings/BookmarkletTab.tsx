"use client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { Bookmark, Check, Copy, ExternalLink, Laptop, Pause, Play, Pointer, Smartphone, Sparkles } from "lucide-react";
import { buildBookmarkletCode } from "@/lib/bookmarklet";
import { Badge, Button, Card, Tabs } from "@/components/ui";
import { cn } from "@/lib/utils";

/**
 * Pure-CSS animated mini-demo (transform/opacity only, 0 JS loops, respects prefers-reduced-motion).
 * Illustrates how to tap/click the Bookmarklet on PC or Mobile like a lightweight game tutorial.
 */
function AnimatedGuideDemo({ device }: { device: "pc" | "mobile" }) {
  const [playing, setPlaying] = useState(true);

  return (
    <Card className="space-y-3 overflow-hidden">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="size-4 text-primary" />
          <span className="text-sm font-semibold">Minh họa thao tác ({device === "pc" ? "Máy tính" : "Điện thoại"})</span>
          <Badge tone="blue">Siêu nhẹ · CSS</Badge>
        </div>
        <Button size="sm" variant="ghost" onClick={() => setPlaying((p) => !p)} aria-label={playing ? "Tạm dừng minh họa" : "Chạy minh họa"}>
          {playing ? <><Pause className="size-3.5" />Tạm dừng</> : <><Play className="size-3.5" />Xem chạy</>}
        </Button>
      </div>

      {device === "pc" ? (
        <div className={cn("relative mx-auto h-52 w-full max-w-lg overflow-hidden rounded-xl border border-border bg-background text-xs select-none", !playing && "demo-paused")} aria-hidden="true">
          {/* Browser chrome */}
          <div className="flex items-center gap-1.5 border-b border-border bg-muted/70 px-3 py-1.5">
            <span className="size-2.5 rounded-full bg-red-400/80" />
            <span className="size-2.5 rounded-full bg-amber-400/80" />
            <span className="size-2.5 rounded-full bg-green-400/80" />
            <span className="ml-2 flex-1 truncate rounded bg-card px-2 py-0.5 text-[10px] text-muted-foreground">storyseedling.com/series/65335/320/</span>
          </div>
          {/* Bookmark bar */}
          <div className="flex items-center gap-2 border-b border-border bg-card px-3 py-1 text-[10px]">
            <span className="text-muted-foreground">Dấu trang:</span>
            <span className="demo-pc-btn relative inline-flex items-center gap-1 rounded-md border border-primary/40 bg-primary/15 px-2 py-0.5 font-medium text-primary">
              <Bookmark className="size-3" />Gửi sang HiHon
              <span className="demo-pc-ripple pointer-events-none absolute inset-0 rounded-md ring-2 ring-primary" />
            </span>
          </div>
          {/* Scene 1: Novel page */}
          <div className="demo-pc-page absolute inset-x-0 bottom-0 top-[58px] p-3">
            <p className="font-semibold text-foreground">Chapter 320 — StorySeedling</p>
            <div className="mt-2 space-y-1.5">
              <div className="h-2 w-11/12 rounded bg-muted" />
              <div className="h-2 w-10/12 rounded bg-muted" />
              <div className="h-2 w-9/12 rounded bg-muted" />
              <div className="h-2 w-10/12 rounded bg-muted" />
            </div>
            <p className="mt-3 text-[10px] text-muted-foreground">1. Mở trang truyện → 2. Bấm nút trên thanh dấu trang</p>
          </div>
          {/* Scene 2: HiHon Import -> Reader */}
          <div className="demo-pc-result absolute inset-x-0 bottom-0 top-[58px] flex flex-col justify-center bg-card p-3">
            <div className="rounded-lg border border-green-500/40 bg-green-500/10 p-2.5">
              <p className="flex items-center gap-1.5 font-semibold text-green-700 dark:text-green-400">
                <Check className="size-3.5" /> Đã nhận Chapter 320 (42 đoạn)
              </p>
              <p className="mt-1 text-[11px] text-muted-foreground">Tự giải mã chữ StorySeedling · Tự chọn sẵn bộ truyện</p>
              <span className="mt-2 inline-flex items-center rounded-md bg-primary px-2.5 py-1 text-[11px] font-medium text-primary-foreground">
                Lưu &amp; Mở đọc để dịch
              </span>
            </div>
          </div>
          {/* Animated cursor */}
          <div className="demo-pc-cursor pointer-events-none absolute left-0 top-0 z-20 text-foreground drop-shadow">
            <Pointer className="size-5 fill-background stroke-primary stroke-[2.2]" />
          </div>
        </div>
      ) : (
        <div className={cn("relative mx-auto h-60 w-56 overflow-hidden rounded-2xl border-2 border-border bg-background text-xs shadow-sm select-none", !playing && "demo-paused")} aria-hidden="true">
          {/* Phone address bar */}
          <div className="border-b border-border bg-muted/70 px-2.5 py-2">
            <div className="demo-mb-bar flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1 text-[10px]">
              <span className="demo-mb-url truncate text-muted-foreground">storyseedling.com/…</span>
              <span className="demo-mb-typed truncate font-medium text-primary">hihon</span>
            </div>
          </div>
          {/* Novel page */}
          <div className="demo-mb-page absolute inset-x-0 bottom-0 top-11 p-3">
            <p className="font-semibold">Chapter 320</p>
            <div className="mt-2 space-y-1.5">
              <div className="h-2 w-full rounded bg-muted" />
              <div className="h-2 w-5/6 rounded bg-muted" />
              <div className="h-2 w-4/5 rounded bg-muted" />
            </div>
            {/* Autocomplete dropdown suggestion */}
            <div className="demo-mb-suggest absolute inset-x-2 top-1 rounded-lg border border-primary/40 bg-card p-2 shadow-md">
              <p className="flex items-center gap-1.5 text-[11px] font-semibold text-primary">
                <Bookmark className="size-3.5" /> Gửi sang HiHon
              </p>
              <p className="truncate text-[9px] text-muted-foreground">javascript:(function()…</p>
            </div>
          </div>
          {/* Result card */}
          <div className="demo-mb-result absolute inset-x-0 bottom-0 top-11 flex flex-col justify-center bg-card p-3">
            <div className="rounded-lg border border-green-500/40 bg-green-500/10 p-2.5">
              <p className="flex items-center gap-1 font-semibold text-green-700 dark:text-green-400">
                <Check className="size-3.5" /> Đã nhận chương!
              </p>
              <p className="mt-1 text-[10px] text-muted-foreground">Bấm Lưu &amp; Mở đọc để dịch ngay.</p>
            </div>
          </div>
          {/* Animated tap dot */}
          <div className="demo-mb-finger pointer-events-none absolute left-0 top-0 z-20 size-6 rounded-full border-2 border-primary bg-primary/25" />
        </div>
      )}
    </Card>
  );
}

export function BookmarkletTab() {
  const [origin, setOrigin] = useState("");
  const [device, setDevice] = useState<"pc" | "mobile">("pc");
  const [copied, setCopied] = useState(false);
  const [dragHint, setDragHint] = useState(false);
  const linkRef = useRef<HTMLAnchorElement | null>(null);

  useEffect(() => {
    setOrigin(window.location.origin);
    if (/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)) setDevice("mobile");
  }, []);

  const code = useMemo(() => (origin ? buildBookmarkletCode(origin) : ""), [origin]);

  // Set javascript: href imperatively so React doesn't warn about javascript: URLs in JSX
  useEffect(() => {
    if (linkRef.current && code) linkRef.current.setAttribute("href", code);
  }, [code]);

  const copyCode = async () => {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      /* fallback */
    }
  };

  return (
    <div className="space-y-4">
      <Card className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Bookmark className="size-5 text-primary" />
          <h2 className="font-semibold">Lấy chương 1 chạm (Bookmarklet)</h2>
          <Badge tone="green">Dùng cho trang bật Cloudflare</Badge>
        </div>
        <p className="text-sm text-muted-foreground">
          Các trang như <b>StorySeedling</b> chặn IP máy chủ Vercel (lỗi 403). Với Bookmarklet, bạn mở chương bằng chính trình duyệt của mình rồi <b>bấm 1 cái</b> để đẩy nguyên chương vào HiHon Novel Translate — tự giải mã chữ StorySeedling, không cần bôi đen copy–paste.
        </p>

        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-dashed border-primary/50 bg-primary/5 p-3">
          <a
            ref={linkRef}
            href="#bookmarklet"
            draggable
            onClick={(e) => {
              e.preventDefault();
              setDragHint(true);
            }}
            className="inline-flex min-h-11 cursor-grab items-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-sm active:cursor-grabbing"
          >
            <Bookmark className="size-4" />
            Gửi sang HiHon
          </a>
          <Button variant="outline" onClick={copyCode} disabled={!code}>
            {copied ? <><Check className="size-4 text-green-600" />Đã sao chép mã</> : <><Copy className="size-4" />Sao chép mã (cho điện thoại)</>}
          </Button>
          <Link href="/import" className="ml-auto inline-flex items-center gap-1 text-xs font-medium text-primary underline">
            Mở trang nhận chương <ExternalLink className="size-3.5" />
          </Link>
        </div>

        {dragHint && (
          <p className="rounded-lg bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
            Trên <b>máy tính</b>: hãy dùng chuột <b>kéo thả</b> nút màu cam ở trên lên thanh dấu trang (nhấn <code>Ctrl + Shift + B</code> nếu chưa hiện thanh dấu trang). Trên <b>điện thoại</b>: bấm <b>Sao chép mã</b> rồi làm theo hướng dẫn bên dưới.
          </p>
        )}
      </Card>

      <Tabs
        value={device}
        onChange={setDevice}
        items={[
          { value: "pc", label: "Máy tính (PC / Laptop)" },
          { value: "mobile", label: "Điện thoại (iPhone / Android)" },
        ]}
      />

      <AnimatedGuideDemo device={device} />

      {device === "pc" ? (
        <Card className="space-y-3 text-sm">
          <h3 className="flex items-center gap-2 font-semibold"><Laptop className="size-4 text-primary" />Hướng dẫn cài &amp; dùng trên Máy tính</h3>
          <ol className="list-decimal space-y-2 pl-5 text-muted-foreground">
            <li>Hiện thanh dấu trang (Bookmark bar): nhấn <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 text-xs text-foreground">Ctrl + Shift + B</kbd> (Mac: <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 text-xs text-foreground">Cmd + Shift + B</kbd>).</li>
            <li><b>Kéo thả</b> nút <b>Gửi sang HiHon</b> ở khung trên lên thanh dấu trang (chỉ làm 1 lần).</li>
            <li>Mở bất kỳ chương truyện nào (StorySeedling, Kakuyomu, Syosetsu…) trên trình duyệt. Khi chữ đã hiện ra, <b>bấm 1 cái</b> vào dấu trang <b>Gửi sang HiHon</b>.</li>
            <li>Tab HiHon sẽ tự mở với tiêu đề và nội dung chương đã giải mã sẵn → bấm <b>Lưu &amp; Mở đọc để dịch</b> là xong!</li>
          </ol>
          <p className="text-xs text-muted-foreground">
            Mẹo: Nếu trình duyệt báo chặn cửa sổ bật lên (popup) ở lần đầu, hãy chọn <b>Luôn cho phép</b> rồi bấm lại 1 lần nữa.
          </p>
        </Card>
      ) : (
        <Card className="space-y-4 text-sm">
          <h3 className="flex items-center gap-2 font-semibold"><Smartphone className="size-4 text-primary" />Hướng dẫn cài &amp; dùng trên Điện thoại</h3>
          <div className="space-y-2">
            <p className="font-medium">Bước 1 — Cài đặt 1 lần (Chrome Android &amp; Safari iPhone):</p>
            <ol className="list-decimal space-y-1.5 pl-5 text-muted-foreground">
              <li>Bấm nút <b>Sao chép mã (cho điện thoại)</b> ở khung phía trên.</li>
              <li>Lưu trang bất kỳ làm dấu trang (Bookmark):
                <ul className="mt-1 list-disc pl-5 text-xs">
                  <li><b>Chrome Android:</b> Bấm menu <code>⋮</code> → biểu tượng ngôi sao <b>☆</b> → bấm <b>Chỉnh sửa</b>.</li>
                  <li><b>Safari iPhone:</b> Bấm nút Chia sẻ → <b>Thêm dấu trang</b> → vào danh sách Dấu trang → bấm <b>Sửa</b> chọn dấu trang vừa tạo.</li>
                </ul>
              </li>
              <li>Đặt tên dễ gõ là <b>hihon</b> (hoặc <b>Gửi sang HiHon</b>).</li>
              <li>Xóa hết ô <b>URL / Địa chỉ</b> rồi <b>Dán</b> đoạn mã vừa sao chép vào → bấm <b>Lưu</b>.</li>
            </ol>
          </div>
          <div className="space-y-2">
            <p className="font-medium">Bước 2 — Cách dùng khi đang đọc chương truyện:</p>
            <ol className="list-decimal space-y-1.5 pl-5 text-muted-foreground">
              <li>Mở chương truyện trên Chrome / Safari và chờ trang tải xong chữ (không bấm ở trang tab trống).</li>
              <li>
                Kích hoạt Bookmarklet:
                <ul className="mt-1 list-disc pl-5 text-xs">
                  <li><b>Safari iPhone:</b> Bấm biểu tượng <b>cuốn sách 📖 (Dấu trang)</b> ở thanh dưới cùng → chạm thẳng vào mục <b>hihon</b>.</li>
                  <li><b>Chrome Android:</b> Chạm vào thanh địa chỉ trên cùng, gõ <b>hihon</b> (không bấm Enter) → chạm dòng gợi ý ngôi sao <b>★ hihon</b> (<code>javascript:...</code>).</li>
                </ul>
              </li>
              <li>Trang nhận chương của HiHon tự bật lên với đầy đủ nội dung → bấm <b>Lưu &amp; Mở đọc để dịch</b>.</li>
            </ol>
          </div>
          <p className="rounded-lg bg-muted p-2.5 text-xs text-muted-foreground">
            <b>Lưu ý trên điện thoại:</b> Nếu trình duyệt chặn mở tab mới, Bookmarklet sẽ tự sao chép toàn bộ chương vào bộ nhớ tạm — bạn chỉ cần chuyển sang tab HiHon, vào <b>Nhận chương</b> và bấm nút <b>Dán từ bộ nhớ tạm</b>.
          </p>
        </Card>
      )}
    </div>
  );
}

