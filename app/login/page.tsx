"use client";
import Link from "next/link";
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { api, ApiClientError } from "@/lib/api";
import { Button, Card, ErrorText, Input, Label } from "@/components/ui";

function LoginForm() {
  const sp = useSearchParams();
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const onSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true); setErr("");
    try {
      await api("/api/auth/login", { body: { email: f.get("email"), password: f.get("password") } });
      const next = sp.get("next");
      location.href = next && next.startsWith("/") && !next.startsWith("//") ? next : "/";
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Không đăng nhập được.");
      setBusy(false);
    }
  };
  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <div><Label htmlFor="email">Email</Label><Input id="email" name="email" type="email" autoComplete="email" required /></div>
      <div><Label htmlFor="password">Mật khẩu</Label><Input id="password" name="password" type="password" autoComplete="current-password" required /></div>
      <ErrorText>{err}</ErrorText>
      <Button type="submit" className="w-full" disabled={busy}>{busy ? "Đang đăng nhập…" : "Đăng nhập"}</Button>
    </form>
  );
}

export default function LoginPage() {
  return (
    <div className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center p-4">
      <div className="mb-6 text-center"><img src="/icons/icon.svg" alt="" className="mx-auto mb-3 size-14" /><h1 className="text-2xl font-semibold">HiHon Novel Translate</h1><p className="text-sm text-muted-foreground">Đọc và dịch truyện chữ bằng AI</p></div>
      <Card><Suspense><LoginForm /></Suspense></Card>
      <p className="mt-4 text-center text-sm">Chưa có tài khoản? <Link className="text-primary underline" href="/register">Đăng ký</Link></p>
    </div>
  );
}
