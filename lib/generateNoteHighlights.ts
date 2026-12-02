import { apiFetch } from "./apiClient";
import { readSseData } from "./assistant/sse";

export interface GenerateNoteHighlightsOptions {
  chapterId?: number;
  onStatus?: (message: string) => void;
}

/** The endpoint reports failures inside its event stream, even with HTTP 200. */
export async function generateNoteHighlights(
  noteId: string,
  signal: AbortSignal,
  options?: GenerateNoteHighlightsOptions
): Promise<number> {
  const hasChapter = options?.chapterId !== undefined;
  const res = await apiFetch(
    `/api/notes/${encodeURIComponent(noteId)}/highlights/generate`,
    {
      method: "POST",
      headers: hasChapter ? { "Content-Type": "application/json" } : undefined,
      body: hasChapter ? JSON.stringify({ chapterId: options.chapterId }) : undefined,
      signal,
    }
  );
  if (!res.ok || !res.body) throw new Error("Penandaan poin penting belum bisa dimulai.");
  for await (const data of readSseData(res.body)) {
    const event = JSON.parse(data);
    if (event.type === "status" && typeof event.message === "string") {
      options?.onStatus?.(event.message);
    }
    if (event.type === "error") throw new Error(String(event.error || "Gagal menandai poin penting."));
    if (event.type === "done" && Number.isInteger(event.count) && event.count >= 0) return event.count;
  }
  throw new Error("Koneksi terputus sebelum proses penandaan selesai.");
}
