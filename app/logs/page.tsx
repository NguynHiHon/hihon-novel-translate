"use client";
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { AppShell, PageHeader } from "@/components/layout/AppShell";
import { api } from "@/lib/api";
import { useMe } from "@/hooks/queries";
import { Badge, Button, Card, Empty, ErrorText, Spinner } from "@/components/ui";
import { cn } from "@/lib/utils";

interface Row { key: string; calls: number; ok: number; inputTokens: number; outputTokens: number; thoughtTokens: number; paragraphs: number; avgLatencyMs: number }
interface Item {
  id: string; user?: string; createdAt: string; purpose: string; provider: string; model: string; keyLabel?: string; ok: boolean; status?: number;
  errorKind?: string; error?: string; latencyMs: number; inputTokens?: number; outputTokens?: number; thoughtTokens?: number;
  chapterNumber?: number; chapterId?: string; batch?: number; fromOrder?: number; toOrder?: number; paragraphsRequested?: number; paragraphsTranslated?: number;
}
interface Resp { totals: Row; byModel: Row[]; byPurpose: Row[]; byDay: Row[]; byError: { key: string; calls: number }[]; items: Item[]; total: number; pageSize: number }

const PURPOSE: Record<string, string> = { translate: "Dịch", review: "Rà soát", retranslate: "Dịch lại đoạn sót", selected: "Dịch lại đoạn chọn", summary: "Tóm tắt", validate_key: "Kiểm tra key", suggest: "Gợi ý" };
const ERR: Record<string, string> = { rate_limited: "Vượt giới hạn (429)", overloaded: "Quá tải (503)", invalid_key: "Key bị từ chối", model_missing: "Model không có", network: "Mất mạng", blocked: "Bị chặn an toàn", aborted: "Bạn dừng", no_markers: "Sai định dạng", partial: "Thiếu đoạn", other: "Lỗi khác" };
const fmt = (n: number) => n.toLocaleString("vi-VN");
const sel = "min-h-11 flex-1 rounded-lg border border-border bg-background px-2 text-sm md:min-h-9 md:flex-none";

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return <Card className="p-3"><p className="text-xs text-muted-foreground">{label}</p><p className="text-xl font-semibold tabular-nums">{value}</p>{sub && <p className="text-xs text-muted-foreground">{sub}</p>}</Card>;
}

function Table({ title, rows, label }: { title: string; rows: Row[]; label?: (k: string) => string }) {
  if (!rows.length) return null;
  return (
    <Card className="overflow-x-auto p-3">
      <p className="mb-2 text-sm font-medium">{title}</p>
      <table className="w-full text-xs tabular-nums">
        <thead className="text-muted-foreground"><tr className="text-left"><th className="py-1 pr-2 font-normal"></th><th className="pr-2 text-right font-normal">Lượt gọi</th><th className="pr-2 text-right font-normal">Thành công</th><th className="pr-2 text-right font-normal">Đoạn</th><th className="hidden pr-2 text-right font-normal sm:table-cell">Token vào / ra</th><th className="text-right font-normal">TB thời gian</th></tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.key} className="border-t border-border">
            <td className="py-1 pr-2">{label ? label(r.key) : r.key}</td>
            <td className="pr-2 text-right">{fmt(r.calls)}</td>
            <td className={cn("pr-2 text-right", r.calls && r.ok / r.calls < 0.7 && "text-red-600")}>{r.calls ? Math.round((r.ok / r.calls) * 100) : 0}%</td>
            <td className="pr-2 text-right">{fmt(r.paragraphs)}</td>
            <td className="hidden pr-2 text-right sm:table-cell">{fmt(r.inputTokens)} / {fmt(r.outputTokens)}</td>
            <td className="text-right">{(r.avgLatencyMs / 1000).toFixed(1)}s</td>
          </tr>
        ))}</tbody>
      </table>
    </Card>
  );
}

