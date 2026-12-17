"use client";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AppShell, PageHeader } from "@/components/layout/AppShell";
import { api } from "@/lib/api";
import { Badge, Button, Card, Empty, ErrorText, Spinner, Tabs } from "@/components/ui";
import { timeAgo } from "@/lib/utils";

interface U { id: string; email: string; displayName: string; role: string; status: string; createdAt: string; lastLoginAt?: string }
const TONE: Record<string, "amber" | "green" | "red" | "default"> = { pending: "amber", approved: "green", rejected: "red", locked: "red" };
const LABEL: Record<string, string> = { pending: "Chờ duyệt", approved: "Đã duyệt", rejected: "Từ chối", locked: "Đã khoá" };

export default function AdminPage() {
  const [tab, setTab] = useState<"pending" | "all" | "audit">("pending");
  const [err, setErr] = useState("");
  const qc = useQueryClient();
  const users = useQuery({ queryKey: ["admin-users", tab], enabled: tab !== "audit", queryFn: () => api<{ users: U[] }>(`/api/admin/users${tab === "pending" ? "?status=pending" : ""}`).then((r) => r.users) });
  const audit = useQuery({ queryKey: ["admin-audit"], enabled: tab === "audit", queryFn: () => api<{ logs: { id: string; action: string; user: string | null; ip?: string; meta?: object; createdAt: string }[] }>("/api/admin/audit").then((r) => r.logs) });
  const setStatus = async (id: string, status: string) => {
    setErr("");
    try { await api(`/api/admin/users/${id}`, { method: "PATCH", body: { status } }); qc.invalidateQueries({ queryKey: ["admin-users"] }); } catch (e: any) { setErr(e.message); }
  };
  return (
    <AppShell>
      <PageHeader title="Quản trị" />
      <Tabs value={tab} onChange={setTab} className="mb-4" items={[{ value: "pending", label: "Chờ duyệt" }, { value: "all", label: "Tất cả tài khoản" }, { value: "audit", label: "Nhật ký" }]} />
      <ErrorText>{err}</ErrorText>
      {tab !== "audit" && (users.isLoading ? <Spinner /> : !users.data?.length ? <Empty title="Không có tài khoản" /> : (
        <div className="space-y-2">
          {users.data.map((u) => (
            <Card key={u.id} className="flex flex-wrap items-center gap-2">
              <div className="flex-1">
                <p className="font-medium">{u.displayName} {u.role === "admin" && <Badge tone="blue">admin</Badge>}</p>
                <p className="text-xs text-muted-foreground">{u.email} · đăng ký {timeAgo(u.createdAt)}{u.lastLoginAt ? ` · đăng nhập ${timeAgo(u.lastLoginAt)}` : ""}</p>
              </div>
              <Badge tone={TONE[u.status]}>{LABEL[u.status]}</Badge>
              {u.role !== "admin" && <div className="flex gap-1">
                {u.status !== "approved" && <Button size="sm" onClick={() => setStatus(u.id, "approved")}>Duyệt</Button>}
                {u.status === "pending" && <Button size="sm" variant="outline" onClick={() => setStatus(u.id, "rejected")}>Từ chối</Button>}
                {u.status === "approved" && <Button size="sm" variant="outline" onClick={() => setStatus(u.id, "locked")}>Khoá</Button>}
              </div>}
            </Card>
          ))}
        </div>
      ))}
      {tab === "audit" && (audit.isLoading ? <Spinner /> : (
        <Card className="divide-y divide-border p-0 text-sm">
          {audit.data?.map((l) => (
            <div key={l.id} className="flex flex-wrap gap-x-3 px-3 py-2">
              <span className="font-mono text-xs">{l.action}</span><span className="text-muted-foreground">{l.user ?? "khách"}</span>
              <span className="text-muted-foreground">{l.ip}</span><span className="ml-auto text-xs text-muted-foreground">{new Date(l.createdAt).toLocaleString("vi-VN")}</span>
            </div>
          ))}
        </Card>
      ))}
    </AppShell>
  );
}
