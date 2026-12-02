import { Extension } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { HighlightEntry } from "@/lib/highlights-store";

interface TextRun {
  text: string;
  from: number;
}

function normalizeWithMap(raw: string): { norm: string; map: number[] } {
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

// Marks can split text nodes without splitting the visible quote. Never span an
// embedded atom, hard break, paragraph, or table cell with a text-only anchor.
export function textRuns(doc: PMNode): TextRun[] {
  const runs: TextRun[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return;
    let run: TextRun | undefined;
    node.forEach((child, offset) => {
      if (!child.isText) {
        run = undefined;
        return;
      }
      if (!run) {
        run = { text: "", from: pos + 1 + offset };
        runs.push(run);
      }
      run.text += child.text;
    });
    return false;
  });
  return runs;
}

/**
 * Cari satu posisi unik dari kutipan di dalam dokumen.
 * 1) Coba cocok persis (case-sensitive) dulu.
 * 2) Jika tidak ada, coba cocok whitespace-normalized case-insensitive
 *    (bermanfaat untuk stabilo AI dari teks markdown).
 * Mengembalikan null bila tidak ditemukan ATAU ditemukan lebih dari 1 kali (ambigu).
 */
export function locateUnique(
  runs: TextRun[],
  quote: string
): { from: number; to: number; ambiguous: boolean } | null {
  const trimmed = quote.trim();
  if (!trimmed) return null;

  let exactMatch: { from: number; to: number } | null = null;
  let exactCount = 0;
  for (const run of runs) {
    let at = run.text.indexOf(trimmed);
    while (at >= 0) {
      exactCount++;
      if (exactCount > 1) return { from: 0, to: 0, ambiguous: true };
      exactMatch = { from: run.from + at, to: run.from + at + trimmed.length };
      at = run.text.indexOf(trimmed, at + 1);
    }
  }
  if (exactMatch) return { ...exactMatch, ambiguous: false };

  const needle = trimmed.replace(/\s+/g, " ").toLowerCase();
  if (!needle) return null;

  let fuzzyMatch: { from: number; to: number } | null = null;
  let fuzzyCount = 0;
  for (const run of runs) {
    const { norm, map } = normalizeWithMap(run.text);
    if (!norm) continue;
    let at = norm.indexOf(needle);
    while (at >= 0) {
      fuzzyCount++;
      if (fuzzyCount > 1) return { from: 0, to: 0, ambiguous: true };
      const startOffset = map[at];
      const endOffset = map[at + needle.length - 1] + 1;
      fuzzyMatch = { from: run.from + startOffset, to: run.from + endOffset };
      at = norm.indexOf(needle, at + 1);
    }
  }
  return fuzzyMatch ? { ...fuzzyMatch, ambiguous: false } : null;
}

/** Cari semua posisi yang cocok untuk merender stabilo tersimpan (termasuk saat ada kata berulang). */
function locateStored(
  runs: TextRun[],
  quote: string
): { from: number; to: number }[] {
  const unique = locateUnique(runs, quote);
  if (unique && !unique.ambiguous) return [{ from: unique.from, to: unique.to }];
  if (!unique) return [];

  // Jika tersimpan sebelumnya (mis. stabilo AI) muncul lebih dari 1x, sorot kemunculan pertama agar konsisten.
  const trimmed = quote.trim();
  for (const run of runs) {
    const at = run.text.indexOf(trimmed);
    if (at >= 0) return [{ from: run.from + at, to: run.from + at + trimmed.length }];
  }
  const needle = trimmed.replace(/\s+/g, " ").toLowerCase();
  for (const run of runs) {
    const { norm, map } = normalizeWithMap(run.text);
    const at = norm.indexOf(needle);
    if (at >= 0) {
      return [{ from: run.from + map[at], to: run.from + map[at + needle.length - 1] + 1 }];
    }
  }
  return [];
}

export type HighlightSelectionCheck =
  | { ok: true; quote: string }
  | { ok: false; reason: string };

