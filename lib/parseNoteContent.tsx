/**
 * Mengubah teks mentah menjadi array konten terstruktur.
 * Mendeteksi: heading (#, ##, ###), bullet (•, -, *, 1.), tabel (|), quote (>),
 * LaTeX math ($...$, $$...$$), sisanya paragraf. Toleran terhadap teks subtitle polos.
 */
import { cloneElement, Fragment, isValidElement, type ReactElement, type ReactNode } from "react";
import katex from "katex";

export interface TableContent {
  headers: string[];
  rows: string[][];
}

export interface ImageContent {
  url: string;
  alt: string;
}

export type ParsedContent =
  | { type: "heading1"; content: string }
  | { type: "heading2"; content: string }
  | { type: "heading3"; content: string }
  | { type: "heading4"; content: string }
  | { type: "paragraph"; content: string }
  | { type: "bullet"; content: string }
  | { type: "quote"; content: string }
  | { type: "code"; content: { language: string; code: string } }
  | { type: "image"; content: ImageContent }
  | { type: "table"; content: TableContent }
  | { type: "mindmap"; content: string };

const TABLE_SEPARATOR = /^[\s|:\-]+$/;
const IMAGE_LINE_RE = /^!\[([^\]]*)\]\(([^)\s]+)\)$/;

/**
 * Bersihkan markdown artifacts yang tidak diinginkan dari output AI.
 * Baris di dalam code fence (```lang … ```) TIDAK disentuh agar kode utuh.
 */
