// Tạo các giá trị bí mật cho .env / Vercel. Chạy: npm run secrets
import crypto from "node:crypto";
import * as webpushNs from "web-push";

// web-push 4 có thể không có default export (tuỳ phiên bản Node), nên lấy cả hai kiểu.
const webpush = webpushNs.default ?? webpushNs;
const vapid = webpush.generateVAPIDKeys();
console.log(`JWT_SECRET="${crypto.randomBytes(48).toString("base64url")}"`);
console.log(`ENCRYPTION_KEY="${crypto.randomBytes(32).toString("base64")}"`);
console.log(`NEXT_PUBLIC_VAPID_PUBLIC_KEY="${vapid.publicKey}"`);
console.log(`VAPID_PRIVATE_KEY="${vapid.privateKey}"`);
