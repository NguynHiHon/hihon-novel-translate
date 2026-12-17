"use client";
import Link from "next/link";
import { use, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Download, Languages, Plus, Trash2, Square } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { useChapters, useNovel, qk, type Chapter, type ChapterFull } from "@/hooks/queries";
import { api, shelfApi } from "@/lib/api";
import { translateChapter } from "@/lib/ai/translator";
import { GlossaryPanel, CharactersPanel, SummariesPanel } from "@/components/novel/ContextPanels";
import { Badge, Button, Card, Empty, ErrorText, Input, Label, Select, Sheet, Spinner, Tabs, Textarea } from "@/components/ui";
import { GENRES, GENRE_LABELS } from "@/lib/schemas";
import { useApp } from "@/stores/app";
import { SOURCE_SITES, SOURCE_SITE_IDS, detectSite, hostOf, siteLabel, type SourceSite } from "@/lib/sources";
import { cn } from "@/lib/utils";

const STATUS: Record<Chapter["status"], { label: string; tone: "default" | "amber" | "green" | "blue" }> = {
  raw: { label: "Chưa dịch", tone: "default" }, translating: { label: "Đang dịch", tone: "amber" },
  translated: { label: "Đã dịch", tone: "green" }, edited: { label: "Đã sửa", tone: "blue" },
};

