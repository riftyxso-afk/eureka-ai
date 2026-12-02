import { NextRequest, NextResponse } from "next/server";

import { requireAuth } from "@/lib/assistant/auth";
import { isSafetyAdmin } from "@/lib/safety/safety-config";
import { getSafetyEvents, getSafetyMetrics } from "@/lib/safety/safety-log";

/**
 * GET /api/safety/metrics — metrik + event keamanan.
 * Wajib terautentikasi JWT Supabase DAN terdaftar di SAFETY_ADMIN_USER_IDS.
 */
export async function GET(req: NextRequest) {
  const requestedUserId = req.nextUrl.searchParams.get("userId")?.trim() || undefined;
  const auth = await requireAuth(req.headers.get("authorization"), requestedUserId);
  if (!auth.userId) {
    return NextResponse.json(
      { ok: false, error: auth.error ?? "Autentikasi diperlukan." },
      { status: auth.status ?? 401 }
    );
  }
  if (!isSafetyAdmin(auth.userId)) {
    return NextResponse.json({ ok: false, error: "Akses ditolak." }, { status: 403 });
  }
  return NextResponse.json({
    ok: true,
    metrics: getSafetyMetrics(),
    events: getSafetyEvents(50),
  });
}
