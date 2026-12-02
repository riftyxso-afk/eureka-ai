import { NextRequest, NextResponse } from "next/server";

import { ensureWelcomeProTrial, getPremiumStatus } from "@/lib/premium";
import { requireAuth } from "@/lib/assistant/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/payments/status?userId=...
 * Mengembalikan status premium user yang terautentikasi:
 *   { isPremium, tier, premiumUntil }
 */
export async function GET(req: NextRequest) {
  try {
    const rawUserId = String(
      req.nextUrl.searchParams.get("userId") ?? ""
    ).trim();
    const auth = await requireAuth(
      req.headers.get("authorization"),
      rawUserId || undefined
    );
    if (!auth.userId) {
      return NextResponse.json(
        { error: auth.error },
        { status: auth.status ?? 401 }
      );
    }

    await ensureWelcomeProTrial(auth.userId, auth.createdAt).catch(() => null);
    const status = await getPremiumStatus(auth.userId);
    return NextResponse.json({ ...status, userId: auth.userId }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    const msg = "Gagal memuat status premium.";
    console.error("[api/payments/status] GET", e);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