function cleanupMarkdown(text: string): string {
  const rawLines = text.split("\n");
  const out: string[] = [];
  let inFence = false;
  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();
    if (/^```/.test(trimmed)) {
      inFence = !inFence;
      out.push(rawLine);
      continue;
    }
    if (inFence) {
      // Kode di dalam fence dibiarkan mentah — jangan ubah apa pun.
      out.push(rawLine);
      continue;
    }
    let line = rawLine;
    // Hapus baris yang hanya berisi tanda * atau **
    if (/^\s*\*+\s*$/.test(line)) line = "";
    // Hapus bold dari single character atau formula symbols
    line = line
      .replace(/\*\*([a-zA-Z])\*\*/g, "$1") // **c** -> c
      .replace(/\*\*([=²³⁰¹⁴⁵⁶⁷⁸⁹]+)\*\*/g, "$1") // **²** -> ²
      .trimEnd();
    out.push(line);
  }
  const joined = out.join("\n").replace(/\n{3,}/g, "\n\n");
  return joined.trim();
}

export function parseNoteContent(rawText: string): ParsedContent[] {
  // Cleanup dulu sebelum parsing
  const cleanText = cleanupMarkdown(rawText);
  const lines = cleanText.split("\n");
  const result: ParsedContent[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    if (line.startsWith("#### ")) {
      result.push({ type: "heading4", content: line.replace(/^####\s+/, "") });
      continue;
    }
    if (line.startsWith("### ")) {
      result.push({ type: "heading3", content: line.replace(/^###\s+/, "") });
      continue;
    }
    if (line.startsWith("## ")) {
      result.push({ type: "heading2", content: line.replace(/^##\s+/, "") });
      continue;
    }
    if (line.startsWith("# ")) {
      result.push({ type: "heading1", content: line.replace(/^#\s+/, "") });
      continue;
    }

    const imageMatch = line.match(IMAGE_LINE_RE);
    if (imageMatch) {
      result.push({
        type: "image",
        content: { url: imageMatch[2], alt: imageMatch[1].trim() },
      });
      continue;
    }

    // Deteksi code block mindmap (```mermaid atau ```mindmap)
    if (line.startsWith("```mermaid") || line.startsWith("```mindmap")) {
      const mindmapLines: string[] = [];
      let j = i + 1;
      while (j < lines.length && !lines[j].trim().startsWith("```")) {
        mindmapLines.push(lines[j]);
        j++;
      }
      i = j; // Skip closing ```
      
      const mindmapContent = mindmapLines.join("\n").trim();
      if (mindmapContent) {
        result.push({ type: "mindmap", content: mindmapContent });
        continue;
      }
    }

    // Code fence generik ```lang … ``` (selain mermaid/mindmap di atas)
    if (line.startsWith("```") && !line.startsWith("```mermaid") && !line.startsWith("```mindmap")) {
      const lang = line.slice(3).trim().split(/\s+/)[0] ?? "";
      const codeLines: string[] = [];
      let j = i + 1;
      while (j < lines.length && !lines[j].trim().startsWith("```")) {
        codeLines.push(lines[j]);
        j++;
      }
      i = j; // Lewati baris penutup ```
      if (codeLines.length > 0) {
        result.push({
          type: "code",
          content: {
            language: lang,
            code: codeLines.join("\n").replace(/\n+$/, ""),
          },
        });
      }
      continue;
    }

    if (/^[•\-*]\s+/.test(line) || /^\d+[.)]\s+/.test(line)) {
      result.push({ type: "bullet", content: line.replace(/^[•\-*\d.)]+\s+/, "") });
      continue;
    }

    if (line.includes("|") && line.split("|").filter(Boolean).length >= 2) {
      const tableLines: string[] = [line];
      let j = i + 1;
      while (j < lines.length && lines[j].includes("|")) {
        tableLines.push(lines[j].trim());
        j++;
      }
      i = j - 1;

      const headers = tableLines[0]
        .split("|")
        .map((h) => h.trim())
        .filter(Boolean);
      const body = tableLines
        .slice(1)
        .filter((r) => !TABLE_SEPARATOR.test(r));
      const rows = body.map((row) =>
        row
          .split("|")
          .map((cell) => cell.trim())
          .filter(Boolean)
      );

      if (headers.length > 0) {
        result.push({ type: "table", content: { headers, rows } });
        continue;
      }
    }

    if (line.startsWith(">") || line.startsWith('"')) {
      result.push({ type: "quote", content: line.replace(/^[>"]\s*/, "") });
      continue;
    }

    result.push({ type: "paragraph", content: line });
  }

  return result;
}

export interface InlineHighlightInput {
  id?: string;
  text: string;
  color?: string;
  animate?: boolean;
}

interface HighlightSpan {
  start: number;
  end: number;
  color: string;
  animate?: boolean;
  id?: string;
}

/**
 * Bangun teks ternormalisasi (spasi beruntun jadi 1 spasi) beserta peta indeks
 * ke posisi asli, sehingga highlight tetap cocok walau spasi berbeda atau
 * melintasi elemen inline (**tebal**, *miring*, tautan).
 */
function normalizeWithIndexMap(raw: string): { norm: string; map: number[] } {
  const chars: string[] = [];
  const map: number[] = [];
  let inSpace = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (/\s/.test(ch)) {
      if (!inSpace && chars.length > 0) {
        chars.push(" ");
        map.push(i);
        inSpace = true;
      }
    } else {
      chars.push(ch.toLowerCase());
      map.push(i);
      inSpace = false;
    }
  }
  while (chars.length > 0 && chars[chars.length - 1] === " ") {
    chars.pop();
    map.pop();
  }
  return { norm: chars.join(""), map };
}

/** Hitung interval highlight non-tumpang-tindih (terpendek menang) pada teks polos. */
function resolveHighlightSpans(
  plainText: string,
  highlights: InlineHighlightInput[]
): HighlightSpan[] {
  if (!plainText || highlights.length === 0) return [];
  const { norm, map } = normalizeWithIndexMap(plainText);
  if (!norm) return [];

  const matches: (HighlightSpan & { priority: number })[] = [];
  for (const h of highlights) {
    if (!h.color) continue;
    const needle = h.text.replace(/\s+/g, " ").trim().toLowerCase();
    if (!needle) continue;
    let idx = norm.indexOf(needle);
    while (idx >= 0) {
      const startOrig = map[idx];
      const endOrig = map[idx + needle.length - 1] + 1;
      if (startOrig != null && endOrig > startOrig) {
        matches.push({
          start: startOrig,
          end: endOrig,
          color: h.color,
          animate: h.animate,
          id: h.id,
          priority: needle.length,
        });
      }
      idx = norm.indexOf(needle, idx + 1);
    }
  }

  if (matches.length === 0) return [];

  const points = new Set<number>();
  for (const m of matches) {
    points.add(m.start);
    points.add(m.end);
  }
  const sortedPoints = [...points].sort((a, b) => a - b);

  const merged: HighlightSpan[] = [];
  for (let i = 0; i < sortedPoints.length - 1; i++) {
    const s = sortedPoints[i];
    const e = sortedPoints[i + 1];
    if (e <= s) continue;
    let best: (typeof matches)[0] | null = null;
    for (const m of matches) {
      if (m.start <= s && m.end >= e) {
        if (!best || m.priority < best.priority) best = m;
      }
    }
    if (!best) continue;
    const prev = merged[merged.length - 1];
    if (
      prev &&
      prev.end === s &&
      prev.color === best.color &&
      !!prev.animate === !!best.animate &&
      prev.id === best.id
    ) {
      prev.end = e;
    } else {
      merged.push({ start: s, end: e, color: best.color, animate: best.animate, id: best.id });
    }
  }
  return merged;
}

function collectPlainText(node: ReactNode, out: string[]): void {
  if (typeof node === "string") {
    out.push(node);
    return;
  }
  if (typeof node === "number") {
    out.push(String(node));
    return;
  }
  if (Array.isArray(node)) {
    for (const child of node) collectPlainText(child, out);
    return;
  }
  if (isValidElement(node)) {
    const props = node.props as { children?: ReactNode; dangerouslySetInnerHTML?: unknown };
    // Jangan sentuh span KaTeX (dangerouslySetInnerHTML)
    if (props.dangerouslySetInnerHTML) return;
    if (props.children !== undefined) collectPlainText(props.children, out);
  }
}

function applySpansToNode(
  node: ReactNode,
  spans: HighlightSpan[],
  cursor: { pos: number },
  keyPrefix: string
): ReactNode {
  if (typeof node === "string" || typeof node === "number") {
    const text = String(node);
    const start = cursor.pos;
    const end = start + text.length;
    cursor.pos = end;

    const overlapping = spans.filter((sp) => sp.end > start && sp.start < end);
    if (overlapping.length === 0) return node;

    const parts: ReactNode[] = [];
    let localPos = start;
    for (let i = 0; i < overlapping.length; i++) {
      const sp = overlapping[i];
      const segStart = Math.max(start, sp.start);
      const segEnd = Math.min(end, sp.end);
      if (segStart > localPos) {
        parts.push(text.slice(localPos - start, segStart - start));
      }
      if (segEnd > segStart) {
        parts.push(
          <mark
            key={`${keyPrefix}-hl-${i}`}
            data-hl-id={sp.id || undefined}
            className={`hl-${sp.color}${sp.animate ? " hl-ai-adding" : ""}`}
          >
            {text.slice(segStart - start, segEnd - start)}
          </mark>
        );
      }
      localPos = Math.max(localPos, segEnd);
    }
    if (localPos < end) {
      parts.push(text.slice(localPos - start));
    }
    return <Fragment key={keyPrefix}>{parts}</Fragment>;
  }

  if (Array.isArray(node)) {
    return node.map((child, idx) =>
      applySpansToNode(child, spans, cursor, `${keyPrefix}-${idx}`)
    );
  }

  if (isValidElement(node)) {
    const el = node as ReactElement<{ children?: ReactNode; dangerouslySetInnerHTML?: unknown }>;
    if (el.props.dangerouslySetInnerHTML || el.props.children === undefined) {
      return el;
    }
    const nextChildren = applySpansToNode(el.props.children, spans, cursor, `${keyPrefix}-c`);
    return cloneElement(el, undefined, nextChildren);
  }

  return node;
}

/**
 * Render teks inline dengan Markdown + KaTeX lebih dulu, lalu menerapkan
 * stabilo pada teks terender (aman terhadap **bold**, *italic*, link, dan
 * tanpa mutasi DOM langsung yang merusak React).
 */
export function renderInlineText(
  text: string,
  highlights: InlineHighlightInput[] = []
) {
  const rendered = renderMarkup(text);
  if (highlights.length === 0) return rendered;

  const chunks: string[] = [];
  collectPlainText(rendered, chunks);
  const plainText = chunks.join("");
  const spans = resolveHighlightSpans(plainText, highlights);
  if (spans.length === 0) return rendered;

  return applySpansToNode(rendered, spans, { pos: 0 }, "rt");
}

const MARKDOWN_LINK_RE = /^\[([^\]]+)\]\(([^)\s]+)\)$/;

