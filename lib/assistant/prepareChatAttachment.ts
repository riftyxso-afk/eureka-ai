"use client";

import { prepareChatImage } from "./prepareChatImage";
import type { ChatAttachment } from "./types";

export const MAX_CHAT_DOC_BYTES = 3 * 1024 * 1024;
export const MAX_CHAT_DATA_URL = 4_400_000;

export const CHAT_IMAGE_EXT_RE = /\.(png|jpe?g|webp|gif|heic|heif)$/i;
export const CHAT_DOC_EXT_RE = /\.(pdf|doc|docx|ppt|pptx|xlsx|xls|csv|txt|md|rtf|odt)$/i;
export const CHAT_MEDIA_EXT_RE = /\.(mp3|wav|m4a|ogg|flac|aac|mp4|webm|mov)$/i;

export const CHAT_ACCEPT_TYPES =
  "image/*,.pdf,.doc,.docx,.ppt,.pptx,.xlsx,.xls,.csv,.txt,.md,.rtf,.odt";

export function isChatImageFile(file: Pick<File, "type" | "name">): boolean {
  return file.type.startsWith("image/") || CHAT_IMAGE_EXT_RE.test(file.name);
}

export function isChatDocumentFile(file: Pick<File, "type" | "name">): boolean {
  return CHAT_DOC_EXT_RE.test(file.name);
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error("File belum dapat dibaca."));
    reader.readAsDataURL(file);
  });
}

function inferDocumentMime(file: Pick<File, "type" | "name">): string {
  if (file.type) return file.type;
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (ext === "pdf") return "application/pdf";
  if (ext === "txt") return "text/plain";
  if (ext === "md") return "text/markdown";
  if (ext === "csv") return "text/csv";
  return "application/octet-stream";
}

/**
 * Siapkan file lampiran untuk pesan Chat (foto maupun dokumen PDF/Office/teks)
 * tanpa mengubah mode menjadi Note.
 */
export async function prepareChatAttachment(file: File): Promise<ChatAttachment> {
  if (isChatImageFile(file)) {
    return prepareChatImage(file);
  }

  if (CHAT_MEDIA_EXT_RE.test(file.name) || file.type.startsWith("audio/") || file.type.startsWith("video/")) {
    throw new Error("File audio/video hanya bisa diproses di mode Note. Pindah ke tab Note atau lampirkan foto/PDF untuk chat.");
  }

  if (!isChatDocumentFile(file)) {
    throw new Error("Format file belum didukung untuk chat. Gunakan foto atau dokumen PDF, Word, PowerPoint, Excel, CSV, atau teks.");
  }

  if (!file.size) {
    throw new Error("File kosong dan tidak bisa dilampirkan.");
  }

  if (file.size > MAX_CHAT_DOC_BYTES) {
    throw new Error("Ukuran dokumen untuk chat maksimal 3 MB.");
  }

  const dataUrl = await readFileAsDataUrl(file);
  if (!dataUrl || dataUrl.length > MAX_CHAT_DATA_URL) {
    throw new Error("File terlalu besar setelah diproses. Coba file lain di bawah 3 MB.");
  }

  return {
    filename: file.name,
    mimeType: inferDocumentMime(file),
    dataUrl,
  };
}
