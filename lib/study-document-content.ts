import type { Table } from "mdast";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";
import type { StudySource } from "./study-sources-types";

const markdownParser = unified().use(remarkParse).use(remarkGfm);

type TextNode = { type: string; value?: string; alt?: string | null; children?: readonly TextNode[] };

export function studyText(node: TextNode): string {
  if (node.type === "html") return "";
  if (node.type === "break") return "\n";
  return node.alt || node.value || node.children?.map(studyText).join("") || "";
}

export function studyDocumentContent(title: string, markdown: string, useMarkdownTitle = false) {
  const blocks = markdownParser.parse(markdown.slice(0, 60000)).children
    .filter(block => block.type !== "html" && block.type !== "thematicBreak" && block.type !== "definition");
  const first = blocks[0];
  const titleKey = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  const markdownTitle = first?.type === "heading" && first.depth === 1 ? studyText(first).trim() : "";
  const documentTitle = (useMarkdownTitle && markdownTitle) || title.trim() || markdownTitle || "Materi belajar";
  if (first?.type === "heading" && titleKey(studyText(first)) === titleKey(documentTitle)) blocks.shift();
  const headingBase = Math.min(6, ...blocks.flatMap(block => block.type === "heading" ? [block.depth] : []));
  return { title: documentTitle, blocks, headingBase };
}

export function studyTableWidths(table: Table, width: number): number[] {
  const weights = (table.children[0]?.children ?? []).map((_, index) => {
    const lengths = table.children.map(row => studyText(row.children[index] ?? { type: "text", value: "" }).length);
    return Math.sqrt(Math.max(16, Math.min(100, Math.max(...lengths))));
  });
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  return weights.map(weight => width * weight / total);
}

export function studyDocumentReferences(sources: StudySource[]) {
  const references = sources.flatMap((source, index) => {
    try {
      const url = new URL(source.url);
      if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) return [];
      const title = source.title.trim() || url.hostname;
      const publisher = source.byline?.trim();
      const year = source.publishedAt?.match(/^\d{4}\b/)?.[0];
      const details = [publisher && publisher !== title ? publisher : "", year].filter(Boolean);
      return [{ number: index + 1, title: details.length ? title + " (" + details.join(", ") + ")" : title, url: url.href }];
    } catch {
      return [];
    }
  });
  return references.slice(0, 12);
}
