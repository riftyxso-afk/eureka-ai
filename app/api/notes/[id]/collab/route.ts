import { NextRequest, NextResponse } from "next/server";

import { requireAuth } from "@/lib/assistant/auth";
import {
  acceptInvite,
  addCollaborator,
  authorizeNoteAccess,
  getNoteCollab,
  removeCollaborator,
  type CollabRole,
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
    const access = await authorizeNoteAccess(id, auth.userId, "owner");
    if (!access.ok) {
      return NextResponse.json({ error: access.error }, { status: access.status });
    }
    const collab = await getNoteCollab(id);
    return NextResponse.json({
      inviteLink: `/dashboard/note/${id}?invite=${collab.inviteToken}`,
      collaborators: collab.collaborators,
    });
  } catch (e) {
    console.error("[api/notes/[id]/collab] GET", e);
    return NextResponse.json({ error: "Gagal memuat kolaborasi." }, { status: 500 });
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
      name?: string;
      role?: string;
      token?: string;
      collaboratorId?: string;
    } | null;

    if (body?.action === "join") {
      const token = String(body.token ?? "").trim();
      const accepted = await acceptInvite(
        id,
        token,
        auth.userId,
        typeof body.name === "string" ? body.name : undefined
      );
      if (!accepted) {
        return NextResponse.json(
          { error: "Link undangan tidak valid atau kedaluwarsa." },
          { status: 400 }
        );
      }
      return NextResponse.json({ ok: true });
    }

    // Semua aksi manajemen kolaborator (invite / remove) wajib pemilik catatan.
    const access = await authorizeNoteAccess(id, auth.userId, "owner");
    if (!access.ok) {
      return NextResponse.json({ error: access.error }, { status: access.status });
    }

    switch (body?.action) {
      case "invite": {
        const name = String(body.name ?? "").trim().slice(0, 60);
        if (!name) {
          return NextResponse.json(
            { error: "Nama teman tidak boleh kosong." },
            { status: 400 }
          );
        }
        const role: CollabRole = body.role === "editor" ? "editor" : "viewer";
        const { collaborator, inviteToken } = await addCollaborator(id, name, role);
        return NextResponse.json({
          collaborator,
          inviteLink: `/dashboard/note/${id}?invite=${inviteToken}`,
        });
      }
      case "remove": {
        const collaboratorId = String(body.collaboratorId ?? "").trim();
        if (!collaboratorId) {
          return NextResponse.json(
            { error: "ID kolaborator tidak valid." },
            { status: 400 }
          );
        }
        await removeCollaborator(id, collaboratorId);
        return NextResponse.json({ ok: true });
      }
      default:
        return NextResponse.json(
          { error: "Aksi tidak dikenali." },
          { status: 400 }
        );
    }
  } catch (e) {
    console.error("[api/notes/[id]/collab] POST", e);
    return NextResponse.json({ error: "Gagal memproses kolaborasi." }, { status: 500 });
  }
}
