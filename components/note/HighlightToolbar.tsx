"use client";

import { useEffect, useRef, useState } from "react";
import { apiFetch } from "@/lib/apiClient";
import { Eraser, Highlighter } from "lucide-react";
import { getUserId } from "@/lib/identity";
import type { HighlightColor, HighlightEntry } from "@/lib/highlights-store";

const COLORS: { key: HighlightColor; label: string; swatch: string }[] = [
  { key: "yellow", label: "Kuning", swatch: "#FDE047" },
  { key: "pink", label: "Pink", swatch: "#F472B6" },
  { key: "blue", label: "Biru", swatch: "#93C5FD" },
];

const MAX_HIGHLIGHT_LENGTH = 500;

interface ToolbarState {
  x: number;
  y: number;
  bottom: number;
  chapterId: number;
  text: string;
  highlightId?: string;
}

function resolveChapterId(node: Node | null): number | null {
  if (!node) return null;
  const el =
    node.nodeType === Node.TEXT_NODE ? node.parentElement : (node as Element | null);
  const chapterEl = el?.closest?.('[data-chapter-id], [id^="chapter-"]') as HTMLElement | null;
  if (!chapterEl) return null;
  const raw = chapterEl.dataset.chapterId ?? chapterEl.id.replace("chapter-", "");
  const id = Number(raw);
  return Number.isFinite(id) ? id : null;
}

function findEnclosingHighlightId(node: Node | null): string | undefined {
  if (!node) return undefined;
  const el =
    node.nodeType === Node.TEXT_NODE ? node.parentElement : (node as Element | null);
  const mark = el?.closest?.("mark[data-hl-id], .hl-yellow, .hl-pink, .hl-blue") as HTMLElement | null;
  return mark?.dataset.hlId || undefined;
}

function normalizeQuote(value: string): string {
  return value.replace(/\s+/g, " ").trim().toLowerCase();
}

/**
 * Toolbar mengambang stabilo untuk tampilan catatan V1.
 * Tidak pernah memutasi DOM React secara langsung — semua highlight dirender
 * ulang secara deterministik melalui state React (`onSaved`).
 */
