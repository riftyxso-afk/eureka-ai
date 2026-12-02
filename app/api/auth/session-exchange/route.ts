import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/supabase/admin";
import { checkRateLimit, ensureRateLimitPrune, getClientIp } from "@/lib/rateLimit";

function isValidChromeExtensionOrigin(origin: string | null): boolean {
  if (!origin) return false;
  const match = origin.match(/^chrome-extension:\/\/([a-p]{32})$/);
  if (!match) return false;
  if (process.env.NODE_ENV !== "production") return true;
  const allowed = (process.env.EUREKA_EXTENSION_IDS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return allowed.includes(match[1]);
}

function readJwtExpiryIso(token: string): string {
  try {
    const payloadPart = token.split(".")[1];
    if (!payloadPart) return new Date(Date.now() + 60 * 60 * 1000).toISOString();
    const decoded = JSON.parse(Buffer.from(payloadPart, "base64url").toString("utf8")) as {
      exp?: unknown;
    };
    if (typeof decoded.exp === "number" && Number.isFinite(decoded.exp) && decoded.exp > 0) {
      return new Date(decoded.exp * 1000).toISOString();
    }
  } catch {
    // fallback default
  }
  return new Date(Date.now() + 60 * 60 * 1000).toISOString();
}

export async function POST(req: NextRequest) {
  const origin = req.headers.get("origin");
  if (!isValidChromeExtensionOrigin(origin)) {
    return NextResponse.json({ ok: false, error: "Origin tidak diizinkan." }, { status: 403 });
  }

  ensureRateLimitPrune();
  const limit = checkRateLimit(`session-exchange:${getClientIp(req)}`, 10, 60_000);
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, error: "Terlalu banyak request. Coba lagi nanti." },
      { status: 429, headers: { "Retry-After": String(Math.ceil(limit.retryAfterMs / 1000)) } }
    );
  }

  let body: { sessionToken?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Body tidak valid." }, { status: 400 });
  }

  const sessionToken = body.sessionToken?.trim();
  if (!sessionToken || sessionToken.length > 8192) {
    return NextResponse.json({ ok: false, error: "sessionToken wajib diisi." }, { status: 400 });
  }

  try {
    const supabase = db();
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser(sessionToken);

    if (error || !user) {
      return NextResponse.json({ ok: false, error: "Session tidak valid atau expired." }, { status: 401 });
    }

    return NextResponse.json({
      ok: true,
      userId: user.id,
      email: user.email,
      token: sessionToken,
      expiresAt: readJwtExpiryIso(sessionToken),
    });
  } catch (e) {
    console.error("[session-exchange] Error:", e);
    return NextResponse.json({ ok: false, error: "Terjadi kesalahan server." }, { status: 500 });
  }
}
