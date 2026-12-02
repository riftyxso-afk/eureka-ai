"use client";

import { prepareChatImage } from "./prepareChatImage";
import {
  CHAT_DOC_EXT_RE,
  CHAT_IMAGE_EXT_RE,
  CHAT_MEDIA_EXT_RE,
  MAX_CHAT_DATA_URL,
  MAX_CHAT_DOC_BYTES,
} from "./prepareChatAttachment";
import type { ChatAttachment } from "./types";

export const MAX_STUDY_MEDIA_BYTES = 4 * 1024 * 1024;
export const MAX_STUDY_DATA_URL = 5_800_000;

export const STUDY_ACCEPT_ALL =
  "image/*,video/*,audio/*,.pdf,.doc,.docx,.ppt,.pptx,.xlsx,.xls,.csv,.txt,.md,.rtf,.odt,.mp4,.webm,.mov,.mp3,.wav,.m4a,.ogg,.flac,.aac";
export const STUDY_ACCEPT_FILES =
  ".pdf,.doc,.docx,.ppt,.pptx,.xlsx,.xls,.csv,.txt,.md,.rtf,.odt";
export const STUDY_ACCEPT_IMAGES = "image/*";
export const STUDY_ACCEPT_VIDEO = "video/*,audio/*,.mp4,.webm,.mov,.mp3,.wav,.m4a,.ogg";

export type StudyAttachmentKind = "image" | "document" | "video" | "audio";

export interface StudyAttachment extends ChatAttachment {
  kind: StudyAttachmentKind;
  sizeBytes?: number;
}

export type StudyFocusMode = "understand" | "solve" | "research" | "exam";

export function classifyStudyFile(file: Pick<File, "type" | "name">): StudyAttachmentKind | null {
  if (file.type.startsWith("image/") || CHAT_IMAGE_EXT_RE.test(file.name)) return "image";
  if (file.type.startsWith("video/") || /\.(mp4|webm|mov)$/i.test(file.name)) return "video";
  if (file.type.startsWith("audio/") || /\.(mp3|wav|m4a|ogg|flac|aac)$/i.test(file.name)) return "audio";
  if (CHAT_DOC_EXT_RE.test(file.name)) return "document";
  return null;
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error("File belum dapat dibaca."));
    reader.readAsDataURL(file);
  });
}

function inferMime(file: Pick<File, "type" | "name">, kind: StudyAttachmentKind): string {
  if (file.type) return file.type;
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (ext === "pdf") return "application/pdf";
  if (ext === "txt") return "text/plain";
  if (ext === "md") return "text/markdown";
  if (ext === "csv") return "text/csv";
  if (kind === "video") return `video/${ext || "mp4"}`;
  if (kind === "audio") return `audio/${ext || "mpeg"}`;
  return "application/octet-stream";
}

/**
 * Siapkan lampiran Mode Belajar (foto, dokumen PDF/Office/teks, atau video/audio pendek)
 * untuk dikirim langsung ke `/api/study-agent`.
 */
export async function prepareStudyAttachment(file: File): Promise<StudyAttachment> {
  const kind = classifyStudyFile(file);
  if (!kind) {
    throw new Error(
      "Format belum didukung. Lampirkan foto, dokumen (PDF/Word/PPT/Excel/CSV/teks), atau video/audio (MP4/WebM/MOV/MP3/WAV)."
    );
  }

  if (kind === "image") {
    const img = await prepareChatImage(file);
    return { ...img, kind: "image", sizeBytes: file.size };
  }

  if (!file.size) {
    throw new Error("File kosong dan tidak bisa diproses.");
  }

  const maxBytes = kind === "document" ? MAX_CHAT_DOC_BYTES : MAX_STUDY_MEDIA_BYTES;
  if (file.size > maxBytes) {
    const maxMb = Math.round(maxBytes / (1024 * 1024));
    throw new Error(
      kind === "video" || kind === "audio"
        ? `Ukuran video/audio maksimal ${maxMb} MB. Untuk video panjang, tempel tautan YouTube langsung di kotak prompt.`
        : `Ukuran dokumen maksimal ${maxMb} MB.`
    );
  }

  const dataUrl = await readAsDataUrl(file);
  const maxUrl = kind === "document" ? MAX_CHAT_DATA_URL : MAX_STUDY_DATA_URL;
  if (!dataUrl || dataUrl.length > maxUrl) {
    throw new Error("File terlalu besar setelah diproses. Coba file yang lebih ringkas atau tautan YouTube.");
  }

  return {
    kind,
    filename: file.name,
    mimeType: inferMime(file, kind),
    dataUrl,
    sizeBytes: file.size,
  };
}

export function defaultStudyPromptForAttachment(
  attachment: Pick<StudyAttachment, "kind" | "filename">,
  focus: StudyFocusMode = "understand"
): string {
  if (attachment.kind === "image") {
    return focus === "solve"
      ? "Bedah dan selesaikan soal pada gambar ini langkah demi langkah beserta verifikasinya."
      : "Jelaskan konsep dan isi penting yang terlihat pada gambar ini secara runtut.";
  }
  if (attachment.kind === "video" || attachment.kind === "audio") {
    return "Pahami isi video/audio terlampir, rangkum konsep utamanya, dan jelaskan poin terpentingnya.";
  }
  return focus === "exam"
    ? `Siapkan rangkuman inti ujian dan potensi jebakan soal dari dokumen "${attachment.filename}".`
    : focus === "solve"
      ? `Bedah soal atau studi kasus pada dokumen "${attachment.filename}" langkah demi langkah beserta verifikasi.`
      : `Pelajari dokumen "${attachment.filename}", jelaskan konsep utamanya secara terstruktur, dan beri contoh konkret.`;
}

export { CHAT_MEDIA_EXT_RE };