/** Render link markdown [teks](url) → <a> (tab baru, aman). */
function renderLink(text: string, label: string, url: string) {
  // Amankan URL — hanya izinkan http(s) untuk menghindari javascript: dsb.
  let href = url;
  try {
    const u = new URL(url);
    if (u.protocol === "http:" || u.protocol === "https:") {
      href = u.toString();
    } else {
      href = "#";
    }
  } catch {
    href = "#";
  }
  return (
    <a
      key={text}
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="break-words font-bold text-clay-primary underline underline-offset-2 hover:text-clay-dark"
    >
      {label}
    </a>
  );
}

function renderMarkup(text: string) {
  // Pisahkan LaTeX math ($...$), block math ($$...$$), link markdown
  // [teks](url), bold, italic, dan marker referensi ^[n]
  const parts = text.split(
    /(\$\$[^$]+\$\$|\$[^$]+\$|\[([^\]]+)\]\(([^)\s]+)\)|\*\*[^*]+\*\*|\*[^*]+\*|\^\[\d+\])/g
  );
  return parts.map((part, i) => {
    // Block math: $$...$$
    if (/^\$\$[^$]+\$\$$/.test(part)) {
      const math = part.slice(2, -2);
      try {
        const html = katex.renderToString(math, { displayMode: true, throwOnError: false });
        return (
          <span
            key={i}
            className="block my-4 overflow-x-auto"
            dangerouslySetInnerHTML={{ __html: html }}
          />
        );
      } catch {
        return <span key={i} className="text-red-600">{part}</span>;
      }
    }
    // Inline math: $...$
    if (/^\$[^$]+\$$/.test(part)) {
      const math = part.slice(1, -1);
      try {
        const html = katex.renderToString(math, { displayMode: false, throwOnError: false });
        return (
          <span
            key={i}
            className="inline-block mx-1"
            dangerouslySetInnerHTML={{ __html: html }}
          />
        );
      } catch {
        return <span key={i} className="text-red-600">{part}</span>;
      }
    }
    // Link markdown: [teks](url)
    const linkMatch = MARKDOWN_LINK_RE.exec(part);
    if (linkMatch) {
      return renderLink(part, linkMatch[1], linkMatch[2]);
    }
    // Bold — bisa berisi link (mis. **[judul](url)**) → render isinya ulang
    if (/^\*\*[^*]+\*\*$/.test(part)) {
      return <strong key={i}>{renderMarkup(part.slice(2, -2))}</strong>;
    }
    if (/^\*[^*]+\*$/.test(part)) {
      return (
        <em key={i} className="font-semibold text-clay-dark">
          {renderMarkup(part.slice(1, -1))}
        </em>
      );
    }
    if (/^\^\[\d+\]$/.test(part)) {
      return (
        <sup
          key={i}
          className="ml-0.5 text-[10px] font-extrabold leading-none text-clay-primary"
        >
          {part.slice(1, -1)}
        </sup>
      );
    }
    return part;
  });
}

