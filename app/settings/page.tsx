"use client";
import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, RefreshCw, Trash2, BellRing } from "lucide-react";
import { AppShell, PageHeader } from "@/components/layout/AppShell";
import { api } from "@/lib/api";
import { qk, useMe, useShelves } from "@/hooks/queries";
import { useLocalKeys } from "@/stores/keys";
import { identifyKey, suggestModels, PROVIDER_LABELS, type Provider } from "@/lib/ai/providers";
import { currentPushEndpoint, pushSupported, subscribePush } from "@/lib/push";
import { Badge, Button, Card, Empty, ErrorText, Input, Label, Select, Spinner, Tabs } from "@/components/ui";
import { timeAgo } from "@/lib/utils";
import { BookmarkletTab } from "@/components/settings/BookmarkletTab";

interface Key {
  id: string; provider: Provider; label: string; keyLast4: string; status: string; priority: number; cooldownUntil: string | null;
  lastError?: string; lastUsedAt?: string; usageCount: number; primaryModel?: string; fallbackModel?: string; models: string[];
}
const KEY_STATUS: Record<string, { label: string; tone: "green" | "amber" | "red" | "default" }> = {
  active: { label: "Hoạt động", tone: "green" }, rate_limited: { label: "Tạm giới hạn", tone: "amber" }, invalid: { label: "Không hợp lệ", tone: "red" }, disabled: { label: "Tắt", tone: "default" },
};

function ModelPicker({ k, onSave }: { k: { models: string[]; primaryModel?: string; fallbackModel?: string }; onSave: (p: string, f: string) => void }) {
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      <div><Label className="text-xs">Model chính</Label>
        <Select value={k.primaryModel ?? ""} onChange={(e) => onSave(e.target.value, k.fallbackModel ?? "")}>{k.models.map((m) => <option key={m}>{m}</option>)}</Select></div>
      <div><Label className="text-xs">Model dự phòng</Label>
        <Select value={k.fallbackModel ?? ""} onChange={(e) => onSave(k.primaryModel ?? "", e.target.value)}><option value="">(không)</option>{k.models.map((m) => <option key={m}>{m}</option>)}</Select></div>
      <p className="text-xs text-muted-foreground sm:col-span-2">Chế độ Chất lượng thử lần lượt: model chính → model dự phòng → một bản Flash khác → Flash-Lite. Đoạn dịch bằng Flash-Lite được đánh dấu "bản nháp" để dịch lại sau.</p>
    </div>
  );
}

