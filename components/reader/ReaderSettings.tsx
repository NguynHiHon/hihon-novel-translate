"use client";
import { useApp, type Theme } from "@/stores/app";
import { Label, Sheet, Tabs } from "@/components/ui";

export function ReaderSettings({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { reader: r, setReader } = useApp();
  return (
    <Sheet open={open} onClose={onClose} title="Hiển thị">
      <div className="space-y-5">
        <div><Label>Chế độ đọc</Label>
          <Tabs value={r.mode} onChange={(mode) => setReader({ mode })} items={[{ value: "translated", label: "Bản dịch" }, { value: "bilingual", label: "Song ngữ" }, { value: "edit", label: "Chỉnh sửa" }]} /></div>
        <div><Label>Nền</Label>
          <Tabs value={r.theme} onChange={(theme: Theme) => setReader({ theme })} items={[{ value: "light", label: "Sáng" }, { value: "sepia", label: "Sepia" }, { value: "dark", label: "Tối" }]} /></div>
        <div><Label>Phông chữ</Label>
          <Tabs value={r.font} onChange={(font) => setReader({ font })} items={[{ value: "serif", label: "Có chân" }, { value: "sans", label: "Không chân" }]} /></div>
        <div><Label>Cỡ chữ: {r.fontSize}px</Label><input type="range" min={14} max={30} value={r.fontSize} onChange={(e) => setReader({ fontSize: Number(e.target.value) })} className="h-11 w-full accent-[var(--primary)]" /></div>
        <div><Label>Giãn dòng: {r.lineHeight}</Label><input type="range" min={1.3} max={2.4} step={0.1} value={r.lineHeight} onChange={(e) => setReader({ lineHeight: Number(e.target.value) })} className="h-11 w-full accent-[var(--primary)]" /></div>
        <div><Label>Độ rộng</Label>
          <Tabs value={r.width} onChange={(width) => setReader({ width })} items={[{ value: "narrow", label: "Hẹp" }, { value: "normal", label: "Vừa" }, { value: "wide", label: "Rộng" }]} /></div>
        <div><Label>Cách dịch</Label>
          <Tabs value={r.translateMode} onChange={(translateMode) => setReader({ translateMode })} items={[{ value: "auto", label: "Dịch liên tục đến hết" }, { value: "manual", label: "Mỗi lần bấm 1 lô" }]} /></div>
        <div><Label>Số đoạn mỗi lô: {r.batchSize}</Label>
          <input type="range" min={3} max={40} value={r.batchSize} onChange={(e) => setReader({ batchSize: Number(e.target.value) })} className="h-11 w-full accent-[var(--primary)]" />
          <p className="mt-1 text-xs text-muted-foreground">Mỗi lô tối đa khoảng 3000 ký tự. Lô nhỏ thì dễ kiểm tra nhưng tốn nhiều lượt gọi AI hơn (key miễn phí bị giới hạn số lượt mỗi phút/ngày).</p></div>
        <div><Label>Ưu tiên khi dịch (Gemini)</Label>
          <Tabs value={r.speedFirst ? "speed" : "quality"} onChange={(v) => setReader({ speedFirst: v === "speed" })} items={[{ value: "quality", label: "Chất lượng" }, { value: "speed", label: "Tốc độ" }]} />
          <p className="mt-1 text-xs text-muted-foreground">{r.speedFirst
            ? "Flash-Lite: mỗi lô 10 đoạn khoảng 3 đến 8 giây, văn có thể cứng hơn."
            : "Flash (suy nghĩ ít): mỗi lô 10 đoạn khoảng 10 đến 30 giây, văn tự nhiên và sát nghĩa hơn. Model nào quá 25 giây chưa trả lời (Google đang quá tải) thì app bỏ qua nó 15 phút và chuyển sang model khác."}</p></div>
        <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" checked={r.autoTranslate} onChange={(e) => setReader({ autoTranslate: e.target.checked })} className="size-5 shrink-0" />Tự dịch khi mở chương chưa dịch (mặc định tắt: vào lại chương sẽ chờ bạn bấm “Dịch tiếp”)</label>
        <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" checked={r.prefetchNext} onChange={(e) => setReader({ prefetchNext: e.target.checked })} className="size-5 shrink-0" />Dịch trước chương kế tiếp (đã có trong danh sách) khi đọc đến 70%</label>
        <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" checked={r.autoSummary} onChange={(e) => setReader({ autoSummary: e.target.checked })} className="size-5 shrink-0" />Tạo tóm tắt và gợi ý nhân vật sau khi dịch</label>
      </div>
    </Sheet>
  );
}
