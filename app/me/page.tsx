"use client";
import Link from "next/link";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Activity, Bookmark, ChevronRight, KeyRound, Library, LogOut, MonitorSmartphone, Shield, Type } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { api } from "@/lib/api";
import { useMe } from "@/hooks/queries";
import { Badge, Button, Card, Sheet, Spinner } from "@/components/ui";
import { ReaderSettings } from "@/components/reader/ReaderSettings";

/** "Tôi": profile + every account-level page, like the "Me" tab of reading apps. Log out sits at the very bottom. */
export default function MePage() {
  const { data: me, isLoading } = useMe();
  const qc = useQueryClient();
  const [confirmOut, setConfirmOut] = useState(false);
  const [reader, setReader] = useState(false);
  const [busy, setBusy] = useState(false);
  const logout = async () => { setBusy(true); await api("/api/auth/logout", { body: {} }).catch(() => {}); qc.clear(); location.href = "/login"; };
  const items = [
    { href: "/settings?tab=keys", icon: KeyRound, label: "API key AI", sub: "Thêm key, chọn model chính và dự phòng" },
    { href: "/settings?tab=shelves", icon: Library, label: "Tủ sách", sub: "Kết nối MongoDB của từng tủ sách" },
    { href: "/settings?tab=bookmarklet", icon: Bookmark, label: "Lấy truyện 1 chạm (Bookmarklet)", sub: "Hướng dẫn PC & điện thoại cho trang bật Cloudflare" },
    { href: "/logs", icon: Activity, label: "Nhật ký AI", sub: "Lượt gọi, lỗi, token, tốc độ từng model" },
    { href: "/settings?tab=devices", icon: MonitorSmartphone, label: "Thiết bị & thông báo", sub: "Các máy đang đăng nhập (tối đa 3), bật thông báo" },
    ...(me?.role === "admin" ? [{ href: "/admin", icon: Shield, label: "Quản trị", sub: "Duyệt tài khoản, nhật ký hệ thống" }] : []),
  ];
  return (
    <AppShell>
      {isLoading || !me ? <Spinner /> : (
        <div className="mx-auto max-w-xl space-y-4">
          <Card className="flex items-center gap-4">
            <span className="flex size-16 shrink-0 items-center justify-center rounded-full bg-primary/15 text-2xl font-semibold text-primary">{(me.displayName || me.email).trim().charAt(0).toUpperCase()}</span>
            <div className="min-w-0">
              <p className="truncate text-lg font-semibold">{me.displayName}</p>
              <p className="truncate text-sm text-muted-foreground">{me.email}</p>
              <div className="mt-1 flex gap-1">{me.role === "admin" && <Badge tone="blue">Admin</Badge>}<Badge tone="green">Đã duyệt</Badge></div>
            </div>
          </Card>
          <Card className="divide-y divide-border p-0">
            {items.map((it) => (
              <Link key={it.href} href={it.href} className="flex min-h-16 items-center gap-3 px-4 py-3 active:bg-muted md:hover:bg-muted">
                <it.icon className="size-5 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1"><span className="block font-medium">{it.label}</span><span className="block truncate text-xs text-muted-foreground">{it.sub}</span></span>
                <ChevronRight className="size-4 text-muted-foreground" />
              </Link>
            ))}
            <button type="button" onClick={() => setReader(true)} className="flex min-h-16 w-full items-center gap-3 px-4 py-3 text-left active:bg-muted md:hover:bg-muted">
              <Type className="size-5 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1"><span className="block font-medium">Hiển thị & cách dịch</span><span className="block truncate text-xs text-muted-foreground">Cỡ chữ, nền, chất lượng/tốc độ, số đoạn mỗi lô</span></span>
              <ChevronRight className="size-4 text-muted-foreground" />
            </button>
          </Card>
          {/* Kept apart and low on the page so it is not tapped by accident. */}
          <div className="pt-6">
            <Button variant="outline" className="w-full text-red-600" onClick={() => setConfirmOut(true)}><LogOut className="size-4" />Đăng xuất</Button>
            <p className="mt-2 text-center text-xs text-muted-foreground">HiHon Novel Translate · tạo bởi nguynhihon</p>
          </div>
        </div>
      )}
      <ReaderSettings open={reader} onClose={() => setReader(false)} />
      <Sheet open={confirmOut} onClose={() => setConfirmOut(false)} title="Đăng xuất?" side="bottom">
        <p className="mb-4 text-sm text-muted-foreground">Bạn sẽ phải đăng nhập lại trên thiết bị này. Chương đã lưu offline vẫn còn trên máy.</p>
        <div className="grid grid-cols-2 gap-2">
          <Button variant="outline" onClick={() => setConfirmOut(false)}>Huỷ</Button>
          <Button variant="danger" disabled={busy} onClick={logout}>{busy ? <Spinner /> : <LogOut className="size-4" />}Đăng xuất</Button>
        </div>
      </Sheet>
    </AppShell>
  );
}
