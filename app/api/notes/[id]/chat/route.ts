import { NextRequest, NextResponse } from "next/server";

import { requireAuth } from "@/lib/assistant/auth";
import { addChatMessage, authorizeNoteAccess, listChatMessages } from "@/lib/collab";

export const runtime = "nodejs";

function extractMentions(content: string): string[] {
  const mentions = new Set<string>();
  const regex = /@([^\s@]+(?:\s+[^\s@]+)?)/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(content)) !== null) {
    const name = match[1].replace(/[.,!?;:]+$/, "").trim();
    if (name.length >= 2) mentions.add(name);
  }
  return Array.from(mentions).slice(0, 10);
}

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
    const after = Number(req.nextUrl.searchParams.get("after") ?? 0);
    const messages = await listChatMessages(id);
    return NextResponse.json({
      messages: after > 0 ? messages.filter((m) => Date.parse(m.createdAt) > after) : messages,
    });
  } catch (e) {
    console.error("[api/notes/[id]/chat] GET", e);
    return NextResponse.json({ error: "Gagal memuat chat." }, { status: 500 });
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
      senderName?: string;
      content?: string;
      parentId?: string;
    } | null;

    const content = String(body?.content ?? "").trim().slice(0, 2000);
    if (!content) {
      return NextResponse.json(
        { error: "Pesan tidak boleh kosong." },
        { status: 400 }
      );
    }

    const message = await addChatMessage(
      id,
      String(body?.senderName ?? "Pengguna").slice(0, 60),
      content,
      {
        parentId: body?.parentId || undefined,
        isAI: false,
        mentions: extractMentions(content),
      }
    );
    return NextResponse.json({ message });
  } catch (e) {
    console.error("[api/notes/[id]/chat] POST", e);
    return NextResponse.json({ error: "Gagal mengirim pesan." }, { status: 500 });
  }
}
