import dns from "node:dns/promises";
import net from "node:net";

/** Cek apakah IPv4/IPv6 termasuk loopback, private, link-local, metadata, atau reserved. */
export function isBlockedIp(ip: string): boolean {
  const clean = ip.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!clean) return true;

  if (clean.startsWith("::ffff:")) {
    const mapped = clean.slice(7);
    if (net.isIPv4(mapped)) return isBlockedIp(mapped);
    // Hex form ::ffff:7f00:1
    const hexMatch = mapped.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (hexMatch) {
      const hi = parseInt(hexMatch[1], 16);
      const lo = parseInt(hexMatch[2], 16);
      const ipv4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
      return isBlockedIp(ipv4);
    }
    return true;
  }

  if (net.isIPv4(clean)) {
    const parts = clean.split(".").map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return true;
    }
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // link-local & cloud metadata 169.254.169.254
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a === 198 && (b === 18 || b === 19)) return true;
    if (a >= 224) return true; // multicast & reserved
    return false;
  }

  if (net.isIPv6(clean)) {
    if (clean === "::1" || clean === "::" || clean === "0:0:0:0:0:0:0:1" || clean === "0:0:0:0:0:0:0:0") {
      return true;
    }
    if (/^(fc|fd)/i.test(clean)) return true; // unique local fc00::/7
    if (/^fe[89ab]/i.test(clean)) return true; // link-local fe80::/10
    if (/^ff/i.test(clean)) return true; // multicast
    return false;
  }

  return true;
}

export function isBlockedHostname(hostname: string): boolean {
  const h = hostname.trim().toLowerCase().replace(/\.$/, "");
  if (!h) return true;
  if (
    h === "localhost" ||
    h.endsWith(".localhost") ||
    h.endsWith(".local") ||
    h.endsWith(".internal") ||
    h === "metadata.google.internal" ||
    h === "metadata"
  ) {
    return true;
  }
  if (net.isIP(h.replace(/^\[|\]$/g, ""))) {
    return isBlockedIp(h);
  }
  return false;
}

/** Validasi URL HTTPS publik + resolusi DNS anti-SSRF sebelum server melakukan fetch. */
export async function assertSafePublicHttpsUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error("URL tidak valid.");
  }
  if (parsed.protocol !== "https:") {
    throw new Error("Hanya URL HTTPS publik yang diizinkan.");
  }
  if (parsed.username || parsed.password) {
    throw new Error("Kredensial pada URL tidak diizinkan.");
  }
  if (parsed.port && parsed.port !== "443") {
    throw new Error("Port non-standar tidak diizinkan.");
  }
  const host = parsed.hostname.replace(/^\[|\]$/g, "");
  if (isBlockedHostname(host)) {
    throw new Error("Host tujuan tidak diizinkan.");
  }
  if (!net.isIP(host)) {
    const records = await dns.lookup(host, { all: true });
    if (!records.length || records.some((r) => isBlockedIp(r.address))) {
      throw new Error("Alamat IP tujuan tidak diizinkan.");
    }
  }
  return parsed;
}

const PUSH_HOST_SUFFIXES = [
  "fcm.googleapis.com",
  "googleapis.com",
  "updates.push.services.mozilla.com",
  "push.services.mozilla.com",
  "push.apple.com",
  "notify.windows.com",
];

/** Validasi endpoint Web Push agar server tidak mengirim payload ke jaringan internal. */
export function isValidWebPushEndpoint(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return false;
    if (parsed.username || parsed.password) return false;
    if (parsed.port && parsed.port !== "443") return false;
    const host = parsed.hostname.toLowerCase();
    if (isBlockedHostname(host)) return false;
    return PUSH_HOST_SUFFIXES.some(
      (allowed) => host === allowed || host.endsWith(`.${allowed}`)
    );
  } catch {
    return false;
  }
}
