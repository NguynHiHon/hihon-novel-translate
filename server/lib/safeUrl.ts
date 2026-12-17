import "server-only";
import dns from "dns";
import net from "net";

export const MAX_HTML_BYTES = 5 * 1024 * 1024; // 5 MB

// Private, loopback, link-local and other non-public ranges (SSRF protection).
const blockList = new net.BlockList();
for (const [addr, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8],
  ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.168.0.0", 16],
  ["198.18.0.0", 15], ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) blockList.addSubnet(addr, prefix, "ipv4");
for (const [addr, prefix] of [
  ["::", 128], ["::1", 128], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8],
] as const) blockList.addSubnet(addr, prefix, "ipv6");

/**
 * Local development only: a VPN/proxy in "fake-IP" mode (Clash, v2rayN... answer 198.18.x.x) or an ISP block page
 * makes public sites look private. ALLOW_PRIVATE_FETCH=true skips the check, never in production.
 */
const allowPrivate = () => process.env.ALLOW_PRIVATE_FETCH === "true" && process.env.NODE_ENV !== "production";

export function isPublicIp(ip: string): boolean {
  // IPv4-mapped IPv6 (::ffff:10.0.0.1): check the embedded IPv4 address.
  // (A ::ffff:0:0/96 rule in BlockList would also match every plain IPv4 address.)
  const mapped = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  if (mapped) ip = mapped[1];
  const family = net.isIP(ip);
  if (family === 0) return false;
  return !blockList.check(ip, family === 4 ? "ipv4" : "ipv6");
}

export class UnsafeUrlError extends Error {}

/** Throws unless the URL is http(s) on a default port. Host resolution is checked in `safeLookup`. */
export function assertPublicUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new UnsafeUrlError("URL không hợp lệ.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new UnsafeUrlError("Chỉ hỗ trợ liên kết http/https.");
  }
  if (url.username || url.password) throw new UnsafeUrlError("URL không được chứa thông tin đăng nhập.");
  if (url.port && url.port !== "80" && url.port !== "443") {
    throw new UnsafeUrlError("Chỉ hỗ trợ cổng web tiêu chuẩn (80/443).");
  }
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(host) && !isPublicIp(host)) throw new UnsafeUrlError("Không được truy cập địa chỉ nội bộ.");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".internal")) {
    throw new UnsafeUrlError("Không được truy cập địa chỉ nội bộ.");
  }
  return url;
}

/**
 * DNS lookup used by every outgoing scraper request (including redirects).
 * Rejects hostnames that resolve to private addresses, which also blocks DNS rebinding.
 */
export const safeLookup: net.LookupFunction = (hostname, options, callback) => {
  dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return (callback as any)(err);
    const list = addresses as unknown as dns.LookupAddress[];
    const bad = allowPrivate() ? undefined : list.find((a) => !isPublicIp(a.address));
    if (bad || list.length === 0) {
      const fakeIp = bad && /^198\.1[89]\./.test(bad.address);
      return (callback as any)(new UnsafeUrlError(
        `Tên miền ${hostname} trỏ về địa chỉ nội bộ ${bad?.address ?? "?"} nên bị chặn để bảo mật.` +
        (fakeIp ? " Đây thường là do VPN/proxy (Clash, v2rayN...) chế độ fake-IP trên máy bạn." : " Có thể do DNS của nhà mạng hoặc VPN trên máy bạn.") +
        " Khi chạy ở máy, thêm ALLOW_PRIVATE_FETCH=\"true\" vào .env.local; trên Vercel không bị lỗi này.",
      ));
    }
    if ((options as dns.LookupOptions).all) return (callback as any)(null, list);
    (callback as any)(null, list[0].address, list[0].family);
  });
};
