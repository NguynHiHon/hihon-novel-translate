# HiHon Novel Translate

Web đọc và dịch truyện chữ bằng AI. Next.js 16 fullstack, chạy trên Vercel (sin1) + MongoDB Atlas.

## Tính năng
- Đăng ký, **admin duyệt** mới dùng được; email trong `ADMIN_EMAIL` tự thành admin.
- JWT 15 phút (cookie httpOnly) + refresh token xoay vòng, phát hiện dùng lại token; **tối đa 3 thiết bị**, thiết bị thứ 4 tự đăng xuất máy cũ nhất và gửi thông báo.
- Mỗi người tự kết nối **tủ sách** = MongoDB Atlas riêng (connection string mã hoá AES-256-GCM).
- **API key** nhiều nhà cung cấp (Gemini, OpenAI, Claude, OpenRouter, DeepSeek): tự nhận diện theo tiền tố, kiểm tra bằng API liệt kê model, chọn model chính/dự phòng, tự đổi key khi 429, đánh dấu key hỏng khi 401/403. Tuỳ chọn chỉ lưu key trên trình duyệt.
- **Dịch streaming ngay trên trình duyệt**, lưu theo đoạn; chế độ *bản dịch*, *song ngữ*, *chỉnh sửa* (tự lưu, lịch sử sửa, khôi phục, chống ghi đè giữa thiết bị).
- Thuật ngữ, hồ sơ nhân vật (giới tính, xưng hô), **tóm tắt chương** do AI tạo (giữ/sửa/xoá) dùng làm ngữ cảnh cho chương sau; AI gợi ý nhân vật/thuật ngữ mới.
- Cào chương từ URL (chống SSRF), tải nhiều chương tiếp, dịch hàng loạt, **dịch trước chương kế tiếp** khi đọc tới 70%.
- Ghi nhớ vị trí đọc theo đoạn, đồng bộ giữa thiết bị. PWA cài lên điện thoại, **đọc offline** chương đã mở (IndexedDB).
- Thông báo: chuông trong app (hỏi lại mỗi 60 giây và khi quay lại tab) + **Web Push**.
- Bảo mật: CSP, HSTS, chặn iframe, kiểm tra Origin, rate limit lưu trong Mongo, argon2id, audit log (TTL 90 ngày).

## Cấu trúc
```
app/            trang + Route Handlers (app/api/...)
server/         chỉ chạy ở server: db/ (admin + tủ sách), services/, lib/ (http, crypto, rateLimit, safeUrl)
lib/            dùng chung: schemas (zod), ai/ (providers, stream, prompt, keyPool, translator), api client, cache
stores/         Zustand (cài đặt đọc, key trên trình duyệt)
hooks/          TanStack Query
components/     ui/, layout/, reader/, novel/
public/sw.js    service worker (offline + push)
proxy.ts        chặn trang khi chưa đăng nhập (Next 16 đổi middleware thành proxy)
```

## Chạy ở máy
Cần **Node.js 22.12 trở lên** (khuyên dùng Node 24 LTS). Node 22.11 trở xuống sẽ lỗi `require() of ES Module` khi build CSS.
```bash
npm install
cp .env.example .env.local      # điền MONGODB_URI
npm run secrets                 # in ra JWT_SECRET, ENCRYPTION_KEY, VAPID... dán vào .env.local
npm run dev
```
Nếu thêm chương bằng link bị báo "địa chỉ nội bộ" (thường do VPN/proxy fake-IP trên máy), thêm `ALLOW_PRIVATE_FETCH="true"` vào `.env.local` rồi chạy lại. Biến này bị bỏ qua khi chạy production.

Mở http://localhost:3000/register, đăng ký bằng email trùng `ADMIN_EMAIL` để có tài khoản admin.

Deploy: xem [DEPLOY.md](DEPLOY.md).
