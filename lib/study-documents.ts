import { createStudyPdf } from "./study-pdf";
import { createStudyDocx } from "./study-docx";
import { studyDocumentContent } from "./study-document-content";
import { saveStudyFile, type StudyFile } from "./study-files";
import type { StudySource } from "./study-sources-types";
import { STUDY_DOCX, STUDY_PDF } from "./study-file-types";
import { studyDocumentFormat, type StudyDocumentFormat } from "./study-document-options";

type DocumentInput = {
  userId: string; sessionId: string; prompt: string; title: string; text: string;
  sources: StudySource[]; signal: AbortSignal; emit: (label: string) => void;
  format?: StudyDocumentFormat;
};

export async function saveStudyDocument(input: DocumentInput, format: "pdf" | "docx", existingPdf?: StudyFile): Promise<StudyFile> {
  input.signal.throwIfAborted();
  input.emit(`Menata halaman ${format.toUpperCase()}…`);
  const { title } = studyDocumentContent(input.title, input.text, true);
  const bytes = format === "pdf"
    ? await createStudyPdf(title, input.text, input.sources)
    : Buffer.from(createStudyDocx(title, input.text, input.sources));
  input.signal.throwIfAborted();
  const name = (title.replace(/[^\p{L}\p{N} _-]/gu, "").slice(0, 90).trim() || "Dokumen Eureka") + "." + format;
  const mime = format === "pdf" ? STUDY_PDF : STUDY_DOCX;
  let previewId = existingPdf?.id;
  if (format === "docx" && !previewId) {
    const preview = await createStudyPdf(title, input.text, input.sources);
    input.signal.throwIfAborted();
    previewId = (await saveStudyFile(input.userId, input.sessionId, "preview.pdf", STUDY_PDF, preview)).id;
  }
  input.emit(`Mengirim ${format.toUpperCase()} ke percakapan…`);
  const file = await saveStudyFile(input.userId, input.sessionId, name, mime, bytes);
  return previewId ? { ...file, previewId } : file;
}

export async function createStudyDocuments(input: DocumentInput): Promise<{ files: StudyFile[]; errors: string[] }> {
  const format = input.format ?? studyDocumentFormat(input.prompt);
  const formats: ("pdf" | "docx")[] = format === "both" ? ["pdf", "docx"] : [format];
  const files: StudyFile[] = [], errors: string[] = [];
  for (const format of formats) {
    try {
      files.push(await saveStudyDocument(input, format, format === "docx" ? files.find(file => file.mime === STUDY_PDF) : undefined));
    } catch (error) {
      if (input.signal.aborted) throw error;
      errors.push(`${format.toUpperCase()} belum berhasil dibuat atau disimpan. Coba buat ulang dokumen.`);
    }
  }
  return { files, errors };
}
