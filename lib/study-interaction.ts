import type { StudyFile } from "./study-file-types";
import type { StudyVisualImage } from "./study-images";
import { z } from "zod";
import { studyMindmapSchema } from "./study-mindmap";

const questionSchema = z.object({ prompt:z.string().min(5).max(500), options:z.array(z.string().min(1).max(240)).length(4), correct:z.number().int().min(0).max(3), explanation:z.string().min(5).max(900) });
export const studyInteractionSchema = z.object({
  requested:z.boolean().optional(),
  flashcards: z.array(z.object({
    front: z.string().trim().min(1).max(300),
    back: z.string().trim().min(1).max(1000),
  })).max(10).optional(),
  questions:z.array(questionSchema).max(10).optional(),
  essays:z.array(z.object({prompt:z.string().min(5).max(800),rubric:z.array(z.string().max(200)).max(5)})).max(5).optional(),
  mindmap: studyMindmapSchema.optional(),
  question: z.object({
    prompt: z.string().min(5).max(500),
    options: z.array(z.string().min(1).max(240)).length(4),
    correct: z.number().int().min(0).max(3),
    explanation: z.string().min(5).max(900),
  }).optional(),
  steps: z.array(z.string().min(3).max(240)).max(7),
  suggestions: z.array(z.string().min(5).max(240)).max(3),
});

export type StudyInteraction = z.infer<typeof studyInteractionSchema>;
export const studyBrowserContextSchema = z.object({ url: z.string().url().max(2000) });
export type StudyBrowserContext = z.infer<typeof studyBrowserContextSchema>;

export type SavedStudyResponse = {
  toolCalls?: import("@/lib/connectors/events").ConnectorCall[];
  files?: StudyFile[];
  fileErrors?: string[];
  images?: StudyVisualImage[];
  browser?: StudyBrowserContext;
  computerUse?: boolean;
  title: string;
  document: boolean;
  artifactId?: string;
  interaction: StudyInteraction;
};
