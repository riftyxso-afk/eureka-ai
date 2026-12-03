/**
 * Bersihkan kebocoran tag HTML mentah yang sering ditulis LLM (mis. `<ul><li>...</li></ul>`
 * di dalam sel tabel Markdown, atau `<b>`, `<i>`, `<p>`) menjadi Markdown rapi
 * TANPA mengaktifkan `rehype-raw` (tetap aman dari XSS).
 * Blok kode berpagar (```...```) dan inline code (`...`) dibiarkan utuh.
 */
export function sanitizeAiMarkdown(raw: string): string {
  if (!raw || !raw.includes("<")) return raw;

  const lines = raw.replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  let inFence = false;

  const cleanInlineHtml = (segment: string, isTableRow: boolean): string => {
    // Jangan sentuh inline code `...`
    const parts = segment.split(/(`[^`]*`)/g);
    return parts
      .map((part, idx) => {
        if (idx % 2 === 1) return part;
        if (!part.includes("<")) return part;
        let s = part;
        // <ul> / <ol> berisi <li>...</li>
        s = s.replace(/<(ul|ol)\b[^>]*>([\s\S]*?)<\/\1>/gi, (_m, tag: string, inner: string) => {
          const items = [...inner.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)]
            .map((match) => match[1].replace(/<\/?p\b[^>]*>/gi, "").trim())
            .filter(Boolean);
          if (!items.length) return inner.replace(/<\/?(?:ul|ol|li)\b[^>]*>/gi, "").trim();
          if (isTableRow) {
            return items.map((item, i) => (tag.toLowerCase() === "ol" ? `${i + 1}. ${item}` : `• ${item}`)).join("<br>");
          }
          return "\n" + items.map((item, i) => (tag.toLowerCase() === "ol" ? `${i + 1}. ${item}` : `- ${item}`)).join("\n") + "\n";
        });
        // Sisa <li> lepas tanpa <ul>/<ol>
        if (/<li\b/i.test(s)) {
          s = s.replace(/<li\b[^>]*>([\s\S]*?)<\/li>/gi, (_m, item: string) =>
            isTableRow ? `• ${item.trim()}<br>` : `\n- ${item.trim()}`
          );
          s = s.replace(/<\/?(?:ul|ol|li)\b[^>]*>/gi, "");
        }
        s = s
          .replace(/<(?:strong|b)\b[^>]*>([\s\S]*?)<\/(?:strong|b)>/gi, "**$1**")
          .replace(/<(?:em|i)\b[^>]*>([\s\S]*?)<\/(?:em|i)>/gi, "*$1*")
          .replace(/<code\b[^>]*>([\s\S]*?)<\/code>/gi, "`$1`")
          .replace(/<p\b[^>]*>([\s\S]*?)<\/p>/gi, (_m, inner: string) =>
            isTableRow ? `${inner.trim()}<br>` : `${inner.trim()}\n`
          )
          .replace(/<\/?(?:div|span|section|article|header|footer|p|ul|ol|li)\b[^>]*>/gi, "")
          .replace(/(?:<br\s*\/?>\s*){2,}/gi, "<br>")
          .replace(/<br\s*\/?>\s*(?=\|)/gi, " ")
          .replace(/<br\s*\/?>\s*$/gi, "");
        return s;
      })
      .join("");
  };

  for (const line of lines) {
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      out.push(line);
      continue;
    }
    if (inFence) {
      out.push(line);
      continue;
    }
    const trimmed = line.trim();
    const isTableRow = trimmed.startsWith("|") || (trimmed.includes("|") && /\|[^|]+\|/.test(trimmed));
    out.push(cleanInlineHtml(line, isTableRow));
  }

  return out.join("\n");
}

/** Recognize explicit, short arrow chains, not prose or mathematical implications. */
export function causalChainSteps(text: string): string[] | null {
  if (!text.includes("→") && !text.includes("->")) return null;
  const steps = text.trim().split(/\s*(?:→|->)\s*/).map((step) => step.trim());
  if (steps.length < 3 || steps.length > 12) return null;
  if (steps.some((step) => !step || step.length > 100 || /[\n|=$<>]/.test(step))) return null;
  return steps;
}

/** Decode only text-labelled LaTeX chains; mathematical expressions stay with KaTeX. */
export function latexTimelineText(value: string): string | null {
  if (!/\\(?:longrightarrow|rightarrow|to)\b/.test(value) || !/\\text\{/.test(value)) return null;
  const decoded = value
    .replace(/\\text\{([^{}]*)\}/g, "$1")
    .replace(/\\(?:longrightarrow|rightarrow|to)\b/g, "→")
    .replace(/\\pm(?=\s*\d)/g, "±")
    .replace(/\{([-–])\}/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
  if (/[\\{}^_=<>$]/.test(decoded)) return null;
  return decoded;
}

/** Join explicitly continued math blocks before turning text-only chains into prose nodes. */
export function remarkTextTimelines() {
  return (tree: MarkdownNode) => {
    function visit(parent: MarkdownNode) {
      if (!parent.children) return;
      const output: MarkdownNode[] = [];
      for (let index = 0; index < parent.children.length; index++) {
        const child = parent.children[index];
        if (child.type === "math" || child.type === "inlineMath") {
          let text = latexTimelineText(child.value ?? "");
          if (text) {
            let end = index;
            while (end + 1 < parent.children.length) {
              let nextIndex = index + 1;
              const separator = parent.children[nextIndex];
              if (separator.type === "text" && !separator.value?.trim()) nextIndex++;
              const next = parent.children[nextIndex];
              const continuation = next && next.type === child.type ? latexTimelineText(next.value ?? "") : null;
              if (!continuation?.startsWith("→")) break;
              text += " " + continuation;
              end = nextIndex;
            }
            const steps = causalChainSteps(text.replace(/^\s*→\s*/, ""));
            if (steps) {
              const plain: MarkdownNode = { type: "text", value: steps.join(" → ") };
              output.push(child.type === "math" ? { type: "paragraph", children: [plain] } : plain);
              index = end;
              continue;
            }
          }
        }
        visit(child);
        output.push(child);
      }
      parent.children = output;
    }
    visit(tree);
  };
}

interface MarkdownNode {
  type: string;
  value?: string;
  children?: MarkdownNode[];
}

/** Allow only explicit line-break tags. Other HTML remains inert markdown data. */
export function remarkAnswerLineBreaks() {
  return (tree: MarkdownNode) => {
    function visit(node: MarkdownNode) {
      if (!node.children) return;
      node.children = node.children.map((child) => {
        if (child.type === "html" && /^<br\s*\/?\s*>$/i.test(child.value?.trim() ?? "")) {
          return { type: "break" };
        }
        visit(child);
        return child;
      });
    }
    visit(tree);
  };
}
