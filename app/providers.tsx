"use client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useApp } from "@/stores/app";

function ThemeSync() {
  const theme = useApp((s) => s.reader.theme);
  useEffect(() => {
    const el = document.documentElement;
    el.classList.remove("dark", "sepia");
    if (theme !== "light") el.classList.add(theme);
  }, [theme]);
  return null;
}

function ServiceWorker() {
  useEffect(() => {
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
      navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {});
    }
  }, []);
  return null;
}

export function Providers({ children }: { children: React.ReactNode }) {
  const [qc] = useState(() => new QueryClient({
    defaultOptions: {
      queries: { staleTime: 30_000, gcTime: 10 * 60_000, retry: (n, e: any) => n < 2 && !(e?.status >= 400 && e?.status < 500), refetchOnWindowFocus: true },
    },
  }));
  return (
    <QueryClientProvider client={qc}>
      <ThemeSync />
      <ServiceWorker />
      {children}
    </QueryClientProvider>
  );
}
