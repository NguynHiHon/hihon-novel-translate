"use client";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api, shelfApi } from "@/lib/api";
import { qk } from "@/hooks/queries";
import type { Suggestions } from "@/lib/ai/translator";
import { Button, Empty } from "@/components/ui";

/** AI-suggested new characters/terms after a chapter. The user decides what to keep. */
export function SuggestionsPanel({ shelfId, novelId, s, onChange }: { shelfId: string; novelId: string; s: Suggestions | null; onChange: (s: Suggestions | null) => void }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  if (!s || (!s.characters.length && !s.glossary.length)) return <Empty title="Không có gợi ý mới">Sau khi dịch xong một chương, AI sẽ gợi ý nhân vật và thuật ngữ mới ở đây.</Empty>;
  const base = `${shelfApi(shelfId)}/novels/${novelId}`;
  const acceptAll = async () => {
    setBusy(true);
    try {
      if (s.characters.length) await api(`${base}/characters`, { body: { items: s.characters.map((c) => ({ originalName: c.originalName, translatedName: c.translatedName ?? "", gender: ["male", "female", "other"].includes(c.gender) ? c.gender : "unknown", pronouns: { self: c.pronouns?.self ?? "", others: c.pronouns?.others ?? "" }, description: c.description ?? "" })) } });
      if (s.glossary.length) await api(`${base}/glossary`, { body: { items: s.glossary.map((g) => ({ term: g.term, translation: g.translation, type: ["name", "place", "skill", "item"].includes(g.type ?? "") ? g.type : "other" })) } });
      qc.invalidateQueries({ queryKey: qk.characters(shelfId, novelId) }); qc.invalidateQueries({ queryKey: qk.glossary(shelfId, novelId) });
      onChange(null);
    } finally { setBusy(false); }
  };
  return (
    <div className="space-y-3 text-sm">
      <Button className="w-full" onClick={acceptAll} disabled={busy}>Lưu tất cả gợi ý</Button>
      {!!s.characters.length && <h3 className="font-medium">Nhân vật mới</h3>}
      {s.characters.map((c, i) => (
        <div key={c.originalName} className="flex items-center gap-2 rounded-lg border border-border p-2">
          <div className="flex-1"><b>{c.translatedName}</b> <span className="text-muted-foreground">({c.originalName})</span>{c.description && <p className="text-muted-foreground">{c.description}</p>}</div>
          <Button size="sm" variant="ghost" onClick={() => onChange({ ...s, characters: s.characters.filter((_, j) => j !== i) })}>Bỏ</Button>
        </div>
      ))}
      {!!s.glossary.length && <h3 className="font-medium">Thuật ngữ mới</h3>}
      {s.glossary.map((g, i) => (
        <div key={g.term} className="flex items-center gap-2 rounded-lg border border-border p-2">
          <span className="flex-1">{g.term} → <b>{g.translation}</b></span>
          <Button size="sm" variant="ghost" onClick={() => onChange({ ...s, glossary: s.glossary.filter((_, j) => j !== i) })}>Bỏ</Button>
        </div>
      ))}
    </div>
  );
}