/**
 * Pecah teks menjadi segmen; bagian yang cocok dengan highlight tersimpan
 * ditandai warna. Semua posisi match ditemukan DI TEKS ASLI (bukan sisa teks
 * yang menyusut), sehingga highlight di posisi mana pun tetap dirender —
 * highlight di kiri match pertama tidak lagi hilang.
 *
 * Saat highlight saling menumpuk (mis. stabilo manual pendek di dalam stabilo
 * AI yang lebih panjang), interval yang dicakup banyak highlight memakai warna
 * yang PALING SPESIFIK (terpendek) — stabilo manual kuning/pink tetap tampil,
 * tidak pernah dibuang karena tertutup stabilo panjang. Hasil diurutkan posisi.
 */
export function splitHighlightMatches(
  text: string,
  highlights: InlineHighlightInput[]
): { text: string; color?: string; animate?: boolean }[] {
  const spans = resolveHighlightSpans(text, highlights);
  if (spans.length === 0) return [{ text }];

  const segments: { text: string; color?: string; animate?: boolean }[] = [];
  let cursor = 0;
  for (const sp of spans) {
    if (sp.start > cursor) {
      segments.push({ text: text.slice(cursor, sp.start) });
    }
    segments.push({
      text: text.slice(sp.start, sp.end),
      color: sp.color,
      animate: sp.animate,
    });
    cursor = sp.end;
  }
  if (cursor < text.length) {
    segments.push({ text: text.slice(cursor) });
  }
  return segments.length > 0 ? segments : [{ text }];
}