function LogsInner() {
  const sp = useSearchParams();
  const { data: me } = useMe();
  const [days, setDays] = useState(7);
  const [purpose, setPurpose] = useState("");
  const [ok, setOk] = useState("");
  const [model, setModel] = useState("");
  const [user, setUser] = useState("me");
  const [page, setPage] = useState(0);
  const chapter = sp.get("chapter") ?? "";
  const qs = new URLSearchParams({ days: String(days), page: String(page), ...(purpose && { purpose }), ...(ok && { ok }), ...(model && { model }), ...(chapter && { chapter }), ...(user !== "me" && { user }) });
  const q = useQuery({ queryKey: ["ai-logs", qs.toString()], queryFn: () => api<Resp>(`/api/ai-logs?${qs}`), refetchInterval: 15_000 });
  const users = useQuery({ queryKey: ["admin-users", "all"], enabled: me?.role === "admin", queryFn: () => api<{ users: { id: string; email: string }[] }>("/api/admin/users").then((r) => r.users) });
  const d = q.data;
  const t = d?.totals;
  return (
    <AppShell>
      <PageHeader title="Nhật ký AI" className="mb-1" />
      <p className="mb-4 text-sm text-muted-foreground">Mọi lần app gọi AI: dịch, rà soát, tóm tắt, kiểm tra key. Không lưu key hay nội dung truyện. Tự xoá sau 90 ngày.{chapter && <> Đang lọc theo 1 chương. <a href="/logs" className="underline">Bỏ lọc</a></>}</p>
      <div className="mb-4 flex flex-wrap gap-2">
        <select className={sel} value={days} onChange={(e) => { setDays(Number(e.target.value)); setPage(0); }}>
          <option value={1}>24 giờ qua</option><option value={7}>7 ngày</option><option value={30}>30 ngày</option><option value={90}>90 ngày</option>
        </select>
        <select className={sel} value={purpose} onChange={(e) => { setPurpose(e.target.value); setPage(0); }}>
          <option value="">Mọi loại</option>{Object.entries(PURPOSE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <select className={sel} value={ok} onChange={(e) => { setOk(e.target.value); setPage(0); }}>
          <option value="">Thành công và lỗi</option><option value="1">Chỉ thành công</option><option value="0">Chỉ lỗi</option>
        </select>
        <select className={sel} value={model} onChange={(e) => { setModel(e.target.value); setPage(0); }}>
          <option value="">Mọi model</option>{d?.byModel.map((m) => <option key={m.key} value={m.key}>{m.key}</option>)}{model && !d?.byModel.some((m) => m.key === model) && <option value={model}>{model}</option>}
        </select>
        {me?.role === "admin" && (
          <select className={sel} value={user} onChange={(e) => { setUser(e.target.value); setPage(0); }}>
            <option value="me">Của tôi</option><option value="all">Tất cả tài khoản</option>
            {users.data?.map((u) => <option key={u.id} value={u.id}>{u.email}</option>)}
          </select>
        )}
      </div>
      {q.error && <ErrorText>{(q.error as Error).message}</ErrorText>}
      {q.isLoading ? <Spinner /> : !t?.calls ? <Empty title="Chưa có lượt gọi AI nào trong khoảng này" /> : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
            <Stat label="Lượt gọi AI" value={fmt(t.calls)} sub={`${fmt(t.calls - t.ok)} lỗi`} />
            <Stat label="Tỉ lệ thành công" value={`${Math.round((t.ok / t.calls) * 100)}%`} sub={`TB ${(t.avgLatencyMs / 1000).toFixed(1)} giây/lượt`} />
            <Stat label="Đoạn dịch được" value={fmt(t.paragraphs)} sub={t.calls ? `${(t.paragraphs / t.calls).toFixed(1)} đoạn/lượt gọi` : undefined} />
            <Stat label="Token vào / ra" value={`${fmt(t.inputTokens)} / ${fmt(t.outputTokens)}`} sub={t.thoughtTokens ? `+ ${fmt(t.thoughtTokens)} token suy nghĩ` : undefined} />
          </div>
          {d!.byError.length > 0 && (
            <Card className="p-3"><p className="mb-2 text-sm font-medium">Lỗi theo loại</p>
              <div className="flex flex-wrap gap-2">{d!.byError.map((e) => <Badge key={e.key} tone="red">{ERR[e.key] ?? e.key}: {e.calls}</Badge>)}</div>
            </Card>
          )}
          <div className="grid gap-4 lg:grid-cols-2">
            <Table title="Theo model" rows={d!.byModel} />
            <Table title="Theo loại" rows={d!.byPurpose} label={(k) => PURPOSE[k] ?? k} />
          </div>
          <Table title="Theo ngày" rows={d!.byDay} />
          <Card className="overflow-x-auto p-3">
            <p className="mb-2 text-sm font-medium">Chi tiết từng lượt ({fmt(d!.total)})</p>
            {/* Phone: one card per call. */}
            <div className="space-y-2 md:hidden">
              {d!.items.map((i) => (
                <div key={i.id} className="rounded-lg border border-border p-2 text-xs">
                  <div className="flex items-center gap-2">
                    {i.ok && !i.errorKind ? <Badge tone="green">OK</Badge> : <Badge tone={i.ok ? "amber" : "red"}>{ERR[i.errorKind ?? "other"] ?? i.errorKind}{i.status && i.status >= 400 ? ` ${i.status}` : ""}</Badge>}
                    <span className="font-medium">{PURPOSE[i.purpose] ?? i.purpose}</span>
                    <span className="ml-auto tabular-nums text-muted-foreground">{(i.latencyMs / 1000).toFixed(1)}s</span>
                  </div>
                  <p className="mt-1 text-muted-foreground">
                    {new Date(i.createdAt).toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" })}
                    {i.chapterNumber !== undefined ? ` · C${i.chapterNumber}` : ""}{i.fromOrder !== undefined ? ` · đoạn ${i.fromOrder + 1}–${(i.toOrder ?? i.fromOrder) + 1}` : ""}
                    {i.paragraphsRequested !== undefined ? ` · ${i.paragraphsTranslated ?? 0}/${i.paragraphsRequested} đoạn` : ""}
                  </p>
                  <p className="truncate text-muted-foreground">{i.model}{i.keyLabel ? ` · ${i.keyLabel}` : ""}{user !== "me" && i.user ? ` · ${i.user}` : ""}</p>
                  {i.error && <p className="mt-1 text-muted-foreground">{i.error.slice(0, 160)}</p>}
                </div>
              ))}
            </div>
            <table className="hidden w-full text-xs md:table">
              <thead className="text-left text-muted-foreground"><tr>
                <th className="py-1 pr-2 font-normal">Lúc</th>{user !== "me" && <th className="pr-2 font-normal">Tài khoản</th>}<th className="pr-2 font-normal">Loại</th><th className="pr-2 font-normal">Chương / lô</th><th className="pr-2 font-normal">Model · key</th><th className="pr-2 font-normal">Kết quả</th><th className="pr-2 text-right font-normal">Đoạn</th><th className="pr-2 text-right font-normal">Token</th><th className="text-right font-normal">Thời gian</th>
              </tr></thead>
              <tbody>{d!.items.map((i) => (
                <tr key={i.id} className="border-t border-border align-top">
                  <td className="whitespace-nowrap py-1 pr-2">{new Date(i.createdAt).toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", second: "2-digit", day: "2-digit", month: "2-digit" })}</td>
                  {user !== "me" && <td className="pr-2">{i.user ?? "?"}</td>}
                  <td className="pr-2">{PURPOSE[i.purpose] ?? i.purpose}</td>
                  <td className="whitespace-nowrap pr-2">{i.chapterNumber !== undefined ? `C${i.chapterNumber}` : ""}{i.batch !== undefined ? ` · lô ${i.batch + 1}` : ""}{i.fromOrder !== undefined ? ` · ${i.fromOrder + 1}–${(i.toOrder ?? i.fromOrder) + 1}` : ""}</td>
                  <td className="pr-2">{i.model}{i.keyLabel ? <span className="text-muted-foreground"> · {i.keyLabel}</span> : null}</td>
                  <td className="pr-2">{i.ok && !i.errorKind ? <Badge tone="green">OK</Badge> : <span title={i.error}><Badge tone={i.ok ? "amber" : "red"}>{ERR[i.errorKind ?? "other"] ?? i.errorKind}{i.status && i.status >= 400 ? ` ${i.status}` : ""}</Badge>{i.error && <span className="ml-1 text-muted-foreground">{i.error.slice(0, 80)}</span>}</span>}</td>
                  <td className="pr-2 text-right tabular-nums">{i.paragraphsRequested !== undefined ? `${i.paragraphsTranslated ?? 0}/${i.paragraphsRequested}` : ""}</td>
                  <td className="whitespace-nowrap pr-2 text-right tabular-nums">{i.inputTokens !== undefined ? `${fmt(i.inputTokens)}/${fmt(i.outputTokens ?? 0)}` : ""}</td>
                  <td className="text-right tabular-nums">{(i.latencyMs / 1000).toFixed(1)}s</td>
                </tr>
              ))}</tbody>
            </table>
            <div className="mt-2 flex items-center justify-end gap-2">
              <Button size="sm" variant="outline" disabled={page === 0} onClick={() => setPage(page - 1)}>Trước</Button>
              <span className="text-xs text-muted-foreground">Trang {page + 1}/{Math.max(1, Math.ceil(d!.total / d!.pageSize))}</span>
              <Button size="sm" variant="outline" disabled={(page + 1) * d!.pageSize >= d!.total} onClick={() => setPage(page + 1)}>Sau</Button>
            </div>
          </Card>
        </div>
      )}
    </AppShell>
  );
}

export default function LogsPage() {
  return <Suspense fallback={<Spinner />}><LogsInner /></Suspense>;
}
