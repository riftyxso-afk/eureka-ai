import { NextRequest } from "next/server";

import { requireAuth } from "@/lib/assistant/auth";
import {
  generateHighlightsForChapters,
  type AiHighlightEvent,
} from "@/lib/ai-highlights";
import { getNoteWithChunks } from "@/lib/rag/store";

export const runtime = "nodejs";
export const maxDuration = 60;

const encoder = new TextEncoder();

function sse(data: unknown): Uint8Array {
  return encoder.encode(`data: ${JSON.stringify(data)}\n\n`);
}

/**
 * Generate (atau regenerasi) stabilo AI untuk sebuah catatan.
 *
 * SSE stream — klien menerima event realtime:
 *   - { type: "status", message }        → progres (menganalisis / per bab)
 *   - { type: "highlight", chapterId, text, color } → satu stabilo tersimpan
 *   - { type: "done", count }            → selesai
 *   - { type: "error", error }           → gagal
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (ev: unknown) => {
        try {
          controller.enqueue(sse(ev));
        } catch {
          // klien menutup koneksi — hentikan
        }
      };

      try {
        const auth = await requireAuth(req.headers.get("authorization"));
        if ("error" in auth) {
          send({ type: "error", error: auth.error });
          controller.close();
          return;
        }
        const { id } = await params;
        const data = await getNoteWithChunks(id);
        if (!data) {
          send({ type: "error", error: "Catatan tidak ditemukan." });
          controller.close();
          return;
        }
        if (data.note.user_id !== auth.userId) {
          send({
            type: "error",
            error: "Akses ditolak. Kamu bukan pemilik catatan ini.",
          });
          controller.close();
          return;
        }
        const body = (await req.json().catch(() => null)) as {
          chapterId?: number | null;
        } | null;
        const requestedChapter =
          body?.chapterId != null && Number.isInteger(Number(body.chapterId))
            ? Number(body.chapterId)
            : undefined;

        const chapters = data.note.chapters ?? [];
        let pool = chapters;
        if (requestedChapter === 0) {
          const summaryText = typeof data.note.summary === "string" ? data.note.summary.trim() : "";
          if (!summaryText) {
            send({ type: "error", error: "Ringkasan catatan masih kosong." });
            controller.close();
            return;
          }
          pool = [{ id: 0, title: "Ringkasan catatan", content: summaryText }];
        } else if (requestedChapter != null) {
          const foundChapter = chapters.find((c) => c.id === requestedChapter);
          if (!foundChapter || !foundChapter.content?.trim()) {
            send({ type: "error", error: "Bab yang dipilih tidak ditemukan atau masih kosong." });
            controller.close();
            return;
          }
          pool = [foundChapter];
        } else if (chapters.length === 0) {
          const summaryText = typeof data.note.summary === "string" ? data.note.summary.trim() : "";
          if (!summaryText) {
            send({ type: "error", error: "Catatan belum memiliki isi untuk ditandai." });
            controller.close();
            return;
          }
          pool = [{ id: 0, title: "Ringkasan catatan", content: summaryText }];
        }

        const count = await generateHighlightsForChapters(
          id,
          pool,
          (ev: AiHighlightEvent) => send(ev),
          requestedChapter
        );
        send({ type: "done", count });
      } catch (e) {
        const msg = "Gagal membuat stabilo AI.";
        console.error("[api/notes/[id]/highlights/generate]", e);
        send({ type: "error", error: msg });
      } finally {
        try {
          controller.close();
        } catch {
          // sudah tertutup
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
