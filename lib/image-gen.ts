/**
 * Generate gambar via OpenAgentic (model image, default ali-qwen-image-2.0-pro)
 * dan fallback CIORA.
 *
 * Bentuk API:
 *   POST {base}/images/generations
 *   { model, prompt, size, n } → { data: [{ url | b64_json }] }
 *
 * URL hasil bersifat sementara — gambar diunduh server-side dengan batas ukuran
 * ketat dan validasi MIME raster (anti-SSRF & anti-XSS SVG/HTML) lalu dikembalikan
 * sebagai data URL.
 */
import { OPENAGENTIC_API_KEY, OPENAGENTIC_BASE_URL } from "./ai";

/** Model image bisa di-override via env tanpa deploy kode. */
export const OPENAGENTIC_IMAGE_MODEL =
  process.env.OPENAGENTIC_IMAGE_MODEL ?? "ali-qwen-image-2.0-pro";

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const GENERATE_TIMEOUT_MS = 60_000;
const DOWNLOAD_TIMEOUT_MS = 30_000;
const ALLOWED_RASTER_MIMES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
]);

function mimeFromUrl(url: string): string {
  const ext = url.split("?")[0].split(".").pop()?.toLowerCase() ?? "";
  if (ext === "jpg" || ext === "jpeg") return "image/jpeg";
  if (ext === "webp") return "image/webp";
  if (ext === "gif") return "image/gif";
  return "image/png";
}

function isSafeHttpsImageUrl(rawUrl: string): boolean {
  let host = "";
  let port = "";
  if (typeof URL === "function") {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== "https:") return false;
      if (parsed.username || parsed.password) return false;
      host = parsed.hostname;
      port = parsed.port;
    } catch {
      return false;
    }
  } else {
    const m = /^https:\/\/([^/?#@:]+|\[[0-9a-fA-F:]+\])(?::(\d+))?(?:[/?#]|$)/.exec(rawUrl);
    if (!m) return false;
    host = m[1];
    port = m[2] ?? "";
  }
  if (port && port !== "443") return false;
  const h = host.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    !h ||
    h === "localhost" ||
    h.endsWith(".localhost") ||
    h.endsWith(".local") ||
    h.endsWith(".internal") ||
    h === "metadata.google.internal" ||
    h === "::1" ||
    h === "0.0.0.0" ||
    /^127\./.test(h) ||
    /^10\./.test(h) ||
    /^192\.168\./.test(h) ||
    /^169\.254\./.test(h) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(h) ||
    /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(h) ||
    /^(fc|fd|fe80)/i.test(h)
  ) {
    return false;
  }
  return true;
}

function resolveSafeRasterMime(rawContentType: string, url: string): string | null {
  const normalized = rawContentType.split(";")[0]?.trim().toLowerCase() ?? "";
  if (normalized === "image/jpg") return "image/jpeg";
  if (ALLOWED_RASTER_MIMES.has(normalized)) return normalized;
  if (!normalized || normalized === "application/octet-stream" || normalized === "binary/octet-stream") {
    if (/\.(png|jpe?g|webp|gif)(?:\?|$)/i.test(url)) return mimeFromUrl(url);
  }
  return null;
}

/** Unduh URL gambar HTTPS publik → data URL base64. null bila gagal/terlalu besar/bukan raster. */
async function downloadToDataUrl(url: string): Promise<string | null> {
  if (!isSafeHttpsImageUrl(url)) return null;
  try {
    const res = await fetch(url, {
      redirect: "error",
      signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    const safeMime = resolveSafeRasterMime(res.headers.get("content-type") ?? "", url);
    if (!safeMime) {
      await res.body?.cancel().catch(() => {});
      return null;
    }
    if (Number(res.headers.get("content-length")) > MAX_IMAGE_BYTES) {
      await res.body?.cancel().catch(() => {});
      return null;
    }
    if (!res.body) return null;
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let length = 0;
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        length += value.byteLength;
        if (length > MAX_IMAGE_BYTES) return null;
        chunks.push(value);
      }
    } finally {
      await reader.cancel().catch(() => {});
      reader.releaseLock();
    }
    if (!length) return null;
    const buf = Buffer.concat(chunks);
    return `data:${safeMime};base64,${Buffer.from(buf).toString("base64")}`;
  } catch {
    return null;
  }
}

/**
 * Generate gambar via OpenAgentic.
 * @returns data URL gambar, atau null bila tidak tersedia/gagal.
 */
export async function generateImageViaOpenAgentic(
  prompt: string
): Promise<string | null> {
  if (!OPENAGENTIC_API_KEY || !prompt.trim()) return null;
  try {
    const res = await fetch(`${OPENAGENTIC_BASE_URL}/images/generations`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${OPENAGENTIC_API_KEY}`,
      },
      body: JSON.stringify({
        model: OPENAGENTIC_IMAGE_MODEL,
        prompt: prompt.slice(0, 2000),
        size: "1024x1024",
        n: 1,
      }),
      signal: AbortSignal.timeout(GENERATE_TIMEOUT_MS),
    });
    if (!res.ok) {
      console.warn(`[image-gen] OpenAgentic HTTP ${res.status}`);
      return null;
    }
    const json = (await res.json().catch(() => null)) as {
      data?: { url?: string; b64_json?: string }[];
    } | null;
    const item = json?.data?.[0];
    if (typeof item?.b64_json === "string" && item.b64_json.length <= MAX_IMAGE_BYTES * 1.4) {
      return `data:image/png;base64,${item.b64_json}`;
    }
    const url = item?.url ?? "";
    if (!url.startsWith("https://")) return null;
    const dataUrl = await downloadToDataUrl(url);
    if (!dataUrl) console.warn("[image-gen] unduhan hasil gagal di-materialisasi");
    return dataUrl;
  } catch (e) {
    console.warn("[image-gen] OpenAgentic gagal:", e instanceof Error ? e.message : e);
    return null;
  }
}

/** CIORA image generation stays server-side. */
export async function generateImageViaCiora(prompt: string, signal?: AbortSignal): Promise<string | null> {
  const key = process.env.CIORA_API_KEY?.trim();
  if (!key) return null;
  try {
    const response = await fetch("https://ciora.id/v1/images/generations", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: "flux-2-dev", prompt: prompt.slice(0, 2000), size: "1024x1024", n: 1 }),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(90000)]) : AbortSignal.timeout(90000),
    });
    if (!response.ok) throw new Error(`Image gateway HTTP ${response.status}`);
    const data = await response.json();
    const item = data.data?.[0];
    if (typeof item?.b64_json === "string" && item.b64_json.length <= MAX_IMAGE_BYTES * 1.4) {
      return `data:image/png;base64,${item.b64_json}`;
    }
    if (typeof item?.url === "string" && item.url.startsWith("https://")) {
      return downloadToDataUrl(item.url);
    }
    return null;
  } catch {
    signal?.throwIfAborted();
    console.warn("[image-gen] CIORA unavailable; trying the next image provider.");
    return null;
  }
}
