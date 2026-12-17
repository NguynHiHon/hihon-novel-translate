"use client";
import { memo, useEffect, useRef, useState } from "react";
import { History, Undo2 } from "lucide-react";
import { api, ApiClientError } from "@/lib/api";
import type { ReadMode } from "@/stores/app";
import { Button, Spinner } from "@/components/ui";
import { cn, timeAgo } from "@/lib/utils";

export interface PState { id: string; order: number; original: string; ai: string; edited: string | null; version: number; streaming?: boolean; qaOk?: boolean; flagged?: boolean }

interface Props {
  p: PState; mode: ReadMode; shelfId: string; active: boolean;
  onActivate: (order: number | null) => void;
  onSaved: (order: number, patch: Partial<PState>) => void;
}

/** One paragraph. Memoised so streaming/editing one paragraph does not re-render the whole chapter. */
export const ParagraphView = memo(function ParagraphView({ p, mode, shelfId, active, onActivate, onSaved }: Props) {
  const text = p.edited ?? p.ai;
  if (mode === "translated") {
    return <p data-order={p.order} className={cn("para mb-[1em]", p.streaming && "streaming", !text && "text-muted-foreground italic", p.flagged && "border-l-2 border-amber-500 pl-2")}>{text || p.original}</p>;
  }
  if (mode === "bilingual") {
    return (
      <div data-order={p.order} className={cn("para mb-[1.2em]", p.flagged && "border-l-2 border-amber-500 pl-2")}>
        <p className="mb-1 text-[0.85em] text-muted-foreground">{p.original}</p>
        <p className={cn(p.streaming && "streaming")}>{text || <span className="text-muted-foreground italic">…</span>}</p>
      </div>
    );
  }
  return <EditRow p={p} shelfId={shelfId} active={active} onActivate={onActivate} onSaved={onSaved} />;
});

function EditRow({ p, shelfId, active, onActivate, onSaved }: Omit<Props, "mode">) {
  const shown = p.edited ?? p.ai;
  const [value, setValue] = useState(shown);
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [err, setErr] = useState("");
  const [history, setHistory] = useState<{ id: string; text: string; source: string; createdAt: string }[] | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const version = useRef(p.version);
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => { if (!active) setValue(p.edited ?? p.ai); }, [p.edited, p.ai, active]);
  useEffect(() => { version.current = p.version; }, [p.version]);
  useEffect(() => {
    if (active && ref.current) { ref.current.focus(); ref.current.setSelectionRange(ref.current.value.length, ref.current.value.length); ref.current.style.height = "auto"; ref.current.style.height = ref.current.scrollHeight + "px"; }
  }, [active]);

  const save = async (edited: string | null) => {
    setState("saving"); setErr("");
    try {
      const r = await api<{ paragraph: { edited: string | null; version: number } }>(`/api/shelves/${shelfId}/paragraphs/${p.id}`, { method: "PATCH", body: { edited, version: version.current } });
      version.current = r.paragraph.version;
      onSaved(p.order, { edited: r.paragraph.edited, version: r.paragraph.version });
      setState("saved");
    } catch (e) {
      setState("error"); setErr(e instanceof ApiClientError ? e.message : "Không lưu được");
    }
  };
  const onChange = (v: string) => {
    setValue(v);
    if (ref.current) { ref.current.style.height = "auto"; ref.current.style.height = ref.current.scrollHeight + "px"; }
    if (timer.current) clearTimeout(timer.current);
    // Autosave with debounce. Saving the AI text unchanged clears the edit.
    timer.current = setTimeout(() => save(v.trim() === p.ai.trim() ? null : v), 900);
  };

  return (
    <div data-order={p.order} className={cn("para mb-3 grid gap-2 rounded-lg p-2 md:grid-cols-2", active ? "bg-muted" : "hover:bg-muted/60")}>
      <p className="text-[0.85em] text-muted-foreground">{p.original}</p>
      <div>
        {active ? (
          <>
            <textarea ref={ref} value={value} onChange={(e) => onChange(e.target.value)} rows={2}
              onBlur={() => { if (timer.current) { clearTimeout(timer.current); timer.current = null; if (value !== shown) void save(value.trim() === p.ai.trim() ? null : value); } }}
              className="w-full resize-none rounded-md border border-primary bg-card p-2 outline-none" />
            <div className="mt-1 flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
              {state === "saving" && <><Spinner className="size-3" />Đang lưu…</>}
              {state === "saved" && "Đã lưu"}
              {state === "error" && <span className="text-red-600">{err}</span>}
              <span className="ml-auto flex gap-1">
                {p.edited !== null && <Button size="sm" variant="ghost" onClick={() => { setValue(p.ai); void save(null); }}><Undo2 className="size-3" />Về bản AI</Button>}
                <Button size="sm" variant="ghost" onClick={async () => {
                  const r = await api<{ revisions: any[] }>(`/api/shelves/${shelfId}/paragraphs/${p.id}/revisions`).catch(() => ({ revisions: [] }));
                  setHistory(r.revisions);
                }}><History className="size-3" />Lịch sử</Button>
                <Button size="sm" variant="ghost" onClick={() => onActivate(null)}>Xong</Button>
              </span>
            </div>
            {history && (
              <ul className="mt-2 space-y-1 rounded-md border border-border p-2 text-sm">
                {!history.length && <li className="text-muted-foreground">Chưa có bản cũ.</li>}
                {history.map((h) => (
                  <li key={h.id} className="flex items-start gap-2">
                    <span className="flex-1">{h.text}<span className="block text-xs text-muted-foreground">{h.source === "ai" ? "AI" : "Bạn"} · {timeAgo(h.createdAt)}</span></span>
                    <Button size="sm" variant="outline" onClick={() => { onChange(h.text); setHistory(null); }}>Khôi phục</Button>
                  </li>
                ))}
              </ul>
            )}
          </>
        ) : (
          <p onClick={() => onActivate(p.order)} className={cn("cursor-text", p.edited !== null && "border-l-2 border-primary pl-2", p.streaming && "streaming", !shown && "italic text-muted-foreground")}>
            {shown || "Chưa dịch, chạm để tự dịch đoạn này"}
          </p>
        )}
      </div>
    </div>
  );
}
