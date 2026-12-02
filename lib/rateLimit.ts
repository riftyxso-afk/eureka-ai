/**
 * Rate limiter sederhana (sliding window, in-memory) untuk melindungi
 * penggunaan AI, auth, dan endpoint publik agar kuota/server tetap aman.
 *
 * Catatan deployment:
 * - In-memory = kuat di backend VPS (satu proses). Di Vercel (serverless)
 *   limit berlaku per instance lambda — tetap menangkap penyalahgunaan cepat
 *   dari satu user/IP; perlindungan lintas instance ditangani oleh kapasitas
 *   global (lihat lib/jobQueue: canStartGeneration) & DB RPC.
 */

export interface RateLimitResult {
  ok: boolean;
  /** Berapa ms lagi boleh mencoba (untuk header Retry-After). */
  retryAfterMs: number;
  /** Berapa permintaan tersisa di jendela berjalan (untuk header). */
  remaining: number;
}

const MAX_BUCKETS = 50_000;
const buckets = new Map<string, number[]>();

/**
 * Ekstrak IP klien yang tahan terhadap spoofing header `X-Forwarded-For: palsu`.
 * Urutan kepercayaan:
 * 1. `x-eureka-real-ip` — disuntikkan langsung oleh Hono server dari socket TCP
 *    (header dengan nama sama dari klien selalu dihapus lebih dulu di server.ts).
 * 2. `cf-connecting-ip` — hanya jika `TRUST_CLOUDFLARE_HEADERS=true` (saat VPS
 *    berada di balik Cloudflare Tunnel / firewall khusus IP Cloudflare).
 * 3. `x-real-ip` (diset Vercel / Nginx lokal).
 * 4. Entri PALING KANAN dari `x-forwarded-for` (hop proxy tepercaya terakhir,
 *    tidak bisa dipalsukan dengan prepend header dari klien).
 */
export function getClientIp(req: {
  headers: { get(name: string): string | null };
}): string {
  const internalIp = req.headers.get("x-eureka-real-ip")?.trim();
  if (internalIp) return internalIp.slice(0, 64);

  if (process.env.TRUST_CLOUDFLARE_HEADERS === "true") {
    const cfIp = req.headers.get("cf-connecting-ip")?.trim();
    if (cfIp) return cfIp.slice(0, 64);
  }

  const realIp = req.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp.slice(0, 64);

  const xff = req.headers.get("x-forwarded-for");
  if (xff) {
    const parts = xff
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const rightmost = parts.at(-1);
    if (rightmost) return rightmost.slice(0, 64);
  }

  return "unknown";
}

/**
 * Cek + catat satu permintaan untuk key di jendela waktu.
 * @param key mis. `note-process:${userId}` atau `otp-ip:${ip}`.
 * @param max jumlah maksimal permintaan dalam windowMs.
 * @param windowMs panjang jendela (ms).
 */
export function checkRateLimit(
  key: string,
  max: number,
  windowMs: number
): RateLimitResult {
  const now = Date.now();
  const existing = buckets.get(key);
  const list = (existing ?? []).filter((t) => now - t < windowMs);

  if (!existing && buckets.size >= MAX_BUCKETS) {
    // Evict oldest inserted bucket to bound memory under distributed bursts.
    const oldestKey = buckets.keys().next().value;
    if (oldestKey !== undefined) buckets.delete(oldestKey);
  }

  if (list.length >= max) {
    buckets.set(key, list);
    const retryAfterMs = Math.max(0, list[0] + windowMs - now);
    return { ok: false, retryAfterMs, remaining: 0 };
  }

  list.push(now);
  buckets.set(key, list);
  return { ok: true, retryAfterMs: 0, remaining: max - list.length };
}

/** Bersihkan bucket yang sudah tidak dipakai (dipanggil berkala / opsional). */
export function pruneRateLimits(olderThanMs = 2 * 60 * 60 * 1000): void {
  const cutoff = Date.now() - olderThanMs;
  for (const [key, list] of buckets) {
    if (list.length === 0 || list[list.length - 1] < cutoff) {
      buckets.delete(key);
    }
  }
}

/** Jalankan pembersihan sekali per proses (aman dipanggil berulang). */
let pruned = false;
export function ensureRateLimitPrune(): void {
  if (pruned) return;
  pruned = true;
  setInterval(() => pruneRateLimits(), 10 * 60 * 1000).unref?.();
}
