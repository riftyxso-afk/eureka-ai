/**
 * Eureka.AI — Backend API (Hono + @hono/node-server).
 *
 * Server ini me-mount semua route dari app/api (logika tetap satu sumber
 * di repo root) via adapter, tanpa menulis ulang handler.
 *
 * Infrastruktur produksi saat ini (JKT-CYBER · Ubuntu 24.04 LTS · IPv4 NAT Bersama):
 * - Private IP server : 10.20.12.10
 * - Public NAT Gateway: 31.58.103.5
 * - SSH               : ssh -p 21171 root@31.58.103.5 (menuju port 22 internal)
 * - Port layanan NAT  : 21172-21180 (default produksi PORT=21172, lokal dev PORT=3001)
 */
import { existsSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";

import { config as loadEnv } from "dotenv";
import { serve } from "@hono/node-server";
import { getConnInfo } from "@hono/node-server/conninfo";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { Hono } from "hono";

import { mountAllRoutes } from "./routes";

// ---- env: baca .env.local di repo root (tetap bisa di-override env asli) ----
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "../..");
for (const envPath of [
  path.join(rootDir, ".env.local"),
  path.join(rootDir, ".env"),
]) {
  if (existsSync(envPath)) loadEnv({ path: envPath, override: false });
}

const app = new Hono();
const isProd = process.env.NODE_ENV === "production";

const LARGE_UPLOAD_RE = /^\/api\/(notes\/process|courses(?:\/|$)|notes\/[^/]+\/comprehension\/upload)/;

// ─── Verified Socket IP & Security Headers ─────────────────
app.use("/api/*", async (c, next) => {
  // Cegah klien memalsukan header IP internal; isi dari socket TCP asli
  // (atau dari Cloudflare/loopback reverse proxy lokal bila via 127.0.0.1/::1).
  let remoteAddr = "";
  try {
    remoteAddr = getConnInfo(c).remote.address ?? "";
  } catch {
    remoteAddr = "";
  }
  const isLoopback =
    remoteAddr === "127.0.0.1" ||
    remoteAddr === "::1" ||
    remoteAddr === "::ffff:127.0.0.1";
  const cfIp = c.req.header("cf-connecting-ip")?.trim();
  const localProxyIp = c.req.header("x-real-ip")?.trim();
  const trustedIp =
    isLoopback && (cfIp || localProxyIp)
      ? (cfIp || localProxyIp || remoteAddr)
      : remoteAddr;

  // Salin request dengan header x-eureka-real-ip yang sudah disterilkan.
  const cleanHeaders = new Headers(c.req.raw.headers);
  if (trustedIp) {
    cleanHeaders.set("x-eureka-real-ip", trustedIp);
  } else {
    cleanHeaders.delete("x-eureka-real-ip");
  }
  c.req.raw = new Request(c.req.raw, { headers: cleanHeaders });

  await next();

  c.header("Cache-Control", "private, no-store, no-transform");
  c.header("X-Content-Type-Options", "nosniff");
  c.header("X-Frame-Options", "DENY");
  c.header("Referrer-Policy", "no-referrer");
  c.header("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
  c.header("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  if (isProd) {
    c.header(
      "Strict-Transport-Security",
      "max-age=31536000; includeSubDomains; preload"
    );
  }
});

// ─── Request Body Size Guard (Anti-OOM DoS) ───────────────
app.use("/api/*", async (c, next) => {
  const maxBytes = LARGE_UPLOAD_RE.test(c.req.path)
    ? 25 * 1024 * 1024
    : 8 * 1024 * 1024;
  return bodyLimit({
    maxSize: maxBytes,
    onError: (ctx) =>
      ctx.json(
        { error: "Ukuran permintaan melebihi batas maksimum server." },
        413
      ),
  })(c, next);
});

// ─── CORS ──────────────────────────────────────────────────
const rawCors = process.env.CORS_ORIGIN ?? "";
const corsOrigins = rawCors
  .split(",")
  .map((s) => s.trim().replace(/\/+$/, ""))
  .filter(Boolean);
const explicitlyAllowAll = corsOrigins.includes("*");

const allowedExtensionIds = new Set(
  (process.env.EUREKA_EXTENSION_IDS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
);

if (isProd && (explicitlyAllowAll || corsOrigins.length === 0)) {
  console.warn(
    "[backend] PERINGATAN KEAMANAN: CORS_ORIGIN harus berisi daftar origin di produksi. " +
      (explicitlyAllowAll
        ? "'*' ditolak — origin lintas domain diblokir."
        : "kosong — origin lintas domain diblokir.")
  );
}
const corsAllowAll = !isProd && explicitlyAllowAll;

const resolveCorsOrigin: (origin: string) => string | null = (origin) => {
  if (!origin) return null;
  if (corsAllowAll) return origin;
  if (!isProd && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
    return origin;
  }
  const extMatch = origin.match(/^chrome-extension:\/\/([a-p]{32})$/);
  if (extMatch) {
    if (!isProd || allowedExtensionIds.has(extMatch[1])) return origin;
    return null;
  }
  return corsOrigins.includes(origin.replace(/\/+$/, "")) ? origin : null;
};

app.use(
  "*",
  cors({
    origin: resolveCorsOrigin,
    allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"],
    allowHeaders: [
      "Content-Type",
      "Authorization",
      "x-session-id",
      "x-requested-with",
      "x-locale",
    ],
    exposeHeaders: ["content-type", "retry-after"],
  })
);
console.log(
  `[backend] CORS: ${
    corsAllowAll
      ? "semua origin diizinkan (dev)"
      : `whitelist: ${corsOrigins.join(", ") || "(kosong)"}${!isProd ? " (+localhost dev)" : ""}`
  }`
);

// ─── Health check ──────────────────────────────────────────
app.get("/api/health", (c) =>
  c.json({
    ok: true,
    service: "eureka-ai-backend",
    time: new Date().toISOString(),
    version: "2.1.0",
  })
);

// ─── Mount all API routes ─────────────────────────────────
const port = Number(process.env.PORT ?? (isProd ? 21172 : 3001));
const hostname = process.env.EUREKA_BIND_HOST || (isProd ? "0.0.0.0" : undefined);

mountAllRoutes(app)
  .then((n) => {
    console.log(`[backend] ${n} route API dimount (selain /api/health).`);
    serve({ fetch: app.fetch, port, hostname }, (info) => {
      console.log(
        `[backend] Eureka.AI API berjalan di http://${hostname ?? "localhost"}:${info.port}`
      );
      if (isProd) {
        console.log(
          `[backend] NAT JKT-CYBER aktif — Private 10.20.12.10:${info.port} | Public NAT 31.58.103.5:${info.port}`
        );
      }
    });
  })
  .catch((e) => {
    console.error("[backend] Gagal memulai server:", e);
    process.exit(1);
  });
