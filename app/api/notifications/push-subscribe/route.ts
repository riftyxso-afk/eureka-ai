/**
 * POST /api/notifications/push-subscribe
 * Simpan push subscription browser user (dikirim dari lib/push.ts) agar
 * backend bisa mengirim Web Push saat job background selesai.
 */
import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/assistant/auth";
import { checkRateLimit, ensureRateLimitPrune } from "@/lib/rateLimit";
import { isValidWebPushEndpoint } from "@/lib/security/publicUrl";
import {
  savePushSubscription,
  type PushSubscriptionRecord,
} from "@/lib/push-store";

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuth(req.headers.get("authorization"));
    if ("error" in auth) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }
    ensureRateLimitPrune();
    const limit = checkRateLimit(`push-sub:${auth.userId}`, 15, 60_000);
    if (!limit.ok) {
      return NextResponse.json(
        { error: "Terlalu banyak permintaan langganan notifikasi." },
        { status: 429 }
      );
    }

    const body = (await req.json().catch(() => null)) as {
      userId?: string;
      subscription?: PushSubscriptionRecord;
    } | null;

    const userId = auth.userId;
    const sub = body?.subscription;
    if (
      !userId ||
      !sub?.endpoint ||
      sub.endpoint.length > 2048 ||
      !isValidWebPushEndpoint(sub.endpoint) ||
      !sub?.keys?.p256dh ||
      !sub?.keys?.auth
    ) {
      return NextResponse.json(
        { error: "Data subscription tidak valid atau layanan push tidak didukung." },
        { status: 400 }
      );
    }

    savePushSubscription(userId, {
      endpoint: sub.endpoint,
      expirationTime: sub.expirationTime ?? null,
      keys: { p256dh: String(sub.keys.p256dh).slice(0, 256), auth: String(sub.keys.auth).slice(0, 128) },
    });
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("[api/notifications/push-subscribe] Gagal:", e);
    return NextResponse.json(
      { error: "Gagal menyimpan subscription." },
      { status: 500 }
    );
  }
}
