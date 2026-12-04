import { z } from "zod";

export const studyFileSchema = z.object({
  id: z.string().uuid(), name: z.string().min(1).max(160),
  mime: z.string().min(1).max(120), size: z.number().int().min(1).max(8 * 1024 * 1024),
  previewId: z.string().uuid().optional(),
});
export type StudyFile = z.infer<typeof studyFileSchema>;

export const STUDY_PDF = "application/pdf";
export const STUDY_DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
export function studyDocumentFiles(files: StudyFile[] = []) {
  return files.filter(file => file.mime === STUDY_PDF || file.mime === STUDY_DOCX);
}
