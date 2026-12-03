import { z } from "zod";

export const studyMapNodeSchema = z.object({
  id: z.string().regex(/^[a-zA-Z0-9_-]{1,40}$/),
  parentId: z.string().max(40).nullable(),
  label: z.string().trim().min(1).max(90),
  detail: z.string().trim().max(360),
  image: z.string().url().max(1000).optional(),
  imageQuery: z.string().trim().max(80).optional(),
});
export type StudyMapNode = z.infer<typeof studyMapNodeSchema>;

export const MAX_STUDY_MAP_NODES = 36;
export const MAX_STUDY_MAP_DEPTH = 5;

/** Accept only a rooted, parent-first tree, including during a partial stream. */
export function appendStudyMapNode(nodes: StudyMapNode[], value: unknown): StudyMapNode[] {
  const parsed = studyMapNodeSchema.safeParse(value);
  if (!parsed.success || nodes.length >= MAX_STUDY_MAP_NODES) return nodes;
  const node = parsed.data;
  if (nodes.some(item => item.id === node.id)) return nodes;
  if (!nodes.length) return node.parentId === null ? [node] : nodes;
  if (!node.parentId || !nodes.some(item => item.id === node.parentId)) return nodes;
  let parent = nodes.find(item => item.id === node.parentId), depth = 1;
  while (parent?.parentId) { depth++; parent = nodes.find(item => item.id === parent!.parentId); }
  if (depth > MAX_STUDY_MAP_DEPTH) return nodes;
  return [...nodes, node];
}

export const studyMindmapSchema = z.array(studyMapNodeSchema).max(MAX_STUDY_MAP_NODES).transform(nodes =>
  nodes.reduce<StudyMapNode[]>((valid, node) => appendStudyMapNode(valid, node), []));

export function parseStudyMapLine(nodes: StudyMapNode[], line: string) {
  try { return appendStudyMapNode(nodes, JSON.parse(line.trim())); } catch { return nodes; }
}
