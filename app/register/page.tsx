"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api, ApiClientError } from "@/lib/api";
import { pushSupported, subscribePush } from "@/lib/push";
import { Button, Card, ErrorText, Input, Label } from "@/components/ui";

export default function RegisterPage() {
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<"pending" | "approved" | null>(null);
  const [wantPush, setWantPush] = useState(true);
  // Only known in the browser: decide after mount so server and client HTML match.
  const [canPush, setCanPush] = useState(false);
  useEffect(() => setCanPush(pushSupported()), []);
  const onSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    if (f.get("password") !== f.get("password2")) return setErr("Hai mật khẩu không khớp.");
    setBusy(true); setErr("");
    try {
      // Subscribe before having an account so we can push "account approved" later.
      const push = wantPush && canPush ? await subscribePush().catch(() => null) : null;
      const r = await api<{ status: "pending" | "approved" }>("/api/auth/register", {
        body: { email: f.get("email"), password: f.get("password"), displayName: f.get("displayName"), ...(push?.endpoint ? { push: { endpoint: push.endpoint, keys: push.keys } } : {}) },
      });
      setDone(r.status);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Không đăng ký được.");
    } finally { setBusy(false); }
  };
  if (done) return (
    <div className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center p-4 text-center">
      <Card className="space-y-3">
        <h1 className="text-xl font-semibold">{done === "approved" ? "Đã tạo tài khoản admin" : "Đăng ký thành công"}</h1>
        <p className="text-sm text-muted-foreground">{done === "approved" ? "Bạn có thể đăng nhập ngay." : "Tài khoản đang chờ admin duyệt. Bạn sẽ nhận thông báo khi được duyệt (nếu đã cho phép thông báo)."}</p>
        <Link href="/login" className="text-primary underline">Về trang đăng nhập</Link>
      </Card>
    </div>
  );
  return (
    <div className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center p-4">
      <h1 className="mb-4 text-center text-2xl font-semibold">Tạo tài khoản</h1>
      <Card>
        <form onSubmit={onSubmit} className="space-y-4">
          <div><Label htmlFor="displayName">Tên hiển thị</Label><Input id="displayName" name="displayName" required maxLength={60} /></div>
          <div><Label htmlFor="email">Email</Label><Input id="email" name="email" type="email" autoComplete="email" required /></div>
          <div><Label htmlFor="password">Mật khẩu (tối thiểu 8 ký tự)</Label><Input id="password" name="password" type="password" minLength={8} autoComplete="new-password" required /></div>
          <div><Label htmlFor="password2">Nhập lại mật khẩu</Label><Input id="password2" name="password2" type="password" minLength={8} autoComplete="new-password" required /></div>
          {canPush && <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" checked={wantPush} onChange={(e) => setWantPush(e.target.checked)} className="size-5 shrink-0" />Báo cho tôi khi tài khoản được duyệt</label>}
          <ErrorText>{err}</ErrorText>
          <Button type="submit" className="w-full" disabled={busy}>{busy ? "Đang gửi…" : "Đăng ký"}</Button>
        </form>
      </Card>
      <p className="mt-4 text-center text-sm">Đã có tài khoản? <Link className="text-primary underline" href="/login">Đăng nhập</Link></p>
    </div>
  );
}
