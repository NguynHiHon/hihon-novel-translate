"use client";
import Link from "next/link";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { Bookmark, CheckCircle2, ClipboardPaste, ExternalLink, Languages, Sparkles } from "lucide-react";
import { AppShell, PageHeader } from "@/components/layout/AppShell";
import { api, shelfApi } from "@/lib/api";
import { qk, useNovels, useShelves } from "@/hooks/queries";
import { decodeStorySeedlingClient, type ImportedChapterPayload } from "@/lib/bookmarklet";
import { Badge, Button, Card, Empty, ErrorText, Input, Label, Select, Spinner, Textarea } from "@/components/ui";
import { useApp } from "@/stores/app";

const TARGET_STORAGE_KEY = "hihon-import-target";

function loadSavedTarget(): { shelfId?: string; novelId?: string } {
  try {
    return JSON.parse(localStorage.getItem(TARGET_STORAGE_KEY) || "{}");
  } catch {
    return {};
  }
}

function saveTarget(shelfId: string, novelId: string) {
  try {
    localStorage.setItem(TARGET_STORAGE_KEY, JSON.stringify({ shelfId, novelId }));
  } catch {
    /* ignore */
  }
}

function ImportInner() {
  const router = useRouter();
  const qc = useQueryClient();
  const activeShelfId = useApp((s) => s.activeShelfId);
  const { data: shelves, isLoading: loadingShelves } = useShelves();

  const [shelfId, setShelfId] = useState("");
  const [novelId, setNovelId] = useState("");
  const { data: novels, isLoading: loadingNovels } = useNovels(shelfId);

  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [number, setNumber] = useState("");
  const [sourceUrl, setSourceUrl] = useState("");
  const [nextUrl, setNextUrl] = useState("");
  const [prevUrl, setPrevUrl] = useState("");
  const [receivedFrom, setReceivedFrom] = useState<string | null>(null);
  const [waitingOpener, setWaitingOpener] = useState(false);

  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [info, setInfo] = useState("");

  // Restore last target shelf/novel once shelves load
  useEffect(() => {
    if (!shelves?.length || shelfId) return;
    const saved = loadSavedTarget();
    const pick = shelves.find((s) => s.id === saved.shelfId)?.id || shelves.find((s) => s.id === activeShelfId)?.id || shelves[0].id;
    setShelfId(pick);
  }, [shelves, shelfId, activeShelfId]);

  useEffect(() => {
    if (!novels?.length) return;
    const saved = loadSavedTarget();
    setNovelId((cur) => {
      if (cur && novels.some((n) => n.id === cur)) return cur;
      if (saved.shelfId === shelfId && saved.novelId && novels.some((n) => n.id === saved.novelId)) return saved.novelId;
      return novels[0].id;
    });
  }, [novels, shelfId]);

  // Listen for chapter payload pushed from the Bookmarklet via postMessage
  useEffect(() => {
    let hasOpener = false;
    try {
      hasOpener = !!window.opener;
    } catch {
      hasOpener = false;
    }
    if (hasOpener) setWaitingOpener(true);

    const onMsg = (ev: MessageEvent) => {
      const d = ev.data as Partial<ImportedChapterPayload> | null;
      if (!d || d.type !== "hihon-import-chapter" || typeof d.text !== "string") return;
      setTitle(decodeStorySeedlingClient(d.title || "Chương mới").trim());
      setText(decodeStorySeedlingClient(d.text));
      setSourceUrl(d.sourceUrl || "");
      setNextUrl(d.nextUrl || "");
      setPrevUrl(d.prevUrl || "");
      try {
        setReceivedFrom(d.sourceUrl ? new URL(d.sourceUrl).hostname : "Bookmarklet");
      } catch {
        setReceivedFrom("Bookmarklet");
      }
      setWaitingOpener(false);
      setErr("");
      setInfo("Đã nhận nội dung chương từ trình duyệt!");
    };
    window.addEventListener("message", onMsg);

    const ping = () => {
      try {
        window.opener?.postMessage({ type: "hihon-import-ready" }, "*");
      } catch {
        /* ignore */
      }
    };
    if (hasOpener) {
      ping();
      const t1 = setTimeout(ping, 400);
      const t2 = setTimeout(() => setWaitingOpener(false), 3500);
      return () => {
        window.removeEventListener("message", onMsg);
        clearTimeout(t1);
        clearTimeout(t2);
      };
    }
    return () => window.removeEventListener("message", onMsg);
  }, []);

  const stats = useMemo(() => {
    const trimmed = text.trim();
    if (!trimmed) return { paras: 0, words: 0 };
    const paras = trimmed.split(/\n\s*\n/).filter((x) => x.trim()).length;
    const words = trimmed.split(/\s+/).filter(Boolean).length;
    return { paras, words };
  }, [text]);

  const pasteClipboard = async () => {
    setErr("");
    try {
      const clip = await navigator.clipboard.readText();
      if (!clip.trim()) {
        setErr("Bộ nhớ tạm đang trống.");
        return;
      }
      const decoded = decodeStorySeedlingClient(clip.trim());
      const lines = decoded.split(/\r?\n/);
      if (!title.trim() && lines.length > 1 && lines[0].trim().length < 160) {
        setTitle(lines[0].trim());
        setText(lines.slice(1).join("\n").trim());
      } else {
        setText(decoded);
      }
      setInfo("Đã dán và tự giải mã nội dung từ bộ nhớ tạm.");
    } catch {
      setErr("Trình duyệt không cho phép đọc bộ nhớ tạm tự động — hãy bấm vào ô nội dung và dán thủ công (Ctrl+V / giữ để dán).");
    }
  };

  const saveChapter = async (openReader: boolean) => {
    if (!shelfId || !novelId) {
      setErr("Hãy chọn tủ sách và bộ truyện đích.");
      return;
    }
    if (!title.trim() || !text.trim()) {
      setErr("Cần có tiêu đề và nội dung chương.");
      return;
    }
    setBusy(true);
    setErr("");
    try {
      saveTarget(shelfId, novelId);
      const res = await api<{ chapter: { id: string; number: number }; created: boolean }>(
        `${shelfApi(shelfId)}/novels/${novelId}/chapters`,
        {
          body: {
            title: title.trim(),
            text,
            ...(number.trim() ? { number: Number(number) } : {}),
            ...(sourceUrl.trim() ? { sourceUrl: sourceUrl.trim() } : {}),
            ...(nextUrl.trim() ? { nextUrl: nextUrl.trim() } : {}),
            ...(prevUrl.trim() ? { prevUrl: prevUrl.trim() } : {}),
          },
        },
      );
      qc.invalidateQueries({ queryKey: qk.chapters(shelfId, novelId) });
      qc.invalidateQueries({ queryKey: qk.novel(shelfId, novelId) });
      if (openReader) {
        router.push(`/shelf/${shelfId}/novel/${novelId}/chapter/${res.chapter.id}`);
      } else {
        setInfo(res.created ? `Đã lưu Chương ${res.chapter.number}!` : `Chương ${res.chapter.number} đã có sẵn trong truyện.`);
        setTitle("");
        setText("");
        setNumber("");
        setSourceUrl("");
        setNextUrl("");
        setPrevUrl("");
        setReceivedFrom(null);
      }
    } catch (e: any) {
      setErr(e?.message || "Không lưu được chương.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <AppShell>
      <div className="mx-auto max-w-2xl space-y-4">
        <PageHeader title="Nhận chương từ trình duyệt" back="/settings?tab=bookmarklet" backLabel="Hướng dẫn Bookmarklet" />

        {waitingOpener && (
          <Card className="flex items-center gap-3 border-primary/40 bg-primary/5 text-sm">
            <Spinner />
            <span>Đang nhận nội dung chương từ tab truyện…</span>
          </Card>
        )}

        {receivedFrom && (
          <Card className="flex flex-wrap items-center gap-2 border-green-500/40 bg-green-500/10 text-sm">
            <CheckCircle2 className="size-4 shrink-0 text-green-600 dark:text-green-400" />
            <span>Đã nhận từ <b>{receivedFrom}</b></span>
            <Badge tone="green">{stats.paras} đoạn · ~{stats.words} từ</Badge>
            {sourceUrl && (
              <a href={sourceUrl} target="_blank" rel="noreferrer" className="ml-auto inline-flex items-center gap-1 text-xs text-primary underline">
                Mở trang gốc <ExternalLink className="size-3" />
              </a>
            )}
          </Card>
        )}

        {loadingShelves ? (
          <div className="flex justify-center py-8"><Spinner /></div>
        ) : !shelves?.length ? (
          <Empty title="Chưa có tủ sách nào">
            <p>Hãy kết nối ít nhất 1 tủ sách MongoDB trong phần Cài đặt trước khi lưu chương.</p>
            <Link href="/settings?tab=shelves" className="mt-3 inline-block text-primary underline">Mở Cài đặt tủ sách</Link>
          </Empty>
        ) : (
          <Card className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor="imp-shelf">Tủ sách</Label>
                <Select id="imp-shelf" value={shelfId} onChange={(e) => { setShelfId(e.target.value); setNovelId(""); }}>
                  {shelves.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </Select>
              </div>
              <div>
                <Label htmlFor="imp-novel">Bộ truyện</Label>
                {loadingNovels ? (
                  <div className="flex min-h-11 items-center gap-2 rounded-lg border border-border px-3 text-sm text-muted-foreground"><Spinner />Đang tải…</div>
                ) : !novels?.length ? (
                  <p className="min-h-11 rounded-lg border border-dashed border-border px-3 py-2 text-xs text-muted-foreground">
                    Tủ sách này chưa có truyện. <Link href={`/shelf/${shelfId}`} className="text-primary underline">Tạo truyện mới</Link>
                  </p>
                ) : (
                  <Select id="imp-novel" value={novelId} onChange={(e) => setNovelId(e.target.value)}>
                    {novels.map((n) => <option key={n.id} value={n.id}>{n.title} ({n.chapterCount} chương)</option>)}
                  </Select>
                )}
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <Label htmlFor="imp-title">Tiêu đề chương</Label>
                <Input id="imp-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="VD: Chapter 320" required />
              </div>
              <div>
                <Label htmlFor="imp-num">Số chương (trống = tiếp theo)</Label>
                <Input id="imp-num" type="number" min={0} value={number} onChange={(e) => setNumber(e.target.value)} placeholder="Tự động" />
              </div>
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <Label htmlFor="imp-text" className="mb-0">Nội dung chương {stats.paras > 0 && <span className="font-normal text-muted-foreground">({stats.paras} đoạn)</span>}</Label>
                <Button size="sm" variant="outline" onClick={pasteClipboard}><ClipboardPaste className="size-4" />Dán từ bộ nhớ tạm</Button>
              </div>
              <Textarea id="imp-text" rows={10} value={text} onChange={(e) => setText(e.target.value)} placeholder="Bấm Bookmarklet ở tab truyện để tự điền vào đây, hoặc bấm Dán từ bộ nhớ tạm…" />
              <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
                <Sparkles className="size-3.5 text-primary" /> Tự động giải mã chữ StorySeedling &amp; lọc dòng rác khi lưu.
              </p>
            </div>

            {info && !err && <p className="rounded-lg bg-green-500/10 px-3 py-2 text-sm text-green-700 dark:text-green-400">{info}</p>}
            <ErrorText>{err}</ErrorText>

            <div className="flex flex-col gap-2 sm:flex-row">
              <Button className="flex-1" disabled={busy || !novels?.length} onClick={() => saveChapter(true)}>
                {busy ? <Spinner /> : <Languages className="size-4" />}
                Lưu &amp; Mở đọc để dịch
              </Button>
              <Button variant="outline" disabled={busy || !novels?.length} onClick={() => saveChapter(false)}>
                Lưu &amp; Ở lại
              </Button>
            </div>
          </Card>
        )}

        {!receivedFrom && !text && (
          <Card className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
            <Bookmark className="size-5 shrink-0 text-primary" />
            <span className="flex-1">Chưa cài nút <b>Gửi sang HiHon</b> trên trình duyệt? Xem hướng dẫn cài đặt 1 chạm cho máy tính và điện thoại.</span>
            <Link href="/settings?tab=bookmarklet" className="font-medium text-primary underline">Xem hướng dẫn</Link>
          </Card>
        )}
      </div>
    </AppShell>
  );
}

export default function ImportPage() {
  return <Suspense><ImportInner /></Suspense>;
}