export default function HighlightToolbar({
  noteId,
  highlights = [],
  notify,
  onSaved,
}: {
  noteId: string;
  highlights?: HighlightEntry[];
  notify?: (msg: string) => void;
  onSaved?: () => void;
}) {
  const [state, setState] = useState<ToolbarState | null>(null);
  const [busy, setBusy] = useState(false);
  const toolbarRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleSelection = (event: Event) => {
      const target = event.target as Node | null;
      // Jangan timpa atau tutup toolbar saat pengguna mengklik tombol di dalamnya.
      if (target && toolbarRef.current?.contains(target)) return;

      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
        setState(null);
        return;
      }

      const rawText = sel.toString().replace(/\s+/g, " ").trim();
      if (!rawText) {
        setState(null);
        return;
      }

      const anchorEl =
        sel.anchorNode?.nodeType === Node.TEXT_NODE
          ? sel.anchorNode.parentElement
          : (sel.anchorNode as Element | null);
      if (anchorEl?.closest?.("input, textarea, [contenteditable='true'], button, [data-highlight-toolbar]")) {
        setState(null);
        return;
      }

      const anchorChapter = resolveChapterId(sel.anchorNode);
      const focusChapter = resolveChapterId(sel.focusNode);
      if (anchorChapter == null || anchorChapter !== focusChapter) {
        setState(null);
        return;
      }

      const rect = sel.getRangeAt(0).getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) {
        setState(null);
        return;
      }

      const highlightId =
        findEnclosingHighlightId(sel.anchorNode) ??
        findEnclosingHighlightId(sel.focusNode);

      setState({
        x: rect.left + rect.width / 2,
        y: rect.top,
        bottom: rect.bottom,
        chapterId: anchorChapter,
        text: rawText,
        highlightId,
      });
    };

    document.addEventListener("mouseup", handleSelection);
    document.addEventListener("touchend", handleSelection);
    return () => {
      document.removeEventListener("mouseup", handleSelection);
      document.removeEventListener("touchend", handleSelection);
    };
  }, []);

  useEffect(() => {
    if (!state) return;
    const onScroll = () => setState(null);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        window.getSelection()?.removeAllRanges();
        setState(null);
      }
    };
    document.addEventListener("scroll", onScroll, { passive: true, capture: true });
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("scroll", onScroll, { capture: true });
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [state]);

  const clear = () => {
    window.getSelection()?.removeAllRanges();
    setState(null);
  };

  const apply = async (color: HighlightColor) => {
    if (!state || busy) return;
    if (state.text.length > MAX_HIGHLIGHT_LENGTH) {
      notify?.(`Pilih teks maksimal ${MAX_HIGHLIGHT_LENGTH} karakter untuk stabilo.`);
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch(`/api/notes/${encodeURIComponent(noteId)}/highlights`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chapterId: state.chapterId,
          text: state.text,
          color,
          userId: getUserId(),
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        notify?.(data?.error ?? "Gagal menyimpan stabilo.");
        return;
      }
      onSaved?.();
      notify?.(`Diberi stabilo ${COLORS.find((c) => c.key === color)?.label}.`);
      clear();
    } catch {
      notify?.("Gagal menyimpan stabilo. Periksa koneksimu.");
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!state || busy) return;
    setBusy(true);
    try {
      let targetId = state.highlightId;
      if (!targetId) {
        const needle = normalizeQuote(state.text);
        const chapterPool =
          highlights.length > 0
            ? highlights.filter((h) => h.chapterId === state.chapterId)
            : await apiFetch(
                `/api/notes/${encodeURIComponent(noteId)}/highlights?chapterId=${state.chapterId}`
              )
                .then((r) => (r.ok ? r.json() : { highlights: [] }))
                .then((d) => (d.highlights ?? []) as HighlightEntry[]);

        const exact = chapterPool.find((h) => normalizeQuote(h.text) === needle);
        const overlapping =
          exact ??
          chapterPool.find((h) => {
            const norm = normalizeQuote(h.text);
            return norm.includes(needle) || needle.includes(norm);
          });
        targetId = overlapping?.id;
      }

      if (!targetId) {
        notify?.("Tidak ada stabilo yang cocok pada teks terpilih.");
        clear();
        return;
      }

      const res = await apiFetch(
        `/api/notes/${encodeURIComponent(noteId)}/highlights?id=${encodeURIComponent(targetId)}`,
        { method: "DELETE" }
      );
      if (!res.ok) {
        notify?.("Gagal menghapus stabilo.");
        return;
      }
      onSaved?.();
      notify?.("Stabilo dihapus.");
      clear();
    } catch {
      notify?.("Gagal menghapus stabilo. Periksa koneksimu.");
    } finally {
      setBusy(false);
    }
  };

  if (!state) return null;

  const toolbarHeight = 56;
  const padding = 8;
  const showBelow = state.y - toolbarHeight - padding < 0;
  const top = showBelow ? state.bottom + padding : state.y - toolbarHeight - padding;

  const viewportWidth = typeof window !== "undefined" ? window.innerWidth : 1024;
  const toolbarWidth = 250;
  let left = state.x;
  if (left - toolbarWidth / 2 < padding) {
    left = toolbarWidth / 2 + padding;
  } else if (left + toolbarWidth / 2 > viewportWidth - padding) {
    left = viewportWidth - toolbarWidth / 2 - padding;
  }

  return (
    <div
      ref={toolbarRef}
      data-highlight-toolbar
      onMouseDown={(event) => event.preventDefault()}
      className="fixed z-[70]"
      style={{ left, top, transform: "translateX(-50%)" }}
    >
      <div className="flex flex-wrap items-center gap-1.5 rounded-clay-full border-3 border-clay-borderLight bg-clay-cream p-1.5 shadow-clay-lg sm:gap-1 sm:p-1 max-w-[calc(100vw-16px)]">
        <span className="pl-2 pr-1 text-clay-muted sm:pl-2 sm:pr-1">
          <Highlighter className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
        </span>
        {COLORS.map((c) => (
          <button
            key={c.key}
            type="button"
            disabled={busy}
            onClick={() => void apply(c.key)}
            title={`Stabilo ${c.label}`}
            aria-label={`Stabilo ${c.label}`}
            className="min-h-[44px] min-w-[44px] rounded-full border-2 border-clay-shadow/30 transition-transform duration-75 hover:scale-110 active:scale-95 disabled:opacity-50 sm:min-h-[32px] sm:min-w-[32px] touch-manipulation"
            style={{ backgroundColor: c.swatch }}
          />
        ))}
        <button
          type="button"
          disabled={busy}
          onClick={() => void remove()}
          title="Hapus stabilo"
          aria-label="Hapus stabilo"
          className="btn-clay-ghost !min-h-[44px] !min-w-[44px] !rounded-clay-full !px-3 disabled:opacity-50 sm:!min-h-[32px] sm:!min-w-[32px] sm:!px-2.5 touch-manipulation"
        >
          <Eraser className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
        </button>
      </div>
    </div>
  );
}
