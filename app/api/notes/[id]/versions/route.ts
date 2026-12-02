import { NextRequest, NextResponse } from "next/server";

import { requireAuth } from "@/lib/assistant/auth";
import { updateNote } from "@/lib/rag/store";
import {
  addVersion,
  authorizeNoteAccess,
  getVersion,
  listVersions,
} from "@/lib/collab";

export const runtime = "nodejs";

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
    return NextResponse.json({ versions: await listVersions(id) });
  } catch (e) {
    console.error("[api/notes/[id]/versions] GET", e);
    return NextResponse.json({ error: "Gagal memuat riwayat versi." }, { status: 500 });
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
    const body = (await req.json().catch(() => null)) as {
      action?: string;
      title?: string;
      summary?: string;
      changedBy?: string;
      version?: number;
    } | null;

    const requiredRole = body?.action === "restore" ? "owner" : "editor";
    const access = await authorizeNoteAccess(id, auth.userId, requiredRole);
    if (!access.ok) {
      return NextResponse.json({ error: access.error }, { status: access.status });
    }

    if (body?.action === "restore") {
      const version = await getVersion(id, Number(body.version));
      if (!version) {
        return NextResponse.json(
          { error: "Versi tidak ditemukan." },
          { status: 404 }
        );
      }
      await updateNote(id, {
        title: version.title,
        summary: version.summary,
      });
      return NextResponse.json({ ok: true, restored: version });
    }

    const title = String(body?.title ?? "").trim().slice(0, 200);
    if (!title) {
      return NextResponse.json(
        { error: "Judul tidak boleh kosong." },
        { status: 400 }
      );
    }
    const version = await addVersion(id, {
      title,
      summary: String(body?.summary ?? "").slice(0, 1000),
      changedBy: String(body?.changedBy ?? "Pengguna").slice(0, 60),
      createdAt: new Date().toISOString(),
    });
    return NextResponse.json({ version });
  } catch (e) {
    console.error("[api/notes/[id]/versions] POST", e);
    return NextResponse.json({ error: "Gagal memproses versi." }, { status: 500 });
  }
}
