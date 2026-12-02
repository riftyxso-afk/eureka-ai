import { NextRequest, NextResponse } from "next/server";

import { listFriends, ensureUser } from "@/lib/friends-store";
import { levelInfoForXp } from "@/lib/progress-store";
import { requireAuth } from "@/lib/assistant/auth";
import { db } from "@/lib/supabase/admin";

export const runtime = "nodejs";

interface LeaderboardEntry {
  id: string;
  name: string;
  xp: number;
  level: number;
  avatar: string;
  rank: number;
}

export async function GET(req: NextRequest) {
  try {
    const userId = String(req.nextUrl.searchParams.get("userId") ?? "");
    const name = String(req.nextUrl.searchParams.get("name") ?? "").slice(0, 60);
    if (!userId) {
      return NextResponse.json(
        { error: "userId diperlukan." },
        { status: 400 }
      );
    }
    const auth = await requireAuth(req.headers.get("authorization"), userId);
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }
    const selfUser = await ensureUser(userId, name);

    const friends = await listFriends(userId);
    const candidates = [
      { id: userId, name: name.trim() || selfUser.name || "Kamu" },
      ...friends.map((f) => ({ id: f.id, name: f.name })),
    ];

    const candidateIds = candidates.map((c) => c.id);
    const xpByUser = new Map<string, number>();
    if (candidateIds.length > 0) {
      const { data: rows } = await db()
        .from("progress")
        .select("user_id, xp")
        .in("user_id", candidateIds);
      for (const row of rows ?? []) {
        xpByUser.set(String(row.user_id), Number(row.xp ?? 0) || 0);
      }
    }

    const withXp: LeaderboardEntry[] = candidates.map((c) => {
      const xp = xpByUser.get(c.id) ?? 0;
      return {
        id: c.id,
        name: c.name,
        xp,
        level: levelInfoForXp(xp).level,
        avatar: "",
        rank: 0,
      };
    });

    withXp.sort((a, b) => b.xp - a.xp || a.name.localeCompare(b.name));
    withXp.forEach((entry, i) => {
      entry.rank = i + 1;
    });

    const currentUser = withXp.find((e) => e.id === userId) ?? withXp[0];

    return NextResponse.json({
      entries: withXp,
      currentUser,
    });
  } catch (e) {
    console.error("[api/leaderboard] GET", e);
    return NextResponse.json(
      { error: "Gagal memuat papan peringkat." },
      { status: 500 }
    );
  }
}
