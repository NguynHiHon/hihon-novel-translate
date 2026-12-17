"use client";
// Glossary, characters and summaries: used on the novel page and in the reader side panel.
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Trash2, Pencil, RotateCcw, Check, X } from "lucide-react";
import { api, shelfApi } from "@/lib/api";
import { qk } from "@/hooks/queries";
import { Badge, Button, Empty, ErrorText, Input, Select, Spinner, Textarea } from "@/components/ui";

interface Glossary { id: string; term: string; translation: string; type: string; note: string }
interface Character { id: string; originalName: string; translatedName: string; aliases: string[]; gender: string; pronouns: { self: string; others: string }; relationships: { name: string; relation: string; addressAs: string }[]; description: string }
interface Summary { id: string; chapterNumber: number; content: string; source: "ai" | "user"; status: "active" | "deleted"; history: { content: string; source: string; at: string }[] }

const TYPE_LABEL: Record<string, string> = { name: "Tên", place: "Địa danh", skill: "Kỹ năng", item: "Vật phẩm", other: "Khác" };
const GENDER_LABEL: Record<string, string> = { male: "Nam", female: "Nữ", other: "Khác", unknown: "?" };

export function GlossaryPanel({ shelfId, novelId }: { shelfId: string; novelId: string }) {
  const base = `${shelfApi(shelfId)}/novels/${novelId}/glossary`;
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: qk.glossary(shelfId, novelId), queryFn: () => api<{ items: Glossary[] }>(base).then((r) => r.items) });
  const [err, setErr] = useState(""); const [q, setQ] = useState("");
  const refresh = () => qc.invalidateQueries({ queryKey: qk.glossary(shelfId, novelId) });
  const add = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault(); const form = e.currentTarget; const f = new FormData(form); setErr("");
    try { await api(base, { body: { term: f.get("term"), translation: f.get("translation"), type: f.get("type") } }); form.reset(); refresh(); } catch (e: any) { setErr(e.message); }
  };
  const list = (data ?? []).filter((g) => !q || g.term.includes(q) || g.translation.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="space-y-3">
      <form onSubmit={add} className="grid grid-cols-2 gap-2">
        <Input name="term" placeholder="Từ gốc" required /><Input name="translation" placeholder="Dịch thành" required />
        <Select name="type" defaultValue="name">{Object.entries(TYPE_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>
        <Button type="submit">Thêm</Button>
      </form>
      <ErrorText>{err}</ErrorText>
      {(data?.length ?? 0) > 8 && <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Lọc…" />}
      {isLoading ? <Spinner /> : !list.length ? <Empty title="Chưa có thuật ngữ" /> : (
        <ul className="divide-y divide-border">
          {list.map((g) => (
            <li key={g.id} className="flex items-center gap-2 py-2 text-sm">
              <span className="font-medium">{g.term}</span><span className="text-muted-foreground">→</span><span className="flex-1">{g.translation}</span>
              <Badge>{TYPE_LABEL[g.type] ?? g.type}</Badge>
              <Button size="icon" variant="ghost" aria-label="Xoá" onClick={async () => { await api(`${base}/${g.id}`, { method: "DELETE" }); refresh(); }}><Trash2 className="size-4" /></Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function CharacterForm({ initial, onSave, onCancel }: { initial?: Partial<Character>; onSave: (c: any) => Promise<void>; onCancel?: () => void }) {
  const [err, setErr] = useState("");
  return (
    <form className="space-y-2 rounded-lg border border-border p-3" onSubmit={async (e) => {
      e.preventDefault(); const f = new FormData(e.currentTarget); setErr("");
      try {
        await onSave({
          originalName: f.get("originalName"), translatedName: f.get("translatedName"), gender: f.get("gender"),
          aliases: String(f.get("aliases") || "").split(",").map((s) => s.trim()).filter(Boolean),
          pronouns: { self: f.get("self"), others: f.get("others") }, description: f.get("description"),
        });
      } catch (e: any) { setErr(e.message); }
    }}>
      <div className="grid grid-cols-2 gap-2">
        <Input name="originalName" placeholder="Tên gốc" defaultValue={initial?.originalName} required readOnly={!!initial?.id} />
        <Input name="translatedName" placeholder="Tên dịch" defaultValue={initial?.translatedName} />
        <Select name="gender" defaultValue={initial?.gender ?? "unknown"}>{Object.entries(GENDER_LABEL).map(([v, l]) => <option key={v} value={v}>{l === "?" ? "Chưa rõ" : l}</option>)}</Select>
        <Input name="aliases" placeholder="Biệt danh (cách nhau dấu phẩy)" defaultValue={initial?.aliases?.join(", ")} />
        <Input name="self" placeholder="Tự xưng (ta, tôi…)" defaultValue={initial?.pronouns?.self} />
        <Input name="others" placeholder="Gọi người khác (ngươi…)" defaultValue={initial?.pronouns?.others} />
      </div>
      <Textarea name="description" rows={2} placeholder="Mô tả, quan hệ, cách gọi nhau…" defaultValue={initial?.description} />
      <ErrorText>{err}</ErrorText>
      <div className="flex gap-2"><Button type="submit" size="sm">Lưu</Button>{onCancel && <Button size="sm" variant="ghost" onClick={onCancel}>Huỷ</Button>}</div>
    </form>
  );
}

export function CharactersPanel({ shelfId, novelId }: { shelfId: string; novelId: string }) {
  const base = `${shelfApi(shelfId)}/novels/${novelId}/characters`;
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: qk.characters(shelfId, novelId), queryFn: () => api<{ items: Character[] }>(base).then((r) => r.items) });
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: qk.characters(shelfId, novelId) });
  return (
    <div className="space-y-3">
      {editing === "new" ? <CharacterForm onCancel={() => setEditing(null)} onSave={async (c) => { await api(base, { body: c }); setEditing(null); refresh(); }} />
        : <Button variant="outline" className="w-full" onClick={() => setEditing("new")}>Thêm nhân vật</Button>}
      {isLoading ? <Spinner /> : !data?.length ? <Empty title="Chưa có nhân vật">AI sẽ gợi ý nhân vật mới sau mỗi chương dịch.</Empty> : (
        <ul className="space-y-2">
          {data.map((c) => editing === c.id ? (
            <li key={c.id}><CharacterForm initial={c} onCancel={() => setEditing(null)} onSave={async (v) => { const { originalName, ...rest } = v; void originalName; await api(`${base}/${c.id}`, { method: "PATCH", body: rest }); setEditing(null); refresh(); }} /></li>
          ) : (
            <li key={c.id} className="rounded-lg border border-border p-3 text-sm">
              <div className="flex items-center gap-2">
                <span className="font-medium">{c.translatedName || c.originalName}</span>
                {c.translatedName && <span className="text-muted-foreground">({c.originalName})</span>}
                <Badge tone={c.gender === "female" ? "red" : c.gender === "male" ? "blue" : "default"}>{GENDER_LABEL[c.gender]}</Badge>
                <span className="ml-auto flex">
                  <Button size="icon" variant="ghost" aria-label="Sửa" onClick={() => setEditing(c.id)}><Pencil className="size-4" /></Button>
                  <Button size="icon" variant="ghost" aria-label="Xoá" onClick={async () => { await api(`${base}/${c.id}`, { method: "DELETE" }); refresh(); }}><Trash2 className="size-4" /></Button>
                </span>
              </div>
              {(c.pronouns?.self || c.pronouns?.others) && <p className="text-muted-foreground">Xưng “{c.pronouns.self}”, gọi “{c.pronouns.others}”</p>}
              {c.description && <p className="mt-1">{c.description}</p>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function SummariesPanel({ shelfId, novelId, highlight }: { shelfId: string; novelId: string; highlight?: number }) {
  const base = `${shelfApi(shelfId)}/novels/${novelId}/summaries`;
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: qk.summaries(shelfId, novelId), queryFn: () => api<{ summaries: Summary[] }>(`${base}?all=1`).then((r) => r.summaries) });
  const [editing, setEditing] = useState<number | null>(null); const [text, setText] = useState("");
  const refresh = () => qc.invalidateQueries({ queryKey: qk.summaries(shelfId, novelId) });
  if (isLoading) return <Spinner />;
  if (!data?.length) return <Empty title="Chưa có tóm tắt">Tóm tắt được AI tạo sau khi dịch xong mỗi chương, và dùng làm ngữ cảnh cho các chương sau.</Empty>;
  const list = highlight !== undefined ? [...data].sort((a, b) => Math.abs(a.chapterNumber - highlight) - Math.abs(b.chapterNumber - highlight)) : [...data].reverse();
  return (
    <ul className="space-y-2">
      {list.map((s) => (
        <li key={s.id} className={`rounded-lg border border-border p-3 text-sm ${s.status === "deleted" ? "opacity-50" : ""}`}>
          <div className="mb-1 flex items-center gap-2">
            <span className="font-medium">Chương {s.chapterNumber}</span>
            <Badge tone={s.source === "ai" ? "blue" : "green"}>{s.source === "ai" ? "AI" : "Bạn sửa"}</Badge>
            {s.status === "deleted" && <Badge tone="red">Đã xoá</Badge>}
            <span className="ml-auto flex">
              {s.status === "active" ? <>
                <Button size="icon" variant="ghost" aria-label="Sửa" onClick={() => { setEditing(s.chapterNumber); setText(s.content); }}><Pencil className="size-4" /></Button>
                <Button size="icon" variant="ghost" aria-label="Xoá" onClick={async () => { await api(base, { method: "DELETE", body: { chapterNumber: s.chapterNumber } }); refresh(); }}><Trash2 className="size-4" /></Button>
              </> : <Button size="icon" variant="ghost" aria-label="Khôi phục" onClick={async () => { await api(base, { method: "DELETE", body: { chapterNumber: s.chapterNumber, restore: true } }); refresh(); }}><RotateCcw className="size-4" /></Button>}
            </span>
          </div>
          {editing === s.chapterNumber ? (
            <div className="space-y-2">
              <Textarea rows={5} value={text} onChange={(e) => setText(e.target.value)} />
              <div className="flex gap-2">
                <Button size="sm" onClick={async () => { await api(base, { method: "PUT", body: { chapterNumber: s.chapterNumber, content: text, source: "user" } }); setEditing(null); refresh(); }}><Check className="size-4" />Lưu</Button>
                <Button size="sm" variant="ghost" onClick={() => setEditing(null)}><X className="size-4" />Huỷ</Button>
              </div>
            </div>
          ) : <p className="whitespace-pre-wrap">{s.content}</p>}
        </li>
      ))}
    </ul>
  );
}