function AddChapter({ shelfId, novelId, open, onClose, lastNextUrl, defaultSite }: { shelfId: string; novelId: string; open: boolean; onClose: () => void; lastNextUrl?: string; defaultSite?: string }) {
  const [mode, setMode] = useState<"url" | "paste">("url");
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const [url, setUrl] = useState(lastNextUrl ?? "");
  const [site, setSite] = useState<SourceSite>((SOURCE_SITE_IDS as readonly string[]).includes(defaultSite ?? "") ? (defaultSite as SourceSite) : "auto");
  const [lastSeed, setLastSeed] = useState(lastNextUrl);
  if (lastSeed !== lastNextUrl) { setLastSeed(lastNextUrl); setUrl(lastNextUrl ?? ""); }
  const detected = detectSite(url);
  const mismatch = site !== "auto" && site !== "generic" && detected && detected !== "generic" && detected !== site;
  const unknownHost = site === "auto" && detected === "generic";
  const qc = useQueryClient();
  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault(); const form = e.currentTarget; const f = new FormData(form); setBusy(true); setErr("");
    try {
      const num = f.get("number") ? Number(f.get("number")) : undefined;
      await api(`${shelfApi(shelfId)}/novels/${novelId}/chapters`, { body: mode === "url" ? { url: url.trim(), number: num, site } : { title: f.get("title"), text: f.get("text"), number: num } });
      qc.invalidateQueries({ queryKey: qk.chapters(shelfId, novelId) }); qc.invalidateQueries({ queryKey: qk.novel(shelfId, novelId) });
      form.reset(); onClose();
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  const info = SOURCE_SITES.find((x) => x.id === (site === "auto" ? detected : site));
  return (
    <Sheet open={open} onClose={onClose} title="Thêm chương">
      <Tabs value={mode} onChange={setMode} items={[{ value: "url", label: "Từ link" }, { value: "paste", label: "Dán nội dung" }]} className="mb-4" />
      <form onSubmit={submit} className="space-y-3">
        {mode === "url" ? <>
          <div>
            <Label htmlFor="site">Trang nguồn</Label>
            <Select id="site" value={site} onChange={(e) => setSite(e.target.value as SourceSite)} className="min-h-11">
              {SOURCE_SITES.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
            </Select>
          </div>
          <div>
            <Label htmlFor="url">Link chương</Label>
            <Input id="url" name="url" inputMode="url" required value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://..." />
            {url && detected && (
              <p className={cn("mt-1 text-xs", mismatch ? "text-amber-600" : "text-muted-foreground")}>
                {mismatch ? <>Link này có vẻ thuộc <b>{siteLabel(detected)}</b> nhưng bạn đang chọn <b>{siteLabel(site)}</b>. <button type="button" className="underline" onClick={() => setSite("auto")}>Để tự nhận diện</button></>
                  : site === "auto" ? (unknownHost ? <>Chưa có cách đọc riêng cho {hostOf(url)}, sẽ dùng bộ lọc chung.</> : <>Nhận diện: <b>{siteLabel(detected)}</b></>)
                  : <>Đọc theo kiểu <b>{siteLabel(site)}</b></>}
                {info?.note ? <> · {info.note}</> : null}
              </p>
            )}
          </div>
        </> : <>
          <div><Label htmlFor="title">Tiêu đề chương</Label><Input id="title" name="title" required /></div>
          <div><Label htmlFor="text">Nội dung (mỗi đoạn một dòng hoặc cách nhau dòng trống)</Label><Textarea id="text" name="text" rows={10} required /></div>
        </>}
        <div><Label htmlFor="number">Số chương (để trống = tiếp theo)</Label><Input id="number" name="number" type="number" min={0} /></div>
        <ErrorText>{err}</ErrorText>
        {mode === "url" && /403|cloudflare|chống bot/i.test(err) && (
          <p className="rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-xs text-muted-foreground">
            Trang này chặn IP máy chủ Vercel. Bạn có thể dùng{" "}
            <Link href="/settings?tab=bookmarklet" onClick={onClose} className="font-medium text-primary underline">Bookmarklet lấy chương 1 chạm</Link>{" "}
            từ trình duyệt thay cho dán tay.
          </p>
        )}
        <Button type="submit" className="w-full" disabled={busy}>{busy ? <><Spinner />Đang tải…</> : "Thêm"}</Button>
      </form>
    </Sheet>
  );
}

function StyleSettings({ shelfId, novelId }: { shelfId: string; novelId: string }) {
  const { data: novel } = useNovel(shelfId, novelId);
  const qc = useQueryClient(); const router = useRouter();
  const [saved, setSaved] = useState(false);
  if (!novel) return <Spinner />;
  const st = novel.translationStyle;
  return (
    <form className="space-y-3" onSubmit={async (e) => {
      e.preventDefault(); const f = new FormData(e.currentTarget);
      await api(`${shelfApi(shelfId)}/novels/${novelId}`, { method: "PATCH", body: {
        title: f.get("title"), author: f.get("author") || undefined, coverUrl: f.get("coverUrl") || "", description: f.get("description") || undefined,
        translationStyle: { genre: f.get("genre"), pronouns: f.get("pronouns"), notes: f.get("notes"), noteMode: f.get("noteMode") === "on" },
      } });
      qc.invalidateQueries({ queryKey: qk.novel(shelfId, novelId) }); qc.invalidateQueries({ queryKey: qk.novels(shelfId) });
      setSaved(true); setTimeout(() => setSaved(false), 2000);
    }}>
      <div><Label>Tên truyện</Label><Input name="title" defaultValue={novel.title} required /></div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div><Label>Tác giả</Label><Input name="author" defaultValue={novel.author} /></div>
        <div><Label>Ảnh bìa (URL)</Label><Input name="coverUrl" type="url" defaultValue={novel.coverUrl} /></div>
      </div>
      <div><Label>Giới thiệu</Label><Textarea name="description" rows={3} defaultValue={novel.description} /></div>
      <div><Label>Thể loại / văn phong</Label><Select name="genre" defaultValue={st.genre}>{GENRES.map((g) => <option key={g} value={g}>{GENRE_LABELS[g]}</option>)}</Select></div>
      <div><Label>Chỉ định xưng hô</Label><Textarea name="pronouns" rows={3} defaultValue={st.pronouns} placeholder="VD: Lâm Phong tự xưng 'ta', gọi sư phụ là 'người'…" /></div>
      <div><Label>Ghi chú cho AI</Label><Textarea name="notes" rows={3} defaultValue={st.notes} placeholder="VD: giữ nguyên tên tiếng Nhật, không dịch hậu tố -san…" /></div>
      <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" name="noteMode" defaultChecked={st.noteMode} className="size-5 shrink-0" />Thêm chú thích Hán Việt / thành ngữ cuối chương</label>
      <div className="flex gap-2">
        <Button type="submit">{saved ? "Đã lưu" : "Lưu"}</Button>
        <Button variant="danger" className="ml-auto" onClick={async () => {
          if (!confirm(`Xoá truyện "${novel.title}" và toàn bộ chương? Không thể hoàn tác.`)) return;
          await api(`${shelfApi(shelfId)}/novels/${novelId}`, { method: "DELETE" });
          qc.invalidateQueries({ queryKey: qk.novels(shelfId) }); router.push(`/shelf/${shelfId}`);
        }}><Trash2 className="size-4" />Xoá truyện</Button>
      </div>
    </form>
  );
}

export default function NovelPage({ params }: { params: Promise<{ shelfId: string; novelId: string }> }) {
  const { shelfId, novelId } = use(params);
  const { data: novel } = useNovel(shelfId, novelId);
  const { data: chapters, isLoading } = useChapters(shelfId, novelId);
  const [tab, setTab] = useState<"chapters" | "characters" | "glossary" | "summaries" | "settings">("chapters");
  const [adding, setAdding] = useState(false);
  const [batch, setBatch] = useState<{ running: boolean; msg: string }>({ running: false, msg: "" });
  const [err, setErr] = useState("");
  const abortRef = useRef<AbortController | null>(null);
  const qc = useQueryClient();
  const autoSummary = useApp((s) => s.reader.autoSummary);
  const last = chapters?.at(-1);

  /** Fetch next chapters by following nextUrl from the last chapter. */
  const fetchNext = async (count: number) => {
    setErr(""); setBatch({ running: true, msg: "" });
    try {
      let url = last?.nextUrl;
      for (let i = 0; i < count && url; i++) {
        setBatch({ running: true, msg: `Đang tải chương ${i + 1}/${count}…` });
        const r = await api<{ chapter: Chapter }>(`${shelfApi(shelfId)}/novels/${novelId}/chapters`, { body: { url, site: (SOURCE_SITE_IDS as readonly string[]).includes(novel?.sourceSite ?? "") ? novel!.sourceSite : "auto" } });
        url = r.chapter.nextUrl;
      }
    } catch (e: any) { setErr(e.message); }
    qc.invalidateQueries({ queryKey: qk.chapters(shelfId, novelId) }); qc.invalidateQueries({ queryKey: qk.novel(shelfId, novelId) });
    setBatch({ running: false, msg: "" });
  };

  /** Batch translate untranslated chapters in this tab, one after another. */
  const translateAll = async () => {
    const todo = (chapters ?? []).filter((c) => c.status === "raw" || c.status === "translating");
    if (!todo.length) return;
    const ac = new AbortController(); abortRef.current = ac;
    setErr("");
    try {
      for (let i = 0; i < todo.length; i++) {
        const c = todo[i];
        setBatch({ running: true, msg: `Chương ${c.number} (${i + 1}/${todo.length})` });
        const full = await api<ChapterFull>(`${shelfApi(shelfId)}/chapters/${c.id}`);
        await translateChapter({ shelfId, chapter: full.chapter, paragraphs: full.paragraphs, signal: ac.signal, summarize: autoSummary,
          onProgress: (d, t) => setBatch({ running: true, msg: `Chương ${c.number} (${i + 1}/${todo.length}): ${d}/${t} đoạn` }) });
        qc.invalidateQueries({ queryKey: qk.chapters(shelfId, novelId) });
        qc.removeQueries({ queryKey: qk.chapter(shelfId, c.id) });
      }
    } catch (e: any) { if (e?.kind !== "aborted") setErr(e.message); }
    setBatch({ running: false, msg: "" });
    qc.invalidateQueries({ queryKey: qk.chapters(shelfId, novelId) });
  };

  return (
    <AppShell>
      <Link href={`/shelf/${shelfId}`} className="mb-2 inline-flex min-h-11 items-center gap-1 pr-3 text-sm text-muted-foreground"><ArrowLeft className="size-4" />Tủ sách</Link>
      <h1 className="text-2xl font-semibold">{novel?.title ?? "…"}</h1>
      {novel && <p className="mb-4 text-sm text-muted-foreground">{novel.author ? `${novel.author} · ` : ""}{novel.chapterCount} chương · {GENRE_LABELS[novel.translationStyle.genre as keyof typeof GENRE_LABELS]}{novel.sourceSite ? ` · ${novel.sourceSite}` : ""}</p>}
      <Tabs value={tab} onChange={setTab} className="mb-4" items={[
        { value: "chapters", label: "Chương" }, { value: "characters", label: "Nhân vật" }, { value: "glossary", label: "Thuật ngữ" },
        { value: "summaries", label: "Tóm tắt" }, { value: "settings", label: "Cài đặt" },
      ]} />
      {tab === "chapters" && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {novel?.progress && <Link href={`/shelf/${shelfId}/novel/${novelId}/chapter/${novel.progress.chapterId}?p=${novel.progress.paragraphOrder}`}><Button>Đọc tiếp chương {novel.progress.chapterNumber}</Button></Link>}
            <Button variant="outline" onClick={() => setAdding(true)}><Plus className="size-4" />Thêm chương</Button>
            {last?.nextUrl && <Button variant="outline" disabled={batch.running} onClick={() => fetchNext(5)}><Download className="size-4" />Tải 5 chương tiếp</Button>}
            {batch.running && abortRef.current ? <Button variant="danger" onClick={() => abortRef.current?.abort()}><Square className="size-4" />Dừng</Button>
              : <Button variant="outline" disabled={batch.running || !chapters?.some((c) => c.status === "raw")} onClick={translateAll}><Languages className="size-4" />Dịch tất cả chương chưa dịch</Button>}
          </div>
          {batch.msg && <p className="flex items-center gap-2 text-sm"><Spinner />{batch.msg}</p>}
          <ErrorText>{err}</ErrorText>
          {isLoading ? <Spinner /> : !chapters?.length ? <Empty title="Chưa có chương nào">Thêm chương bằng link hoặc dán nội dung.</Empty> : (
            <Card className="divide-y divide-border p-0">
              {chapters.map((c) => (
                <Link key={c.id} href={`/shelf/${shelfId}/novel/${novelId}/chapter/${c.id}`} className="flex min-h-12 items-center gap-3 px-4 py-2 hover:bg-muted">
                  <span className="w-10 shrink-0 text-sm text-muted-foreground">#{c.number}</span>
                  <span className="flex-1 truncate">{c.translatedTitle || c.title}</span>
                  {c.status === "translating" && <span className="text-xs text-muted-foreground">{c.translatedCount}/{c.paragraphCount}</span>}
                  {!!c.reviewCount && <Badge tone="amber">{c.reviewCount} cần rà soát</Badge>}
                  <Badge tone={STATUS[c.status].tone}>{STATUS[c.status].label}</Badge>
                </Link>
              ))}
            </Card>
          )}
        </div>
      )}
      {tab === "characters" && <CharactersPanel shelfId={shelfId} novelId={novelId} />}
      {tab === "glossary" && <GlossaryPanel shelfId={shelfId} novelId={novelId} />}
      {tab === "summaries" && <SummariesPanel shelfId={shelfId} novelId={novelId} />}
      {tab === "settings" && <StyleSettings shelfId={shelfId} novelId={novelId} />}
      <AddChapter shelfId={shelfId} novelId={novelId} open={adding} onClose={() => setAdding(false)} lastNextUrl={last?.nextUrl} defaultSite={novel?.sourceSite} />
    </AppShell>
  );
}
