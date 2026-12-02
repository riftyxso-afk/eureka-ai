/**
 * SSE endpoint untuk progress realtime pembuatan catatan.
 * Klien membuka GET /api/notes/process-progress/<sessionId> lalu menerima
 * event `data: {phase, percent, message, timestamp}` setiap ada kemajuan.
 */
import { NextRequest, NextResponse } from "next/server";
import { getProgressEvents } from "@/lib/progressTracker";
import { checkRateLimit, ensureRateLimitPrune, getClientIp } from "@/lib/rateLimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const POLL_INTERVAL_MS = 400;
const MAX_STREAM_MS = 9 * 60 * 1000;
const SESSION_ID_RE = /^[a-zA-Z0-9_-]{8,80}$/;

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ sessionId: string }> }
) {
  const { sessionId } = await params;
  if (!SESSION_ID_RE.test(sessionId)) {
    return NextResponse.json({ error: "sessionId tidak valid." }, { status: 400 });
  }

  ensureRateLimitPrune();
  const limit = checkRateLimit(`note-progress:${getClientIp(req)}`, 30, 60_000);
  if (!limit.ok) {
    return NextResponse.json({ error: "Terlalu banyak koneksi progress." }, { status: 429 });
  }

  const encoder = new TextEncoder();
  let cursor = 0;
  let timer: ReturnType<typeof setInterval> | null = null;
  let closed = false;
  let safety: ReturnType<typeof setTimeout> | null = null;

  const cleanup = () => {
    closed = true;
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
    if (safety) {
      clearTimeout(safety);
      safety = null;
    }
  };

  req.signal.addEventListener("abort", cleanup, { once: true });

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = () => {
        if (closed) return;
        const events = getProgressEvents(sessionId);
        for (; cursor < events.length; cursor++) {
          const event = events[cursor];
          try {
            controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
          } catch {
            cleanup();
            return;
          }
          if (event.percent >= 100) {
            cleanup();
            try {
              controller.enqueue(encoder.encode(`event: done\ndata: {}\n\n`));
              controller.close();
            } catch {
              // sudah tertutup
            }
            return;
          }
        }
      };

      send();
      if (closed) return;
      timer = setInterval(send, POLL_INTERVAL_MS);
      if (typeof (timer as NodeJS.Timeout).unref === "function") {
        (timer as NodeJS.Timeout).unref();
      }

      safety = setTimeout(() => {
        if (closed) return;
        cleanup();
        try {
          controller.close();
        } catch {
          // sudah tertutup
        }
      }, MAX_STREAM_MS);
      if (typeof (safety as NodeJS.Timeout).unref === "function") {
        (safety as NodeJS.Timeout).unref();
      }
    },
    cancel() {
      cleanup();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
