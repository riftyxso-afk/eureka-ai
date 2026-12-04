import type { StudyFile } from "./study-file-types";
import type { StudyVisualImage } from "./study-images";
import { z } from "zod";
import { studyMindmapSchema } from "./study-mindmap";

const questionSchema = z.object({ prompt:z.string().min(5).max(500), options:z.array(z.string().min(1).max(240)).length(4), correct:z.number().int().min(0).max(3), explanation:z.string().min(5).max(900) });
const essaySchema = z.object({ prompt: z.string().min(5).max(800), rubric: z.array(z.string().max(200)).max(5) });
const flashcardSchema = z.object({
  front: z.string().trim().min(1).max(300),
  back: z.string().trim().min(1).max(1000),
});

export const studyInteractionSchema = z.object({
  requested:z.boolean().optional(),
  flashcards: z.array(flashcardSchema).max(10).optional(),
  questions: z.array(questionSchema).max(10).optional(),
  essays: z.array(essaySchema).max(5).optional(),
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

function validPracticeItems<T>(value: unknown, schema: z.ZodType<T>): T[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 20).flatMap(item => {
    const result = schema.safeParse(item);
    return result.success ? [result.data] : [];
  });
}

export function uniqueStudyQuestions(questions: z.infer<typeof questionSchema>[]) {
  const seen = new Set<string>();
  return questions.filter(question => {
    const key = question.prompt.toLowerCase().replace(/\s+/g, " ").trim().replace(/[?.]+$/, "");
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function readGeneratedStudyPractice(value: unknown) {
  const data = value && typeof value === "object" ? value as Record<string, unknown> : {};
  return {
    questions: uniqueStudyQuestions(validPracticeItems(data.questions, questionSchema)),
    essays: validPracticeItems(data.essays, essaySchema),
    flashcards: validPracticeItems(data.flashcards, flashcardSchema),
  };
}
