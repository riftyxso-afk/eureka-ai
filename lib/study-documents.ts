import { createStudyPdf } from "./study-pdf";
import { createStudyDocx } from "./study-docx";
import { studyDocumentContent } from "./study-document-content";
import { saveStudyFile, type StudyFile } from "./study-files";
import type { StudySource } from "./study-sources-types";

type DocumentInput = {
  userId: string; sessionId: string; prompt: string; title: string; text: string;
  sources: StudySource[]; signal: AbortSignal; emit: (label: string) => void;
};

export async function saveStudyDocument(input: DocumentInput, format: "pdf" | "docx"): Promise<StudyFile> {
  input.signal.throwIfAborted();
  input.emit(`Menata halaman ${format.toUpperCase()}…`);
  const { title } = studyDocumentContent(input.title, input.text, true);
  const bytes = format === "pdf"
    ? await createStudyPdf(title, input.text, input.sources)
    : Buffer.from(createStudyDocx(title, input.text, input.sources));
  input.signal.throwIfAborted();
  const name = (title.replace(/[^\p{L}\p{N} _-]/gu, "").slice(0, 90).trim() || "Dokumen Eureka") + "." + format;
  const mime = format === "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  input.emit(`Mengirim ${format.toUpperCase()} ke percakapan…`);
  return saveStudyFile(input.userId, input.sessionId, name, mime, bytes);
}

export async function createStudyDocuments(input: DocumentInput): Promise<{ files: StudyFile[]; errors: string[] }> {
  const formats: ("pdf" | "docx")[] = /\b(docx|word)\b/i.test(input.prompt) ? /\bpdf\b/i.test(input.prompt) ? ["pdf", "docx"] : ["docx"] : ["pdf"];
  const files: StudyFile[] = [], errors: string[] = [];
  for (const format of formats) {
    try {
      files.push(await saveStudyDocument(input, format));
    } catch (error) {
      if (input.signal.aborted) throw error;
      errors.push(`${format.toUpperCase()} belum berhasil dibuat atau disimpan. Isi dokumen tetap tersedia di chat; coba minta ekspor ulang.`);
    }
  }
  return { files, errors };
}
