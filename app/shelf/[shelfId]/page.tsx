"use client";
import Link from "next/link";
import { use, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Search } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { useNovels, useShelves, qk, type Novel } from "@/hooks/queries";
import { useApp } from "@/stores/app";
import { api, shelfApi, ApiClientError } from "@/lib/api";
import { useQueryClient } from "@tanstack/react-query";
import { Button, Card, Empty, ErrorText, Input, Label, Select, Sheet, Spinner } from "@/components/ui";
import { GENRES, GENRE_LABELS } from "@/lib/schemas";
import { timeAgo } from "@/lib/utils";

function AddNovel({ shelfId, open, onClose }: { shelfId: string; open: boolean; onClose: () => void }) {
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const qc = useQueryClient(); const router = useRouter();
  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true); setErr("");
    try {
      const url = String(f.get("url") || "").trim();
      const { novel } = await api<{ novel: Novel }>(`${shelfApi(shelfId)}/novels`, { body: {
        title: f.get("title"), author: f.get("author") || undefined,
        translationStyle: { genre: f.get("genre"), pronouns: "", notes: "", noteMode: false },
      } });
      let chapterId: string | null = null;
      if (url) {
        const r = await api<{ chapter: { id: string } }>(`${shelfApi(shelfId)}/novels/${novel.id}/chapters`, { body: { url } }).catch((e) => { setErr(`Đã tạo truyện, nhưng chưa tải được chương: ${e.message}`); return null; });
        chapterId = r?.chapter.id ?? null;
      }
      qc.invalidateQueries({ queryKey: qk.novels(shelfId) });
      router.push(chapterId ? `/shelf/${shelfId}/novel/${novel.id}/chapter/${chapterId}` : `/shelf/${shelfId}/novel/${novel.id}`);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Không tạo được truyện.");
    } finally { setBusy(false); }
  };
  return (
    <Sheet open={open} onClose={onClose} title="Thêm truyện">
      <form onSubmit={submit} className="space-y-4">
        <div><Label htmlFor="title">Tên truyện</Label><Input id="title" name="title" required maxLength={300} /></div>
        <div><Label htmlFor="author">Tác giả (tuỳ chọn)</Label><Input id="author" name="author" maxLength={200} /></div>
        <div><Label htmlFor="genre">Thể loại (ảnh hưởng văn phong dịch)</Label>
          <Select id="genre" name="genre" defaultValue="doi_thuong">{GENRES.map((g) => <option key={g} value={g}>{GENRE_LABELS[g]}</option>)}</Select></div>
        <div><Label htmlFor="url">Link chương đầu tiên (tuỳ chọn)</Label><Input id="url" name="url" inputMode="url" placeholder="https://..." /></div>
        <ErrorText>{err}</ErrorText>
        <Button type="submit" className="w-full" disabled={busy}>{busy ? <><Spinner />Đang tạo…</> : "Tạo truyện"}</Button>
      </form>
    </Sheet>
  );
}

function Cover({ n }: { n: Novel }) {
  if (n.coverUrl) return <img src={n.coverUrl} alt="" loading="lazy" className="aspect-[2/3] w-full rounded-lg object-cover" />;
  const hue = [...n.title].reduce((a, c) => a + c.charCodeAt(0), 0) % 360;
  return <div className="flex aspect-[2/3] w-full items-center justify-center rounded-lg p-2 text-center text-sm font-semibold text-white" style={{ background: `linear-gradient(160deg,hsl(${hue} 55% 45%),hsl(${(hue + 40) % 360} 55% 30%))` }}>{n.title}</div>;
}

export default function ShelfPage({ params }: { params: Promise<{ shelfId: string }> }) {
  const { shelfId } = use(params);
  const { data: novels, isLoading, error } = useNovels(shelfId);
  const { data: shelves } = useShelves();
  const setActive = useApp((s) => s.setActiveShelf);
  const router = useRouter();
  const [q, setQ] = useState(""); const [sort, setSort] = useState<"recent" | "title" | "updated">("recent");
  const [adding, setAdding] = useState(false);
  useEffect(() => setActive(shelfId), [shelfId, setActive]);
  const list = useMemo(() => {
    const l = (novels ?? []).filter((n) => !q || n.title.toLowerCase().includes(q.toLowerCase()) || n.originalTitle?.toLowerCase().includes(q.toLowerCase()));
    return [...l].sort((a, b) => sort === "title" ? a.title.localeCompare(b.title, "vi") : sort === "updated" ? b.updatedAt.localeCompare(a.updatedAt) : (b.lastReadAt ?? b.updatedAt).localeCompare(a.lastReadAt ?? a.updatedAt));
  }, [novels, q, sort]);

  return (
    <AppShell wide>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {shelves && shelves.length > 1 ? (
          <Select value={shelfId} onChange={(e) => router.push(`/shelf/${e.target.value}`)} className="w-auto font-semibold">{shelves.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>
        ) : <h1 className="text-xl font-semibold">{shelves?.find((s) => s.id === shelfId)?.name ?? "Tủ sách"}</h1>}
        <Button className="ml-auto" onClick={() => setAdding(true)}><Plus className="size-4" />Thêm truyện</Button>
      </div>
      <div className="mb-4 flex gap-2">
        <div className="relative flex-1"><Search className="absolute left-3 top-3.5 size-4 text-muted-foreground" /><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm truyện…" className="pl-9" /></div>
        <Select value={sort} onChange={(e) => setSort(e.target.value as any)} className="w-36"><option value="recent">Đọc gần đây</option><option value="updated">Mới cập nhật</option><option value="title">Tên A-Z</option></Select>
      </div>
      {error ? <ErrorText>{(error as Error).message}</ErrorText> : isLoading ? <div className="flex justify-center py-20"><Spinner /></div> : !list.length ? (
        <Empty title={q ? "Không tìm thấy truyện" : "Tủ sách trống"}>{!q && "Bấm “Thêm truyện” và dán link chương đầu tiên để bắt đầu."}</Empty>
      ) : (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
          {list.map((n) => {
            const pct = n.progress && n.chapterCount ? Math.min(100, Math.round((n.progress.chapterNumber / n.chapterCount) * 100)) : 0;
            return (
              <Card key={n.id} className="flex flex-col gap-2 p-2">
                <Link href={`/shelf/${shelfId}/novel/${n.id}`}><Cover n={n} /></Link>
                <Link href={`/shelf/${shelfId}/novel/${n.id}`} className="line-clamp-2 text-sm font-medium">{n.title}</Link>
                <div className="h-1 rounded-full bg-muted"><div className="h-1 rounded-full bg-primary" style={{ width: `${pct}%` }} /></div>
                <p className="text-xs text-muted-foreground">{n.chapterCount} chương{n.lastReadAt ? ` · ${timeAgo(n.lastReadAt)}` : ""}</p>
                {n.progress && <Link href={`/shelf/${shelfId}/novel/${n.id}/chapter/${n.progress.chapterId}?p=${n.progress.paragraphOrder}`} className="rounded-md bg-primary/10 py-1.5 text-center text-xs font-medium text-primary">Đọc tiếp chương {n.progress.chapterNumber}</Link>}
              </Card>
            );
          })}
        </div>
      )}
      <AddNovel shelfId={shelfId} open={adding} onClose={() => setAdding(false)} />
    </AppShell>
  );
}
