import { NextRequest, NextResponse } from "next/server";

import { requireAuth } from "@/lib/assistant/auth";
import { TIER_PRICES } from "@/lib/paymentPricing";
import { applyDiscount, normalizeCode } from "@/lib/discount";
import { checkRateLimit, ensureRateLimitPrune } from "@/lib/rateLimit";
import { db } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/payments/validate-code
 * Wajib login + rate limit (mencegah enumerasi kode diskon massal).
 */
export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuth(req.headers.get("authorization"));
    if (!auth.userId) {
      return NextResponse.json(
        { ok: false, error: auth.error ?? "Silakan masuk terlebih dahulu." },
        { status: auth.status ?? 401 }
      );
    }
    ensureRateLimitPrune();
    const limit = checkRateLimit(`validate-code:${auth.userId}`, 10, 60_000);
    if (!limit.ok) {
      return NextResponse.json(
        { ok: false, error: "Terlalu banyak percobaan kode. Tunggu sebentar." },
        { status: 429 }
      );
    }

    const body = (await req.json().catch(() => null)) as {
      code?: unknown;
      tier?: unknown;
    } | null;
    const code = String(body?.code ?? "").trim();
    const tier = String(body?.tier ?? "").trim();
    if (!code) {
      return NextResponse.json({ ok: false, error: "Masukkan kode diskon." }, { status: 400 });
    }
    if (tier !== "promo" && tier !== "normal") {
      return NextResponse.json(
        { ok: false, error: "Pilih tier yang valid." },
        { status: 400 }
      );
    }

    const baseAmount = TIER_PRICES[tier];
    const disc = await applyDiscount(code, baseAmount);
    if (!disc.ok) {
      return NextResponse.json({ ok: false, error: disc.error }, { status: 200 });
    }

    let remainingUses: number | null = null;
    try {
      const { data } = await db()
        .from("discount_codes")
        .select("max_uses, used_count")
        .eq("code", normalizeCode(code))
        .maybeSingle();
      if (data && typeof data.max_uses === "number") {
        remainingUses = Math.max(0, data.max_uses - (data.used_count ?? 0));
      }
    } catch {
      // opsional
    }

    return NextResponse.json({
      ok: true,
      code: disc.code,
      label: disc.label,
      finalAmount: disc.finalAmount,
      free: disc.free === true,
      remainingUses,
    });
  } catch (e) {
    console.error("[api/payments/validate-code] POST", e);
    return NextResponse.json({ ok: false, error: "Gagal memvalidasi kode." }, { status: 500 });
  }
}
