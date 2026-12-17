"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Activity, Bell, BookOpen, ChevronLeft, UserRound } from "lucide-react";
import { useMe, useNotifications, qk } from "@/hooks/queries";
import { api } from "@/lib/api";
import { useQueryClient } from "@tanstack/react-query";
import { useApp } from "@/stores/app";
import { Sheet, Button, Empty } from "@/components/ui";
import { cn, timeAgo } from "@/lib/utils";

function NotificationBell() {
  const { data } = useNotifications();
  const [open, setOpen] = useState(false);
  const qc = useQueryClient();
  const router = useRouter();
  const markAll = async () => { await api("/api/notifications/read", { body: {} }); qc.invalidateQueries({ queryKey: qk.notifications }); };
  return (
    <>
      <Button variant="ghost" size="icon" aria-label="Thông báo" onClick={() => setOpen(true)} className="relative">
        <Bell className="size-5" />
        {!!data?.unread && <span className="absolute right-1.5 top-1.5 min-w-4 rounded-full bg-red-600 px-1 text-center text-[10px] leading-4 text-white">{data.unread > 9 ? "9+" : data.unread}</span>}
      </Button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Thông báo">
        {data?.unread ? <Button variant="link" className="mb-3" onClick={markAll}>Đánh dấu đã đọc tất cả</Button> : null}
        {!data?.notifications.length ? <Empty title="Chưa có thông báo" /> : (
          <ul className="space-y-2">
            {data.notifications.map((n) => (
              <li key={n.id}>
                <button className={cn("w-full rounded-lg border border-border p-3 text-left", !n.readAt && "bg-muted")} onClick={async () => {
                  await api("/api/notifications/read", { body: { ids: [n.id] } }).catch(() => {});
                  qc.invalidateQueries({ queryKey: qk.notifications });
                  setOpen(false);
                  if (n.url) router.push(n.url);
                }}>
                  <p className="break-words font-medium">{n.title}</p>
                  <p className="whitespace-pre-line break-words text-sm text-muted-foreground">{n.body}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{timeAgo(n.createdAt)}</p>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Sheet>
    </>
  );
}

export function AppShell({ children, wide }: { children: React.ReactNode; wide?: boolean }) {
  const { data: me } = useMe();
  const path = usePathname();
  const shelfId = useApp((s) => s.activeShelfId);
  const qc = useQueryClient();
  const [online, setOnline] = useState(true);
  useEffect(() => {
    const up = () => setOnline(navigator.onLine);
    up(); window.addEventListener("online", up); window.addEventListener("offline", up);
    return () => { window.removeEventListener("online", up); window.removeEventListener("offline", up); };
  }, []);
  const nav = [
    { href: shelfId ? `/shelf/${shelfId}` : "/", label: "Tủ sách", icon: BookOpen, active: path === "/" || path.startsWith("/shelf") },
    { href: "/logs", label: "Nhật ký AI", icon: Activity, active: path.startsWith("/logs") },
    { href: "/me", label: "Tôi", icon: UserRound, active: path.startsWith("/me") || path.startsWith("/settings") || path.startsWith("/admin") },
  ];
  void qc;
  return (
    <div className="min-h-dvh pb-16 md:pb-0">
      <header className="sticky top-0 z-30 border-b border-border bg-background/90 backdrop-blur safe-top">
        <div className={cn("mx-auto flex h-14 items-center gap-2 px-3", wide ? "max-w-6xl" : "max-w-4xl")}>
          <Link href={nav[0].href} className="mr-auto flex items-center gap-2 font-semibold"><img src="/icons/icon.svg" alt="" className="size-7" />HiHon Novel</Link>
          <nav className="hidden gap-1 md:flex">
            {nav.slice(0, 2).map((n) => <Link key={n.href} href={n.href} className={cn("rounded-lg px-3 py-2 text-sm", n.active ? "bg-muted font-medium" : "text-muted-foreground hover:bg-muted")}>{n.label}</Link>)}
          </nav>
          <NotificationBell />
          <Link href="/me" aria-label="Trang cá nhân" className="inline-flex min-h-11 min-w-11 items-center justify-center">
            <span className={cn("flex size-9 items-center justify-center rounded-full bg-primary/15 text-sm font-semibold text-primary", path.startsWith("/me") && "ring-2 ring-primary")}>{(me?.displayName || me?.email || "?").trim().charAt(0).toUpperCase()}</span>
          </Link>
        </div>
        {!online && <div className="bg-amber-500/20 px-3 py-1 text-center text-xs">Đang offline, chỉ đọc được các chương đã lưu trên máy.</div>}
      </header>
      <main className={cn("mx-auto px-3 py-4", wide ? "max-w-6xl" : "max-w-4xl")}>{children}</main>
      <nav className="fixed inset-x-0 bottom-0 z-30 flex border-t border-border bg-background/95 backdrop-blur md:hidden safe-bottom">
        {nav.map((n) => (
          <Link key={n.href} href={n.href} className={cn("flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-xs", n.active ? "text-primary" : "text-muted-foreground")}>
            <n.icon className="size-5" />{n.label}
          </Link>
        ))}
      </nav>
    </div>
  );
}

/** Title row of a sub page with a clear way back (to "Tôi" by default). */
export function PageHeader({ title, back = "/me", backLabel = "Tôi", className }: { title: string; back?: string; backLabel?: string; className?: string }) {
  return (
    <div className={cn("mb-4", className)}>
      <Link href={back} className="-ml-2 inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-sm text-muted-foreground hover:bg-muted">
        <ChevronLeft className="size-5" />{backLabel}
      </Link>
      <h1 className="text-xl font-semibold">{title}</h1>
    </div>
  );
}
