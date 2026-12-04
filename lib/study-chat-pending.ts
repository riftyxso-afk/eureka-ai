import type { StudyAttachment, StudyFocusMode } from "./assistant/prepareStudyAttachment";
import type { StudyDocumentOptions } from "./study-document-options";

export const STUDY_CHAT_PENDING = "eureka:study-chat-pending";

export type StudyChatPending = {
  sessionId: string;
  prompt: string;
  noteId?: string;
  connector?: string;
  attachment?: StudyAttachment | null;
  studyFocus?: StudyFocusMode;
  documentOptions?: StudyDocumentOptions;
};

let memoryStudyPending: StudyChatPending | null = null;

export function saveStudyPending(pending: StudyChatPending): void {
  memoryStudyPending = pending;
  try {
    sessionStorage.setItem(STUDY_CHAT_PENDING, JSON.stringify(pending));
  } catch {
    // Lampiran besar (PDF/video) tetap diteruskan via memori modul saat navigasi client-side.
    try {
      sessionStorage.removeItem(STUDY_CHAT_PENDING);
    } catch {
      // abaikan
    }
  }
}

export function readStudyPending(sessionId: string): StudyChatPending | null {
  if (memoryStudyPending && memoryStudyPending.sessionId === sessionId) {
    return memoryStudyPending;
  }
  try {
    const raw = sessionStorage.getItem(STUDY_CHAT_PENDING);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StudyChatPending;
    if (parsed?.sessionId === sessionId && typeof parsed.prompt === "string" && parsed.prompt.trim()) {
      return parsed;
    }
  } catch {
    // abaikan
  }
  return null;
}

export function clearStudyPending(): void {
  memoryStudyPending = null;
  try {
    sessionStorage.removeItem(STUDY_CHAT_PENDING);
  } catch {
    // abaikan
  }
}

export async function openStudyChat(
  prompt: string,
  noteId?: string,
  connector?: string,
  options?: { attachment?: StudyAttachment | null; studyFocus?: StudyFocusMode; documentOptions?: StudyDocumentOptions }
) {
  const { apiFetch } = await import("@/lib/apiClient");
  const { getUserId } = await import("@/lib/identity");
  const response = await apiFetch("/api/assistant/sessions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ userId: getUserId() }),
  });
  const data = await response.json();
  if (!response.ok || typeof data.session?.id !== "string") {
    throw new Error(data.error || "Percakapan belajar belum bisa dibuat.");
  }
  const pending: StudyChatPending = {
    sessionId: data.session.id,
    prompt,
    noteId,
    connector,
    attachment: options?.attachment ?? null,
    studyFocus: options?.studyFocus,
    documentOptions: options?.documentOptions,
  };
  saveStudyPending(pending);
  return "/dashboard-v2/tanya-momo/" + encodeURIComponent(data.session.id) + "?mode=study";
}