function KeysTab() {
  const qc = useQueryClient();
  const { data: me } = useMe();
  const { data: keys, isLoading } = useQuery({ queryKey: qk.keys, queryFn: () => api<{ keys: Key[] }>("/api/keys").then((r) => r.keys) });
  const local = useLocalKeys();
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const [browserOnly, setBrowserOnly] = useState(false);
  useEffect(() => { if (me) setBrowserOnly(me.settings.keyStorage === "browser"); }, [me]);
  const refresh = () => qc.invalidateQueries({ queryKey: qk.keys });
  const patch = async (id: string, body: object) => { await api(`/api/keys/${id}`, { method: "PATCH", body }); refresh(); };

  const add = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault(); const form = e.currentTarget; const f = new FormData(form);
    const key = String(f.get("key")).trim(); const provider = (f.get("provider") || undefined) as Provider | undefined;
    setBusy(true); setErr("");
    try {
      if (browserOnly) {
        // Validated from the browser; the key never reaches our server.
        const found = await identifyKey(key, provider);
        const s = suggestModels(found.provider, found.models);
        local.add({ id: crypto.randomUUID(), provider: found.provider, key, label: String(f.get("label") || `Key ${found.provider} …${key.slice(-4)}`), models: found.models, primaryModel: s.primary, fallbackModel: s.fallback, status: "active" });
      } else {
        await api("/api/keys", { body: { key, label: f.get("label") || undefined, provider } });
        refresh();
      }
      form.reset();
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };

  const sorted = [...(keys ?? [])].sort((a, b) => a.priority - b.priority);
  const move = async (i: number, dir: -1 | 1) => {
    const a = sorted[i], b = sorted[i + dir]; if (!a || !b) return;
    await Promise.all([api(`/api/keys/${a.id}`, { method: "PATCH", body: { priority: b.priority } }), api(`/api/keys/${b.id}`, { method: "PATCH", body: { priority: a.priority } })]);
    refresh();
  };

  return (
    <div className="space-y-4">
      <Card className="space-y-3">
        <h2 className="font-semibold">Thêm API key</h2>
        <p className="text-sm text-muted-foreground">Dán key, app tự nhận ra nhà cung cấp (Gemini: AIza…, Claude: sk-ant-…, OpenRouter: sk-or-…, OpenAI: sk-…) và kiểm tra bằng cách lấy danh sách model. Gemini miễn phí tại aistudio.google.com/apikey.</p>
        <form onSubmit={add} className="space-y-2">
          <Input name="key" type="password" autoComplete="off" placeholder="Dán API key…" required />
          <div className="grid grid-cols-2 gap-2">
            <Input name="label" placeholder="Tên gợi nhớ (tuỳ chọn)" />
            <Select name="provider" defaultValue=""><option value="">Tự nhận diện</option>{Object.entries(PROVIDER_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>
          </div>
          <label className="flex min-h-11 items-start gap-3 py-2 text-sm">
            <input type="checkbox" checked={browserOnly} className="mt-0.5 size-5 shrink-0" onChange={async (e) => {
              setBrowserOnly(e.target.checked);
              await api("/api/auth/me", { method: "PATCH", body: { settings: { keyStorage: e.target.checked ? "browser" : "server" } } }).catch(() => {});
              qc.invalidateQueries({ queryKey: qk.me });
            }} />
            <span>Chỉ lưu key trên trình duyệt này (riêng tư hơn, nhưng không đồng bộ giữa các thiết bị)</span>
          </label>
          <ErrorText>{err}</ErrorText>
          <Button type="submit" disabled={busy}>{busy ? <><Spinner />Đang kiểm tra…</> : "Kiểm tra và lưu"}</Button>
        </form>
      </Card>

      <h2 className="font-semibold">Key lưu trên máy chủ (mã hoá, xoay vòng theo thứ tự)</h2>
      {isLoading ? <Spinner /> : !sorted.length ? <Empty title="Chưa có key nào trên máy chủ" /> : sorted.map((k, i) => (
        <Card key={k.id} className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{k.label}</span><Badge>{PROVIDER_LABELS[k.provider] ?? k.provider}</Badge>
            <Badge tone={KEY_STATUS[k.status]?.tone}>{KEY_STATUS[k.status]?.label ?? k.status}</Badge>
            <span className="text-xs text-muted-foreground">…{k.keyLast4}</span>
            <span className="ml-auto flex">
              <Button size="icon" variant="ghost" aria-label="Lên" disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp className="size-4" /></Button>
              <Button size="icon" variant="ghost" aria-label="Xuống" disabled={i === sorted.length - 1} onClick={() => move(i, 1)}><ArrowDown className="size-4" /></Button>
              <Button size="icon" variant="ghost" aria-label="Kiểm tra lại" onClick={async () => { await api(`/api/keys/${k.id}/refresh`, { body: {} }).catch((e) => setErr(e.message)); refresh(); }}><RefreshCw className="size-4" /></Button>
              <Button size="icon" variant="ghost" aria-label="Xoá" onClick={async () => { if (confirm("Xoá key này?")) { await api(`/api/keys/${k.id}`, { method: "DELETE" }); refresh(); } }}><Trash2 className="size-4" /></Button>
            </span>
          </div>
          {k.status === "rate_limited" && k.cooldownUntil && <p className="text-xs text-amber-700">Dùng lại lúc {new Date(k.cooldownUntil).toLocaleString("vi-VN")}</p>}
          {k.lastError && <p className="text-xs text-muted-foreground">Lỗi gần nhất: {k.lastError}</p>}
          <ModelPicker k={k} onSave={(p, f) => patch(k.id, { primaryModel: p, fallbackModel: f })} />
          <div className="flex items-center gap-3 text-xs text-muted-foreground">
            <span>Đã dùng {k.usageCount} lần{k.lastUsedAt ? `, lần cuối ${timeAgo(k.lastUsedAt)}` : ""}</span>
            <label className="ml-auto flex min-h-11 items-center gap-2"><input type="checkbox" className="size-5" checked={k.status !== "disabled"} onChange={(e) => patch(k.id, { status: e.target.checked ? "active" : "disabled" })} />Bật</label>
          </div>
        </Card>
      ))}

      {!!local.keys.length && <>
        <h2 className="font-semibold">Key chỉ trên trình duyệt này</h2>
        {local.keys.map((k) => (
          <Card key={k.id} className="space-y-3">
            <div className="flex items-center gap-2">
              <span className="font-medium">{k.label}</span><Badge>{PROVIDER_LABELS[k.provider]}</Badge>
              <Badge tone={KEY_STATUS[k.status]?.tone}>{KEY_STATUS[k.status]?.label}</Badge>
              <Button size="icon" variant="ghost" className="ml-auto" aria-label="Xoá" onClick={() => local.remove(k.id)}><Trash2 className="size-4" /></Button>
            </div>
            <ModelPicker k={k} onSave={(p, f) => local.update(k.id, { primaryModel: p, fallbackModel: f })} />
            {k.status !== "active" && <Button size="sm" variant="outline" onClick={() => local.update(k.id, { status: "active", cooldownUntil: undefined })}>Kích hoạt lại</Button>}
          </Card>
        ))}
      </>}
    </div>
  );
}

function ShelvesTab() {
  const qc = useQueryClient(); const router = useRouter();
  const { data: shelves, isLoading } = useShelves();
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false); const [check, setCheck] = useState<Record<string, string>>({});
  const add = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault(); const form = e.currentTarget; const f = new FormData(form); setBusy(true); setErr("");
    try {
      const r = await api<{ shelf: { id: string } }>("/api/shelves", { body: { name: f.get("name"), mongoUri: f.get("mongoUri"), dbName: f.get("dbName") || "" } });
      form.reset(); qc.invalidateQueries({ queryKey: qk.shelves }); router.push(`/shelf/${r.shelf.id}`);
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-4">
      <Card className="space-y-3">
        <h2 className="font-semibold">Kết nối tủ sách mới</h2>
        <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
          <li>Tạo cluster miễn phí (M0) tại cloud.mongodb.com.</li>
          <li>Database Access: tạo user + mật khẩu. Network Access: thêm <code>0.0.0.0/0</code> (Vercel không có IP cố định).</li>
          <li>Bấm Connect, chọn Drivers, copy connection string và thay &lt;password&gt;.</li>
        </ol>
        <form onSubmit={add} className="space-y-2">
          <Input name="name" placeholder="Tên tủ sách, VD: Tủ chính" required maxLength={60} />
          <Input name="mongoUri" type="password" autoComplete="off" placeholder="mongodb+srv://user:pass@cluster0.xxxx.mongodb.net/" required />
          <Input name="dbName" placeholder="Tên database (để trống: HiHonNovel_Data_<TênTủSách>)" pattern="[A-Za-z0-9_-]{1,38}" />
          <p className="text-xs text-muted-foreground">Connection string được mã hoá AES-256 trước khi lưu, chỉ máy chủ giải mã được. Admin không đọc dữ liệu tủ sách của bạn.</p>
          <ErrorText>{err}</ErrorText>
          <Button type="submit" disabled={busy}>{busy ? <><Spinner />Đang kiểm tra kết nối…</> : "Kiểm tra và kết nối"}</Button>
        </form>
      </Card>
      {isLoading ? <Spinner /> : shelves?.map((s) => (
        <Card key={s.id} className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{s.name}</span><span className="text-xs text-muted-foreground">db: {s.dbName}</span>
          <Badge tone={s.status === "ok" ? "green" : "red"}>{s.status === "ok" ? "Kết nối tốt" : "Lỗi kết nối"}</Badge>
          {check[s.id] && <span className="text-xs text-muted-foreground">{check[s.id]}</span>}
          <span className="ml-auto flex gap-1">
            <Button size="sm" variant="outline" onClick={async () => {
              setCheck((c) => ({ ...c, [s.id]: "Đang kiểm tra…" }));
              try { const r = await api<{ sizeMb: number | null }>(`/api/shelves/${s.id}`); setCheck((c) => ({ ...c, [s.id]: `OK${r.sizeMb !== null ? `, đang dùng ${r.sizeMb} MB / 512 MB` : ""}` })); }
              catch (e: any) { setCheck((c) => ({ ...c, [s.id]: e.message })); }
              qc.invalidateQueries({ queryKey: qk.shelves });
            }}>Kiểm tra</Button>
            <Button size="sm" variant="ghost" onClick={async () => { if (confirm("Ngắt kết nối tủ sách này? Dữ liệu trong MongoDB của bạn KHÔNG bị xoá.")) { await api(`/api/shelves/${s.id}`, { method: "DELETE" }); qc.invalidateQueries({ queryKey: qk.shelves }); } }}><Trash2 className="size-4" /></Button>
          </span>
        </Card>
      ))}
    </div>
  );
}

function DevicesTab() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: qk.sessions, queryFn: () => api<{ sessions: { id: string; deviceName: string; ip: string; createdAt: string; lastUsedAt: string; current: boolean }[] }>("/api/sessions").then((r) => r.sessions) });
  const [push, setPush] = useState<"on" | "off" | "unsupported" | "loading">("loading");
  useEffect(() => { if (!pushSupported()) setPush("unsupported"); else currentPushEndpoint().then((e) => setPush(e ? "on" : "off")); }, []);
  return (
    <div className="space-y-4">
      <Card className="flex flex-wrap items-center gap-3">
        <BellRing className="size-5" />
        <div className="flex-1"><p className="font-medium">Thông báo đẩy trên thiết bị này</p><p className="text-xs text-muted-foreground">Báo khi dịch xong chương, có đăng nhập lạ, key hết hạn. Trên iPhone cần “Thêm vào MH chính” trước.</p></div>
        {push === "unsupported" ? <Badge>Không hỗ trợ</Badge> : push === "on" ? <Badge tone="green">Đang bật</Badge> : (
          <Button size="sm" disabled={push === "loading"} onClick={async () => {
            const sub = await subscribePush().catch(() => null);
            if (sub?.endpoint) { await api("/api/notifications/push", { body: { endpoint: sub.endpoint, keys: sub.keys } }); setPush("on"); }
          }}>Bật thông báo</Button>
        )}
      </Card>
      <h2 className="font-semibold">Thiết bị đang đăng nhập (tối đa 3)</h2>
      {isLoading ? <Spinner /> : data?.map((s) => (
        <Card key={s.id} className="flex items-center gap-3">
          <div className="flex-1">
            <p className="font-medium">{s.deviceName} {s.current && <Badge tone="green">Thiết bị này</Badge>}</p>
            <p className="text-xs text-muted-foreground">IP {s.ip} · hoạt động {timeAgo(s.lastUsedAt)} · đăng nhập {new Date(s.createdAt).toLocaleDateString("vi-VN")}</p>
          </div>
          {!s.current && <Button size="sm" variant="outline" onClick={async () => { await api(`/api/sessions/${s.id}`, { method: "DELETE" }); qc.invalidateQueries({ queryKey: qk.sessions }); }}>Đăng xuất</Button>}
        </Card>
      ))}
    </div>
  );
}

function SettingsInner() {
  const sp = useSearchParams(); const router = useRouter();
  const tab = (sp.get("tab") as "keys" | "shelves" | "devices" | "bookmarklet") || "keys";
  return (
    <AppShell>
      <PageHeader title="Cài đặt" />
      <Tabs value={tab} onChange={(t) => router.replace(`/settings?tab=${t}`)} className="mb-4" items={[{ value: "keys", label: "API key" }, { value: "shelves", label: "Tủ sách" }, { value: "bookmarklet", label: "Bookmarklet" }, { value: "devices", label: "Thiết bị & thông báo" }]} />
      {tab === "keys" && <KeysTab />}
      {tab === "shelves" && <ShelvesTab />}
      {tab === "bookmarklet" && <BookmarkletTab />}
      {tab === "devices" && <DevicesTab />}
    </AppShell>
  );
}

export default function SettingsPage() {
  return <Suspense><SettingsInner /></Suspense>;
}
