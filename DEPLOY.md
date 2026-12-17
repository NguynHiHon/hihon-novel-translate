# Hướng dẫn deploy (miễn phí)

Tổng thời gian khoảng 15 phút. Bạn cần 3 tài khoản miễn phí: **GitHub**, **MongoDB Atlas**, **Vercel**.

## 1. MongoDB Atlas cho admin (lưu tài khoản, phiên, key)
1. Vào https://cloud.mongodb.com, đăng ký, tạo cluster **M0 Free**, vùng **Singapore (ap-southeast-1)** cho nhanh.
2. **Database Access** > Add user: đặt tên và mật khẩu (chỉ chữ và số cho dễ), quyền *Read and write to any database*.
3. **Network Access** > Add IP Address > **Allow access from anywhere** (`0.0.0.0/0`). Vercel không có IP cố định nên bắt buộc.
4. **Connect** > Drivers > copy chuỗi dạng `mongodb+srv://USER:<db_password>@cluster0.xxxx.mongodb.net/...`, thay `<db_password>` bằng mật khẩu ở bước 2.

> Tên trong Atlas sẽ rõ ràng: `HiHonNovel_Admin` (tài khoản, phiên, key) và `HiHonNovel_Data_...` (mỗi tủ sách). Collection bên trong: users, sessions, novels, chapters, paragraphs...

> Cluster này có thể dùng luôn làm tủ sách đầu tiên của bạn (tên database khác nhau là đủ), nhưng người dùng khác nên tự tạo cluster riêng.

## 2. Tạo các khoá bí mật
Cần Node.js **22.12 trở lên** (khuyên Node 24 LTS tại https://nodejs.org). Kiểm tra bằng `node -v`.

Trên máy có Node.js: `npm install && npm run secrets`. Lệnh in ra 4 dòng `JWT_SECRET`, `ENCRYPTION_KEY`, `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`. **Giữ kín, không gửi qua chat, không commit.**

> Cảnh báo: mất hoặc đổi `ENCRYPTION_KEY` thì mọi API key và connection string tủ sách đã lưu sẽ không giải mã được.

## 3. Vercel
1. Đăng nhập https://vercel.com bằng GitHub. **Add New > Project**, chọn repo của app.
2. Framework tự nhận là Next.js. Mở **Environment Variables**, thêm:

| Tên | Giá trị |
|---|---|
| `MONGODB_URI` | chuỗi ở bước 1.4 |
| `APP_DB_PREFIX` | `HiHonNovel` (tiền tố tên database) |
| `MONGODB_DB` | `HiHonNovel_Admin` (có thể bỏ trống, tự lấy giá trị này) |
| `JWT_SECRET` | từ bước 2 |
| `ENCRYPTION_KEY` | từ bước 2 |
| `ADMIN_EMAIL` | email bạn sẽ dùng đăng ký admin |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | từ bước 2 |
| `VAPID_PRIVATE_KEY` | từ bước 2 |
| `VAPID_SUBJECT` | `mailto:email-cua-ban` |

3. Settings > General > Node.js Version: chọn **24.x** (hoặc 22.x).
4. Bấm **Deploy**. Region đã đặt sẵn `sin1` (Singapore) trong `vercel.json`.
5. Mở `https://<tên-project>.vercel.app/register`, đăng ký bằng đúng `ADMIN_EMAIL` → tài khoản admin được duyệt ngay.

## 4. Sau khi vào app
1. **Cài đặt > Tủ sách**: dán connection string Atlas (có thể là cluster ở bước 1). Để trống ô tên database thì app tự đặt `HiHonNovel_Data_<TênTủSách>`, ví dụ `HiHonNovel_Data_TuChinh`.
2. **Cài đặt > API key**: dán key Gemini (miễn phí tại https://aistudio.google.com/apikey). Thêm 2-3 key để app tự đổi khi hết hạn mức.
3. **Cài đặt > Thiết bị & thông báo**: bấm *Bật thông báo*. Trên iPhone phải *Chia sẻ > Thêm vào MH chính* rồi mở app từ màn hình chính trước.

## Lưu ý gói miễn phí
- Vercel Hobby chỉ cho mục đích phi thương mại. Thu phí/quảng cáo thì cần gói Pro hoặc đổi hosting.
- Atlas M0: 512 MB. Một chương ~ 20-60 KB (gốc + dịch + lịch sử). Lịch sử sửa giữ tối đa 20 bản mỗi đoạn.
- Một số trang truyện chặn IP máy chủ (Cloudflare): dùng *Dán nội dung* thay cho link.
- Tên miền: dùng miễn phí `*.vercel.app`, hoặc gắn tên miền riêng trong Vercel > Settings > Domains.
