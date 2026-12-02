/**
 * Handoff prompt & lampiran dari Dashboard (/dashboard-v2, /home, /misi) ke
 * halaman percakapan (/dashboard-v2/tanya-momo/[id] atau /chat/[id]).
 *
 * Menggunakan memori modul + sessionStorage (best-effort) agar lampiran
 * dokumen (PDF/Word/PPT hingga 3 MB / ~4 MB base64) tidak gagal terkena
 * QuotaExceededError pada sessionStorage saat navigasi client-side.
 */
import type { ChatAttachment } from "@/lib/assistant/types";

export const PENDING_PROMPT_KEY = "eureka_pending_prompt";

export interface PendingPrompt {
  connector?: string;
  prompt: string;
  sessionId?: string;
  mentions?: string[];
  webSearch?: boolean;
  attachment?: ChatAttachment | null;
  /** Kecepatan jawaban AI yang dipilih user (fast/normal/deep). */
  speedMode?: "fast" | "normal" | "deep";
  /** Model spesifik pilihan user (Model Store) — divalidasi ulang di server. */
  model?: string;
}

let memoryPendingPrompt: PendingPrompt | null = null;

export function savePendingPrompt(pending: PendingPrompt): void {
  memoryPendingPrompt = pending;
  try {
    sessionStorage.setItem(PENDING_PROMPT_KEY, JSON.stringify(pending));
  } catch {
    // Lampiran besar (~3 MB PDF) dapat melewati kuota sessionStorage;
    // navigasi client-side Next.js tetap membacanya dari memoryPendingPrompt.
    try {
      sessionStorage.removeItem(PENDING_PROMPT_KEY);
    } catch {
      // abaikan
    }
  }
}

export function readPendingPrompt(sessionId?: string): PendingPrompt | null {
  if (memoryPendingPrompt) {
    if (!memoryPendingPrompt.sessionId || !sessionId || memoryPendingPrompt.sessionId === sessionId) {
      return memoryPendingPrompt;
    }
  }
  try {
    const raw = sessionStorage.getItem(PENDING_PROMPT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PendingPrompt;
    if (!parsed?.prompt || (parsed.sessionId && sessionId && parsed.sessionId !== sessionId)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function clearPendingPrompt(): void {
  memoryPendingPrompt = null;
  try {
    sessionStorage.removeItem(PENDING_PROMPT_KEY);
  } catch {
    // abaikan
  }
}
