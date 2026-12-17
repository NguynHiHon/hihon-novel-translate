"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useShelves } from "@/hooks/queries";
import { useApp } from "@/stores/app";
import { AppShell } from "@/components/layout/AppShell";
import { Card, Spinner, buttonVariants } from "@/components/ui";

/** Sends the user to their active bookshelf, or to settings to connect the first one. */
export default function Home() {
  const { data: shelves, isLoading } = useShelves();
  const { activeShelfId, setActiveShelf } = useApp();
  const router = useRouter();
  useEffect(() => {
    if (!shelves?.length) return;
    const id = shelves.find((s) => s.id === activeShelfId)?.id ?? shelves[0].id;
    setActiveShelf(id);
    router.replace(`/shelf/${id}`);
  }, [shelves, activeShelfId, setActiveShelf, router]);
  return (
    <AppShell>
      {isLoading || shelves?.length ? <div className="flex justify-center py-20"><Spinner /></div> : (
        <Card className="mx-auto mt-10 max-w-md space-y-3 text-center">
          <h1 className="text-xl font-semibold">Chào mừng!</h1>
          <p className="text-sm text-muted-foreground">Bước đầu tiên: kết nối một tủ sách (MongoDB Atlas miễn phí của bạn) và thêm API key Gemini.</p>
          <Link href="/settings?tab=shelves" className={buttonVariants()}>Kết nối tủ sách</Link>
        </Card>
      )}
    </AppShell>
  );
}
