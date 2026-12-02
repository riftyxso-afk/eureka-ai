import { NextRequest, NextResponse } from "next/server";

import { requireAuth } from "@/lib/assistant/auth";
import { authorizeNoteAccess, listPresence, setPresence, type CollabRole } from "@/lib/collab";

export const runtime = "nodejs";

const MAX_POLL_SECONDS = 60;

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAuth(req.headers.get("authorization"));
    if ("error" in auth) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }
    const { id } = await params;
    const access = await authorizeNoteAccess(id, auth.userId, "viewer");
    if (!access.ok) {
      return NextResponse.json({ error: access.error }, { status: access.status });
    }
    const presence = await listPresence(id);
    return NextResponse.json({ presence });
  } catch (e) {
    console.error("[api/notes/[id]/presence] GET", e);
    return NextResponse.json({ error: "Gagal memuat kehadiran." }, { status: 500 });
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAuth(req.headers.get("authorization"));
    if ("error" in auth) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }
    const { id } = await params;
    const access = await authorizeNoteAccess(id, auth.userId, "viewer");
    if (!access.ok) {
      return NextResponse.json({ error: access.error }, { status: access.status });
    }

    const body = (await req.json().catch(() => null)) as {
      userId?: string;
      name?: string;
      role?: string;
    } | null;

    const userId = auth.userId;
    const role: CollabRole = access.role === "viewer" ? "viewer" : "editor";
    await setPresence(id, userId, {
      name: String(body?.name ?? "Pengguna").slice(0, 60),
      role,
      lastActive: Date.now(),
    });

    return NextResponse.json({
      presence: await listPresence(id),
      pollInterval: MAX_POLL_SECONDS,
    });
  } catch (e) {
    console.error("[api/notes/[id]/presence] POST", e);
    return NextResponse.json({ error: "Gagal memperbarui kehadiran." }, { status: 500 });
  }
}
