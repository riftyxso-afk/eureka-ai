import { NextRequest, NextResponse } from "next/server";
import { verifyTurnstileToken } from "@/lib/captcha";
import { checkRateLimit, ensureRateLimitPrune, getClientIp } from "@/lib/rateLimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/auth/verify-captcha — verifikasi token Cloudflare Turnstile.
 */
export async function POST(req: NextRequest) {
  ensureRateLimitPrune();
  const limit = checkRateLimit(`verify-captcha:${getClientIp(req)}`, 20, 60_000);
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, error: "Terlalu banyak percobaan verifikasi. Coba lagi sebentar." },
      { status: 429, headers: { "Retry-After": String(Math.ceil(limit.retryAfterMs / 1000)) } }
    );
  }

  const body = (await req.json().catch(() => null)) as {
    captchaToken?: unknown;
  } | null;
  const token = String(body?.captchaToken ?? "").trim();

  const result = await verifyTurnstileToken(token);
  if (!result.ok) {
    return NextResponse.json(
      { ok: false, error: result.error ?? "Verifikasi keamanan gagal." },
      { status: 400 }
    );
  }
  return NextResponse.json({ ok: true });
}
