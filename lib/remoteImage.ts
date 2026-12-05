import "server-only";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

// Downloads an image the owner already has online (a direct link to a JPG,
// PNG or WEBP), safely: https only, public addresses only (never Sevrii's own
// network or private ranges), at most 3 redirects, 4 MB, real image bytes.

export const REMOTE_IMAGE_MAX = 4 * 1024 * 1024;
const TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

function privateV4(ip: string): boolean {
  const p = ip.split(".").map(Number);
  if (p.length !== 4 || p.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = p;
  return (
    a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && (b === 168 || (b === 0 && p[2] === 0) || (b === 0 && p[2] === 2))) ||
    (a === 198 && (b === 18 || b === 19 || (b === 51 && p[2] === 100))) ||
    (a === 203 && b === 0 && p[2] === 113)
  );
}

function privateIp(ip: string): boolean {
  if (isIP(ip) === 4) return privateV4(ip);
  const v6 = ip.toLowerCase();
  if (v6 === "::" || v6 === "::1") return true;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(v6);
  if (mapped) return privateV4(mapped[1]);
  return /^(fc|fd|fe8|fe9|fea|feb|ff)/.test(v6) || v6.startsWith("64:ff9b:") || v6.startsWith("2001:db8");
}

async function publicHost(url: URL): Promise<boolean> {
  if (url.protocol !== "https:" || url.username || url.password) return false;
  if (url.port && url.port !== "443") return false;
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (!host || host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) return false;
  if (isIP(host)) return !privateIp(host);
  try {
    const addrs = await lookup(host, { all: true, verbatim: true });
    return addrs.length > 0 && addrs.every((a) => !privateIp(a.address));
  } catch {
    return false;
  }
}

function sniff(buf: Uint8Array): string | null {
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return "image/png";
  if (buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46 && buf[8] === 0x57 && buf[9] === 0x45 && buf[10] === 0x42 && buf[11] === 0x50) return "image/webp";
  return null;
}

export type RemoteImage = { ok: true; bytes: Uint8Array; type: string; ext: string } | { ok: false; error: "link" | "not_image" | "too_big" | "unreachable" };

export async function fetchRemoteImage(raw: string): Promise<RemoteImage> {
  let url: URL;
  try {
    url = new URL(String(raw || "").trim());
  } catch {
    return { ok: false, error: "link" };
  }
  for (let hop = 0; hop < 4; hop++) {
    if (!(await publicHost(url))) return { ok: false, error: "link" };
    let res: Response;
    try {
      res = await fetch(url, { redirect: "manual", headers: { Accept: "image/jpeg,image/png,image/webp", "User-Agent": "SevriiBot/1.0 (+https://www.sevrii.com)" }, signal: AbortSignal.timeout(10_000), cache: "no-store" });
    } catch {
      return { ok: false, error: "unreachable" };
    }
    if (res.status >= 300 && res.status < 400) {
      const next = res.headers.get("location");
      if (!next) return { ok: false, error: "unreachable" };
      try {
        url = new URL(next, url);
      } catch {
        return { ok: false, error: "link" };
      }
      continue;
    }
    if (!res.ok || !res.body) return { ok: false, error: "unreachable" };
    const declared = Number(res.headers.get("content-length") || 0);
    if (declared > REMOTE_IMAGE_MAX) return { ok: false, error: "too_big" };
    const ctype = (res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    if (ctype && !ctype.startsWith("image/")) return { ok: false, error: "not_image" };
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > REMOTE_IMAGE_MAX) {
        await reader.cancel().catch(() => {});
        return { ok: false, error: "too_big" };
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let off = 0;
    for (const c of chunks) {
      bytes.set(c, off);
      off += c.byteLength;
    }
    const type = sniff(bytes);
    if (!type) return { ok: false, error: "not_image" };
    return { ok: true, bytes, type, ext: TYPES[type] };
  }
  return { ok: false, error: "unreachable" };
}