export function checkHighlightSelection(
  doc: PMNode,
  from: number,
  to: number
): HighlightSelectionCheck {
  if (to <= from) return { ok: false, reason: "Pilih teks terlebih dahulu." };
  const text = doc.textBetween(from, to, "\n", "\uFFFC");
  const quote = text.trim();
  if (!quote) return { ok: false, reason: "Pilih teks terlebih dahulu." };
  if (quote.length > 500) {
    return { ok: false, reason: "Pilih maksimal 500 karakter untuk stabilo." };
  }
  if (quote.includes("\n") || quote.includes("\uFFFC")) {
    return {
      ok: false,
      reason: "Pilih teks di dalam satu paragraf (tanpa rumus/jeda baris) untuk stabilo.",
    };
  }
  const runs = textRuns(doc);
  const found = locateUnique(runs, quote);
  if (!found) {
    return {
      ok: false,
      reason: "Pilih teks yang utuh di dalam satu paragraf untuk stabilo.",
    };
  }
  if (found.ambiguous) {
    return {
      ok: false,
      reason: "Teks ini muncul lebih dari sekali di bab ini. Pilih frasa sedikit lebih panjang agar stabilo tepat sasaran.",
    };
  }
  const leadTrim = text.indexOf(quote);
  if (found.from !== from + leadTrim || found.to > to) {
    return {
      ok: false,
      reason: "Teks pilihan tidak dapat ditautkan secara pasti. Coba pilih frasa sedikit lebih panjang.",
    };
  }
  return { ok: true, quote };
}

export function canAnchor(doc: PMNode, from: number, to: number): boolean {
  return checkHighlightSelection(doc, from, to).ok;
}

export function findOverlappingHighlights(
  doc: PMNode,
  from: number,
  to: number,
  entries: HighlightEntry[]
): HighlightEntry[] {
  if (!entries.length || to <= from) return [];
  const runs = textRuns(doc);
  return entries.filter((entry) =>
    locateStored(runs, entry.text).some((r) => r.to > from && r.from < to)
  );
}

export function findHighlightRange(
  doc: PMNode,
  quote: string
): { from: number; to: number } | null {
  const found = locateStored(textRuns(doc), quote);
  return found[0] ?? null;
}

export function classifyHighlights(
  doc: PMNode,
  entries: HighlightEntry[]
): { anchoredIds: Set<string>; orphanIds: Set<string> } {
  const runs = textRuns(doc);
  const anchoredIds = new Set<string>();
  const orphanIds = new Set<string>();
  for (const entry of entries) {
    if (locateStored(runs, entry.text).length > 0) anchoredIds.add(entry.id);
    else orphanIds.add(entry.id);
  }
  return { anchoredIds, orphanIds };
}

export interface HighlightPluginMeta {
  entries: HighlightEntry[];
  animatingIds?: Set<string>;
}

interface HighlightState {
  entries: HighlightEntry[];
  animatingIds: Set<string>;
  decorations: DecorationSet;
}

export const highlightsKey = new PluginKey<HighlightState>("noteHighlights");

export const NoteHighlights = Extension.create({
  name: "noteHighlights",
  addProseMirrorPlugins: () => [
    new Plugin<HighlightState>({
      key: highlightsKey,
      state: {
        init: () => ({
          entries: [],
          animatingIds: new Set<string>(),
          decorations: DecorationSet.empty,
        }),
        apply(tr, prev) {
          const meta = tr.getMeta(highlightsKey) as
            | HighlightPluginMeta
            | HighlightEntry[]
            | undefined;
          if (!meta && !tr.docChanged) return prev;
          const entries = Array.isArray(meta)
            ? meta
            : meta?.entries ?? prev.entries;
          const animatingIds = Array.isArray(meta)
            ? new Set<string>()
            : meta?.animatingIds ?? prev.animatingIds;
          if (!entries.length) {
            return {
              entries,
              animatingIds: new Set<string>(),
              decorations: DecorationSet.empty,
            };
          }
          const runs = textRuns(tr.doc);
          const decorations = entries.flatMap((entry) =>
            locateStored(runs, entry.text).map((range) =>
              Decoration.inline(range.from, range.to, {
                class: `note-stabilo-${entry.color}${animatingIds.has(entry.id) ? " hl-ai-adding" : ""}`,
                "data-hl-id": entry.id,
              })
            )
          );
          return {
            entries,
            animatingIds,
            decorations: DecorationSet.create(tr.doc, decorations),
          };
        },
      },
      props: {
        decorations: (state) => highlightsKey.getState(state)?.decorations,
      },
    }),
  ],
});
