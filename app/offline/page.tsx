export const dynamic = "force-static";
export default function Offline() {
  return (
    <div className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center p-6 text-center">
      <h1 className="text-xl font-semibold">Bạn đang offline</h1>
      <p className="mt-2 text-sm text-muted-foreground">Các chương đã mở trước đó vẫn đọc được. Hãy quay lại tủ sách khi có mạng.</p>
    </div>
  );
}
