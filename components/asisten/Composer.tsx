"use client";
import DocumentLogo from "@/components/ui/DocumentLogo";
import AiDisclaimer from "@/components/ui/AiDisclaimer";
import { connectorForPrompt } from "@/lib/connectors/intent";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { usePremium } from "@/lib/usePremium";
import { BorderBeam } from "border-beam";
import PromptBar, { type PromptModel, type PromptSource } from "./reactbits/PromptBar";
import { DAHONO_LOGO, FLAGSHIP_PROMPT_COST, FLAGSHIP_STARTING_CREDITS, type DahonoModel } from "@/lib/assistant/dahonoModels";
import SpeechInput from "./SpeechInput";
import AtSign from "kubai-icons-react/icons/at-sign";
import BookOpen from "kubai-icons-react/icons/book-open";
import Brain from "kubai-icons-react/icons/brain";
import ChevronDown from "kubai-icons-react/icons/chevron-down";
import ClipboardList from "kubai-icons-react/icons/clipboard";
import Gem from "kubai-icons-react/icons/gem";
import Layers from "kubai-icons-react/icons/layers";
import Leaf from "kubai-icons-react/icons/leaf";
import Paperclip from "kubai-icons-react/icons/paperclip";
import PhoneCall from "kubai-icons-react/icons/phone-call";
import Send from "kubai-icons-react/icons/send";
import Square from "kubai-icons-react/icons/square";
import Sparkles from "kubai-icons-react/icons/sparkles";
import Terminal from "kubai-icons-react/icons/terminal";
import Check from "kubai-icons-react/icons/circle-check";
import Plus from "kubai-icons-react/icons/circle-plus";
import { Zap } from "lucide-react";
import { apiFetch } from "@/lib/apiClient";
import type { ChatAttachment } from "@/lib/assistant/types";
import {
  NoteCreateWizardPanel,
  type NoteCreatePrefs,
} from "@/components/note/NoteCreateWizard";

/** Batas ukuran file upload (~3MB) — setelah diproses jadi dataUrl. */
const MAX_FILE_BYTES = 3 * 1024 * 1024;
/** Batas panjang dataUrl yang dikirim ke server (matching route). */
const MAX_DATA_URL = 4_400_000;
const ACCEPTED_TYPES =
  "image/*,.pdf,.doc,.docx,.pptx,.xlsx,.csv,.txt,.md,.odt,.rtf";

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Gagal membaca file."));
    reader.readAsDataURL(file);
  });
}

/** Kecilkan gambar lewat canvas (maks dimensi) agar upload ringan & cepat. */
async function downscaleImage(
  dataUrl: string,
  mime: string,
  maxDim: number
): Promise<string> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("Gagal memuat gambar."));
    el.src = dataUrl;
  });
  const { width, height } = img;
  if (width <= maxDim && height <= maxDim) return dataUrl;
  const scale = Math.min(maxDim / width, maxDim / height);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) return dataUrl;
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL(mime === "image/png" ? "image/png" : "image/jpeg", 0.82);
}

export interface MentionOption {
  id: string;
  title: string;
  subject?: string | null;
}

export interface ComposerSendInput {
  connector?: string;
  question: string;
  mentions: string[];
  webSearch?: boolean;
  attachment?: ChatAttachment | null;
  /** Kecepatan jawaban AI yang dipilih user di composer. */
  speedMode?: "fast" | "normal" | "deep";
  /** Model spesifik pilihan user (Model Store) — opsional. */
  model?: string;
  reasoning?: boolean;
  skill?: string | null;
  /** Solve-then-Guide manual (user Pro) — soal akan diverifikasi sandbox dulu. */
  solveThenGuide?: boolean;
}

/** 3 mode kecepatan AI — label & deskripsi untuk UI selector. */
const SPEED_OPTIONS = [
  {
    value: "fast",
    label: "Kilat",
    desc: "Jawaban tercepat — pas untuk sekadar cek cepat",
    icon: Zap,
    active: "bg-amber-500/15 text-amber-600",
    dot: "bg-amber-500",
  },
  {
    value: "normal",
    label: "Seimbang",
    desc: "Cepat & akurat — rekomendasi untuk sehari-hari",
    icon: Leaf,
    active: "bg-emerald-500/15 text-emerald-600",
    dot: "bg-emerald-500",
  },
  {
    value: "deep",
    label: "Mendalam",
    desc: "Kualitas terbaik — jawaban panjang & detail, lebih lama",
    icon: Gem,
    active: "bg-clay-primary/15 text-clay-primary",
    dot: "bg-clay-primary",
  },
] as const;

type SpeedMode = (typeof SPEED_OPTIONS)[number]["value"];

const SPEED_STORAGE_KEY = "eureka_chat_speed_mode";

/**
 * Tombol tool seragam gaya Soft Flat Pastel (prompt-box-refactor):
 * latar lembut, transisi hover/active halus, tinggi konsisten compact/reguler.
 */
function ToolButton({
  active,
  activeClass,
  compact,
  className = "",
  children,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  active?: boolean;
  /** Kelas saat aktif — default soft clay. */
  activeClass?: string;
  compact?: boolean;
}) {
  return (
    <button
      {...rest}
      className={`inline-flex shrink-0 items-center justify-center gap-1 rounded-clay-full font-extrabold transition-all duration-150 ease-out hover:-translate-y-px active:translate-y-0 active:scale-[0.97] ${
        active
          ? activeClass ?? "bg-clay-primary/15 text-clay-primary"
          : "bg-clay-primary/10 text-clay-primary hover:bg-clay-primary/15"
      } ${compact ? "!min-h-[40px] !min-w-[40px] !px-2 text-[11px]" : "!min-h-[38px] !min-w-[38px] !px-3 text-[11px]"} ${className}`}
    >
      {children}
    </button>
  );
}

/**
 * Baris menu "+" — ikon + label + deskripsi, dengan penanda aktif (toggle)
 * bergaya soft-flat (pola Prompt Bar).
 */
function PlusRow({
  icon,
  label,
  desc,
  active,
  onClick,
  silent,
}: {
  icon: React.ReactNode;
  label: string;
  desc: string;
  active?: boolean;
  onClick: () => void;
  silent?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      data-eureka-sound={silent ? "off" : undefined}
      className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors duration-100 ${
        active ? "bg-clay-primary/10" : "hover:bg-clay-beige"
      }`}
    >
      <span
        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${
          active ? "bg-clay-primary/15 text-clay-primary" : "bg-clay-beige text-clay-muted"
        }`}
      >
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[12.5px] font-extrabold text-clay-dark">{label}</span>
        <span className="block truncate text-[10.5px] font-semibold text-clay-muted">{desc}</span>
      </span>
      {active && <Check trigger="parent" size={13} className="shrink-0 text-clay-primary" />}
    </button>
  );
}

/**
 * Perintah cepat chat — muncul di popover saat user mengetik "/".
 * id = teks yang diisi ke composer; diproses exact-match di halaman chat
 * (detectStudyCommand di lib/assistant/studyContext).
 */
const COMMANDS = [
  {
    id: "/kuis",
    desc: "Buat kuis dari percakapan sesi ini",
    icon: ClipboardList,
  },
  {
    id: "/card",
    desc: "Buat flashcards dari percakapan sesi ini",
    icon: Layers,
  },
] as const;

interface ComposerProps {
  userId: string;
  sending: boolean;
  disabled?: boolean;
  placeholder?: string;
  /** Isi awal — dipakai suggestion chips: berubah → teks ikut berubah + fokus. */
  initialValue?: string;
  /**
   * Catatan yang langsung ter-lampirkan saat composer dibuka
   * (mis. tombol "Tanya AI" di halaman note → /chat/[id]?note=xxx).
   */
  initialMentions?: string[];
  /** Mode ringkas: padding & tombol lebih kecil (dipakai halaman /home). */
  compact?: boolean;
  reactBits?: boolean;
  initialMomoMode?: "fast" | "normal" | "deep";
  onMomoModeChange?: (mode: "fast" | "normal" | "deep") => void;
  onModelMenuHeightChange?: (height: number) => void;
  initialModel?: string;
  /**
   * Prompt "buat catatan" yang tertahan — memunculkan wizard F&Q yang
   * menyatu di atas composer (bukan popup). null = tidak tampil.
   */
  noteWizardPrompt?: string | null;
  /** User selesai menjawab wizard → mulai generate dengan prefs ini. */
  onNoteWizardStart?: (prefs: NoteCreatePrefs) => void;
  /** User menutup wizard tanpa jadi generate. */
  onNoteWizardClose?: () => void;
  /** Beta tester: tampilkan tombol mic & panggilan AI. */
  /** User menekan tombol panggilan AI → parent membuka modal. */
  onCall?: () => void;
  // ── Mode "Eureka Multi Agent" ──
  /** Tampilkan pill toggle (user ber-flag & fitur aktif). */
  showMultiAgentToggle?: boolean;
  /** State toggle terkini (indikator iterasi dipakai dari loop state). */
  multiAgentOn?: boolean;
  /** Toggle berubah → parent menyimpan state (per sesi). */
  onMultiAgentToggle?: (on: boolean) => void;
  onSend: (input: ComposerSendInput) => void;
  onStop?: () => void;
}

/**
 * Composer prompt asisten — mendukung mention catatan dengan "@":
 * ketik @ → popover autocomplete → pilih → chip mention muncul di atas.
 */
export default function Composer({
  userId,
  sending,
  disabled = false,
  placeholder,
  initialValue = "",
  initialMentions = [],
  compact = false,
  reactBits = false,
  initialMomoMode = "normal",
  onMomoModeChange,
  onModelMenuHeightChange,
  initialModel,
  noteWizardPrompt = null,
  onNoteWizardStart,
  onNoteWizardClose,
  onCall,
  showMultiAgentToggle = false,
  multiAgentOn = false,
  onMultiAgentToggle,
  onSend,
  onStop,
}: ComposerProps) {
  const router = useRouter();
  const { isPremium, loading: planLoading } = usePremium();
  const [text, setText] = useState("");
  // Catatan yang ter-lampirkan sejak awal (mis. dari tombol "Tanya AI").
  const [mentionIds, setMentionIds] = useState<string[]>(initialMentions);
  const [notes, setNotes] = useState<MentionOption[]>([]);
  const [mentionQuery, setMentionQuery] = useState("");
  const [mentionOpen, setMentionOpen] = useState(false);
  // Popover perintah "/" (kuis, flashcards).
  const [commandQuery, setCommandQuery] = useState("");
  const [commandOpen, setCommandOpen] = useState(false);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [loadingNotes, setLoadingNotes] = useState(false);
  const [attachment, setAttachment] = useState<ChatAttachment | null>(null);
  const [attachError, setAttachError] = useState<string | null>(null);
  const [speedMode, setSpeedMode] = useState<SpeedMode>("normal");
  const [dahono, setDahono] = useState<{ ready: boolean; credits: number | null; models: DahonoModel[] }>({ ready: false, credits: null, models: [] });
  useEffect(() => {
    if (!reactBits || !userId || sending) return;
    const request = new AbortController();
    void apiFetch("/api/assistant/models", { signal: request.signal })
      .then(async response => {
        if (!response.ok) return;
        const data = await response.json();
        if (!request.signal.aborted && data.dahono && Array.isArray(data.dahono.models)) setDahono(data.dahono);
      })
      .catch(() => {});
    return () => request.abort();
  }, [reactBits, userId, sending]);
  const [speedOpen, setSpeedOpen] = useState(false);
  // Model spesifik pilihan user (Model Store) — "" = mode otomatis tier.
  // Menu "+" — semua tool (catatan, web, file, rekam, call, reasoning) di satu tempat.
  const [plusOpen, setPlusOpen] = useState(false);
  // Status premium — model premiumOnly (mis. GPT-6 Astra) dikunci untuk free.
  const [reasoning, setReasoning] = useState(true);
  // Solve-then-Guide manual (task 4.5) — sekali kirim lalu reset.
  const [stgOnce, setStgOnce] = useState(false);
  // Dictation is available to every signed-in account.
  const [transcribing, setTranscribing] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);


  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const commandRef = useRef<HTMLDivElement>(null);
  const speedRef = useRef<HTMLDivElement>(null);
  const plusRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const notesRequestedRef = useRef(false);

  // Muat daftar catatan user untuk autocomplete mention. Dimuat juga saat
  // composer dibuka dengan mention awal (agar judul chip langsung tampil).
  useEffect(() => {
    if (
      (mentionOpen || initialMentions.length > 0) &&
      notes.length === 0 &&
      !loadingNotes &&
      (!reactBits || !notesRequestedRef.current)
    ) {
      notesRequestedRef.current = true;
      setLoadingNotes(true);
      apiFetch(`/api/notes?userId=${encodeURIComponent(userId)}`)
        .then((res) => (res.ok ? res.json() : { notes: [] }))
        .then((data: { notes?: MentionOption[] }) => {
          setNotes(
            (data.notes ?? []).map((n) => ({
              id: n.id,
              title: n.title,
              subject: n.subject ?? null,
            }))
          );
        })
        .catch(() => setNotes([]))
        .finally(() => setLoadingNotes(false));
    }
  }, [mentionOpen, initialMentions.length, notes.length, loadingNotes, userId, reactBits]);

  const filteredNotes = useMemo(() => {
    const q = mentionQuery.toLowerCase().trim();
    const pool = notes.filter((n) => !mentionIds.includes(n.id));
    if (!q) return pool.slice(0, 6);
    return pool
      .filter(
        (n) =>
          n.title.toLowerCase().includes(q) ||
          (n.subject ?? "").toLowerCase().includes(q)
      )
      .slice(0, 6);
  }, [notes, mentionQuery, mentionIds]);

  /** Perintah yang cocok dengan teks setelah "/" (mis. "/ku" → /kuis). */
  const filteredCommands = useMemo(() => {
    const q = commandQuery.toLowerCase().trim();
    if (!q) return COMMANDS;
    return COMMANDS.filter((c) => c.id.toLowerCase().includes(q));
  }, [commandQuery]);

  // Tutup popover saat klik di luar.
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (
        popoverRef.current &&
        !popoverRef.current.contains(e.target as Node) &&
        textareaRef.current &&
        !textareaRef.current.contains(e.target as Node)
      ) {
        setMentionOpen(false);
      }
      if (
        commandRef.current &&
        !commandRef.current.contains(e.target as Node) &&
        textareaRef.current &&
        !textareaRef.current.contains(e.target as Node)
      ) {
        setCommandOpen(false);
      }
      if (speedRef.current && !speedRef.current.contains(e.target as Node)) {
        setSpeedOpen(false);
      }
      if (plusRef.current && !plusRef.current.contains(e.target as Node)) {
        setPlusOpen(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  // Baca pilihan kecepatan & reasoning dari localStorage
  useEffect(() => {
    try {
      const v = localStorage.getItem(SPEED_STORAGE_KEY);
      if (v === "fast" || v === "normal" || v === "deep") {
        setSpeedMode(v);
      }
      const r = localStorage.getItem("eureka_reasoning");
      if (r !== null) setReasoning(r === "true");
    } catch {
      // localStorage tidak tersedia — biarkan default
    }
  }, []);

  // Ukuran textarea menyesuaikan isi (compact default 28px/1 baris, auto grow ke scrollHeight).
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    const minH = compact ? 28 : 28;
    const maxH = compact ? 120 : 180;
    const nextH = Math.max(minH, Math.min(el.scrollHeight, maxH));
    el.style.height = `${nextH}px`;
  }, [text, compact]);

  // Suggestion chip (initialValue berubah) → isi textarea + fokus.
  useEffect(() => {
    if (initialValue && initialValue !== text) {
      setText(initialValue);
      requestAnimationFrame(() => textareaRef.current?.focus());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialValue]);

  const canSend = text.trim().length > 0 && !sending && !disabled;

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (commandOpen) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setSelectedIdx((i) => Math.min(i + 1, filteredCommands.length - 1));
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setSelectedIdx((i) => Math.max(i - 1, 0));
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        if (filteredCommands[selectedIdx]) {
          e.preventDefault();
          pickCommand(filteredCommands[selectedIdx]);
          return;
        }
      }
      if (e.key === "Escape") {
        setCommandOpen(false);
        return;
      }
    }
    if (mentionOpen) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setSelectedIdx((i) => Math.min(i + 1, filteredNotes.length - 1));
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setSelectedIdx((i) => Math.max(i - 1, 0));
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        if (filteredNotes[selectedIdx]) {
          e.preventDefault();
          pickMention(filteredNotes[selectedIdx]);
          return;
        }
      }
      if (e.key === "Escape") {
        setMentionOpen(false);
        return;
      }
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
  };

  const handleChange = (value: string) => {
    setText(value);
    const caret = textareaRef.current?.selectionStart ?? value.length;
    const before = value.slice(0, caret);

    // Deteksi "/" di dekat kursor → popover perintah chat. Hanya bila "/"
    // berada di awal kata (awal input atau setelah spasi) — hindari false
    // positive seperti "5/3" atau "dir/".
    const slashIdx = before.lastIndexOf("/");
    const slashAtWordStart =
      slashIdx !== -1 &&
      slashIdx >= caret - 40 &&
      !/[\s\n]/.test(before.slice(slashIdx + 1)) &&
      (slashIdx === 0 || /\s/.test(before[slashIdx - 1]));
    if (slashAtWordStart) {
      setCommandQuery(before.slice(slashIdx + 1));
      setCommandOpen(true);
      setSelectedIdx(0);
      setMentionOpen(false);
      return;
    }
    setCommandOpen(false);

    // Deteksi "@" di dekat kursor untuk membuka popover mention.
    const atIdx = before.lastIndexOf("@");
    if (atIdx !== -1 && atIdx >= caret - 40) {
      const segment = before.slice(atIdx + 1);
      if (!/[\s\n]/.test(segment)) {
        setMentionQuery(segment);
        setMentionOpen(true);
        setSelectedIdx(0);
        return;
      }
    }
    setMentionOpen(false);
  };

  /** Pilih perintah → isi composer dengan "/kuis" / "/card" + fokus. */
  const pickCommand = (cmd: (typeof COMMANDS)[number]) => {
    setText(cmd.id);
    setCommandOpen(false);
    setCommandQuery("");
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (el) {
        el.focus();
        const pos = el.value.length;
        el.setSelectionRange(pos, pos);
      }
    });
  };

  const pickMention = (note: MentionOption) => {
    // Hapus "@kata" dari teks dan ganti dengan chip mention.
    const el = textareaRef.current;
    const caret = el?.selectionStart ?? text.length;
    const before = text.slice(0, caret);
    const atIdx = before.lastIndexOf("@");
    if (atIdx !== -1) {
      const cleaned = text.slice(0, atIdx) + text.slice(caret);
      setText(cleaned);
      requestAnimationFrame(() => {
        if (el) el.focus();
      });
    }
    setMentionIds((ids) => [...ids, note.id]);
    setMentionOpen(false);
    setMentionQuery("");
  };

  const removeMention = (id: string) => {
    setMentionIds((ids) => ids.filter((m) => m !== id));
  };

  /** Pilih file → gambar dikecilkan via canvas, dokumen dibaca langsung. */
  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // reset agar file yang sama bisa dipilih lagi
    setAttachError(null);
    if (!file) return;
    if (file.size > MAX_FILE_BYTES) {
      setAttachError(`File terlalu besar (maks ${formatBytes(MAX_FILE_BYTES)}).`);
      return;
    }
    try {
      let dataUrl = await readFileAsDataUrl(file);
      if (file.type.startsWith("image/")) {
        dataUrl = await downscaleImage(dataUrl, file.type, 1280);
      }
      if (dataUrl.length > MAX_DATA_URL) {
        setAttachError("File terlalu besar setelah diproses. Coba file lain.");
        return;
      }
      setAttachment({
        filename: file.name,
        mimeType: file.type || "application/octet-stream",
        dataUrl,
      });
    } catch (err) {
      setAttachError(err instanceof Error ? err.message : "Gagal membaca file.");
    }
  };

  const appendTranscript = (transcript: string) => {
    setMicError(null);
    setText(previous => previous + (previous && !/\s$/.test(previous) ? " " : "") + transcript);
    requestAnimationFrame(() => textareaRef.current?.focus());
  };
  const speechInput = <SpeechInput userId={userId} disabled={disabled || sending}
    onText={appendTranscript} onError={setMicError} onBusyChange={setTranscribing} />;

  const submit = () => {
    const question = text.trim();
    if (!question || sending || disabled) return;
    onSend({
      question,
      connector: connectorForPrompt(question),
      mentions: mentionIds,
      attachment: attachment ?? null,
      speedMode,
      reasoning,
      solveThenGuide: stgOnce || undefined,
    } as unknown as ComposerSendInput);
    // Prompt yang sudah terkirim tidak lagi muncul di composer.
    setText("");
    setMentionIds([]);
    setAttachment(null);
    setAttachError(null);
    setStgOnce(false);
    requestAnimationFrame(() => textareaRef.current?.focus());
  };

  if (reactBits) {
    const models: PromptModel[] = [
      { key: "auto", name: "Otomatis", logo: "/logo.png", description: "Eureka memilih model mengikuti effort" },
      ...dahono.models.map(model => {
        const flagshipProOnly = model.tier === "flagship" && !planLoading && !isPremium;
        return {
          key: model.id,
          name: model.name,
          logo: model.logo,
          group: model.tier === "flagship" ? "Flagship" : "Reguler",
          description: `Dahono · ${model.vision ? "Teks + Vision" : "Teks"}`,
          tag: !dahono.ready ? "Belum aktif" : flagshipProOnly ? "Eureka Pro" : model.tier === "flagship" ? `${FLAGSHIP_PROMPT_COST} kredit` : undefined,
          disabled: !dahono.ready || flagshipProOnly || (model.tier === "flagship" && (dahono.credits ?? 0) < FLAGSHIP_PROMPT_COST),
        };
      }),
    ];
    if (!dahono.models.length) models.push({ key: "dahono-unavailable", name: "Dahono", logo: DAHONO_LOGO, tag: "Belum tersedia", disabled: true });
    const sources: PromptSource[] = [
      ...(onCall && !sending ? [{
        key: "momo-call",
        name: "Panggilan Momo atau Lala",
        description: !planLoading && !isPremium ? "Eureka Pro · Panggilan suara & kamera" : "Panggilan suara dan kamera untuk Lala",
        icon: <PhoneCall trigger="parent" size={16} />,
        action: () => isPremium ? onCall() : router.push("/dashboard-v2/pricing"),
      }] : []),
      { key: "file", name: "Foto & file", description: "Pilih dari perangkat", icon: <Paperclip trigger="parent" size={16} />, attach: true },
      ...notes.filter((note) => !mentionIds.includes(note.id)).map((note) => ({ key: `note:${note.id}`, name: note.title, description: note.subject || "Catatan", icon: <BookOpen trigger="parent" size={16} /> })),
    ];
    return (
      <div className="eureka-prompt-wrap">
        {noteWizardPrompt && <div className="eureka-prompt-wizard"><NoteCreateWizardPanel prompt={noteWizardPrompt} onClose={() => onNoteWizardClose?.()} onStart={(prefs) => onNoteWizardStart?.(prefs)} /></div>}
        {(mentionIds.length > 0 || attachment || attachError || micError || transcribing) && <div className="eureka-prompt-chips">
          {mentionIds.map((id) => <span key={id} className="eureka-prompt-chip">@{notes.find((note) => note.id === id)?.title ?? "Catatan"}<button type="button" aria-label="Hapus catatan" onClick={() => removeMention(id)}>×</button></span>)}
          {attachment && <span className="eureka-prompt-chip document-attachment"><DocumentLogo name={attachment.filename} /><span className="truncate">{attachment.filename}</span><button type="button" aria-label="Hapus lampiran" onClick={() => setAttachment(null)}>×</button></span>}
          {transcribing && <span className="eureka-prompt-chip" role="status">Mentranskripsi suara…</span>}
          {(attachError || micError) && <span className="eureka-prompt-error" role="alert">{attachError || micError}<button type="button" aria-label="Tutup pesan" onClick={() => { setAttachError(null); setMicError(null); }}>×</button></span>}
        </div>}
        <input ref={fileInputRef} type="file" accept={ACCEPTED_TYPES} onChange={handleFileChange} className="hidden" data-testid="asisten-file-input" />
        <PromptBar
          onModelMenuHeightChange={onModelMenuHeightChange}
          hasExternalAttachment={Boolean(attachment)}
          value={text} onDraftChange={setText} disabled={disabled} busy={sending} placeholder={placeholder ?? "Tanya Eureka apa saja…"}
          sources={sources} commands={[{ key: "quiz", name: "/kuis", description: "Buat kuis dari percakapan" }, { key: "cards", name: "/card", description: "Buat kartu hafalan" }]}
          models={models} defaultModel={initialModel ?? "auto"} efforts={["Kilat", "Seimbang", "Mendalam"]} defaultEffort={initialMomoMode === "fast" ? "Kilat" : initialMomoMode === "deep" ? "Mendalam" : "Seimbang"}
          modelCreditLabel={isPremium && dahono.credits !== null ? `${dahono.credits}/${FLAGSHIP_STARTING_CREDITS} kredit Flagship` : undefined}
          onEffortChange={(effort) => onMomoModeChange?.(effort === "Kilat" ? "fast" : effort === "Mendalam" ? "deep" : "normal")}
          onSourcesOpen={() => setMentionOpen(true)} onAttach={() => fileInputRef.current?.click()}
          onSourceSelect={(source) => { if (source.key.startsWith("note:")) setMentionIds((ids) => [...new Set([...ids, source.key.slice(5)])]); setMentionOpen(false); }}
          onSend={(rawQuestion, options) => {
            const question = rawQuestion.trim() || (attachment ? (attachment.mimeType.startsWith("image/") ? "Tolong jelaskan isi gambar ini." : "Tolong ringkas dan jelaskan isi dokumen ini.") : "");
            if (!question || disabled || sending) return;
            onSend({ question, connector: options.connector, mentions: mentionIds, attachment: attachment ?? null, model: options.model && !options.model.disabled && options.model.key !== "auto" ? options.model.key : undefined, speedMode: options.effort === "Kilat" ? "fast" : options.effort === "Mendalam" ? "deep" : "normal", reasoning, solveThenGuide: stgOnce || undefined });
            setMentionIds([]); setAttachment(null); setAttachError(null); setStgOnce(false);
          }}
          onStop={onStop} background="rgb(var(--clay-cream))" color="rgb(var(--clay-dark))" menuBackground="rgb(var(--clay-cream))" sparkColor="#a983e8" width={860} radius={18} maxRows={5}
          voiceSlot={speechInput}
        />
        {showMultiAgentToggle && <button type="button" className="eureka-prompt-multi" aria-pressed={isPremium && multiAgentOn} onClick={() => isPremium ? onMultiAgentToggle?.(!multiAgentOn) : router.push("/dashboard-v2/pricing")}>Multi Agent: {!planLoading && !isPremium ? "Pro" : multiAgentOn ? "Aktif" : "Nonaktif"}</button>}
        <AiDisclaimer />
      </div>
    );
  }

  return (
    <div className="sticky bottom-0 z-20 bg-gradient-to-t from-clay-beige via-clay-beige/95 to-transparent px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-3 sm:px-6 sm:pb-4 sm:pt-6">
      <div className="mx-auto max-w-[860px]">
        {/* Chip mention + lampiran file */}
        {(mentionIds.length > 0 || attachment || attachError) && (
          <div className="mb-2 flex flex-wrap items-center gap-1.5">
            {mentionIds.map((id) => {
              const note = notes.find((n) => n.id === id);
              return (
                <span
                  key={id}
                  className="inline-flex items-center gap-1 rounded-clay-full border-2 border-clay-primary/40 bg-clay-primary/10 px-3 py-1 text-[12px] font-extrabold text-clay-primary"
                >
                  <AtSign trigger="parent" size={12} className="shrink-0" />
                  <span className="max-w-[160px] truncate">
                    {note?.title ?? "Catatan"}
                  </span>
                  <button
                    onClick={() => removeMention(id)}
                    className="ml-0.5 text-clay-primary/70 hover:text-red-500"
                    aria-label="Hapus mention"
                  >
                    ×
                  </button>
                </span>
              );
            })}
            {attachment && (
              <span className="document-attachment inline-flex max-w-full items-center gap-2 px-2 py-1 text-[12px] font-semibold">
                <DocumentLogo name={attachment.filename} />
                <span className="truncate">{attachment.filename}</span>
                <span className="shrink-0 text-[10px] font-bold text-clay-muted">
                  {formatBytes(
                    Math.round((attachment.dataUrl.length * 3) / 4)
                  )}
                </span>
                <button
                  onClick={() => setAttachment(null)}
                  className="ml-0.5 shrink-0 text-clay-primary/70 hover:text-red-500"
                  aria-label="Hapus lampiran"
                >
                  ×
                </button>
              </span>
            )}
            {attachError && (
              <span className="inline-flex items-center gap-1 rounded-clay-full border-2 border-red-300 bg-red-50 px-3 py-1 text-[12px] font-extrabold text-red-600">
                {attachError}
                <button
                  onClick={() => setAttachError(null)}
                  className="ml-0.5 text-red-400 hover:text-red-600"
                  aria-label="Tutup error"
                >
                  ×
                </button>
              </span>
            )}
          </div>
        )}

        {/* Area input */}
        <div className="relative">
          {/* Catatan: TIDAK pakai overflow-hidden di kotak ini — kalau dipakai,
              popover kecepatan AI & mention akan terpotong. Clipping sudut
              wizard ditangani sendiri oleh panel wizard. */}
          {/* BorderBeam: garis cahaya beranimai mengelilingi tepi composer.
              overflow dibuka saat popover aktif agar tidak terpotong. */}
          <BorderBeam
            size="md"
            colorVariant="ocean"
            strength={0.7}
            theme="light"
            className="rounded-2xl"
            style={{
              overflow:
                speedOpen || mentionOpen || commandOpen || plusOpen
                  ? "visible"
                  : undefined,
            }}
          >
          <div className="rounded-2xl border border-gray-200/80 bg-white shadow-[0_4px_20px_rgba(0,0,0,0.03)] transition-all duration-75 focus-within:border-clay-primary/40 focus-within:shadow-[0_6px_24px_rgba(0,0,0,0.05)] dark:border-clay-borderLight/40 dark:bg-clay-cream">
            {/* Wizard F&Q menyatu DI DALAM kotak composer — memanjang ke atas
                saat muncul, menyusut kembali setelah submit (posisi normal). */}
            <AnimatePresence initial={false}>
              {noteWizardPrompt && (
                <motion.div
                  key="note-wizard"
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: "auto", opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.35, ease: [0.32, 0.72, 0, 1] }}
                  className="overflow-hidden rounded-t-clay-md"
                >
                  <NoteCreateWizardPanel
                    prompt={noteWizardPrompt}
                    onClose={() => onNoteWizardClose?.()}
                    onStart={(prefs) => onNoteWizardStart?.(prefs)}
                  />
                </motion.div>
              )}
            </AnimatePresence>

            <div className={compact ? "px-3 py-2" : "px-4 py-2.5"}>
              <textarea
                ref={textareaRef}
                value={text}
                onChange={(e) => handleChange(e.target.value)}
                onKeyDown={handleKeyDown}
                disabled={disabled}
                rows={1}
                placeholder={placeholder ?? "Tanya apa saja… ketik @ untuk melampirkan catatanmu"}
                className={`w-full resize-none bg-transparent font-semibold leading-normal text-clay-dark outline-none placeholder:text-clay-muted disabled:opacity-60 transition-[height] duration-75 ease-out ${
                  compact ? "max-h-[120px] text-[14.5px] min-h-[26px]" : "max-h-[180px] text-[15px] min-h-[28px]"
                }`}
                data-testid="asisten-composer"
              />
              <div className="mt-1 flex min-w-0 items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
                  {/* ── Tombol "+" — semua tool dalam satu menu (pola Prompt Bar) ──
                      Popover di-anchor ke tepi atas KARTU (bukan tombol) agar
                      muncul DI ATAS prompt box, tidak menimpanya. */}
                  <div className="shrink-0" ref={plusRef}>
                    <button
                      type="button"
                      onClick={() => setPlusOpen((v) => !v)}
                      aria-expanded={plusOpen}
                      aria-label="Tambah alat & lampiran"
                      title="Alat: catatan, web, file, rekam, reasoning"
                      className={`flex items-center justify-center rounded-clay-full font-extrabold transition-all duration-150 ease-out active:scale-[0.94] ${
                        plusOpen
                          ? "bg-clay-primary/15 text-clay-primary"
                          : "bg-clay-primary/10 text-clay-primary hover:bg-clay-primary/15"
                      } ${compact ? "!min-h-[40px] !min-w-[40px]" : "!min-h-[38px] !min-w-[38px]"}`}
                    >
                      <Plus trigger="parent"
                        size={compact ? 15 : 17}
                        strokeWidth={2.4}
                        className={`transition-transform duration-200 ${plusOpen ? "rotate-45" : ""}`}
                      />
                    </button>

                    <AnimatePresence>
                      {plusOpen && (
                        <motion.div
                          initial={{ opacity: 0, y: 8, scale: 0.97 }}
                          animate={{ opacity: 1, y: 0, scale: 1 }}
                          exit={{ opacity: 0, y: 8, scale: 0.97 }}
                          transition={{ duration: 0.15 }}
                          className="absolute bottom-full left-2 z-40 mb-2 max-h-[60dvh] w-64 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-clay-md border-2 border-clay-borderLight bg-clay-cream p-1.5 shadow-clay-lg"
                        >
                          {/* Lampirkan catatan */}
                          <PlusRow
                            icon={<AtSign trigger="parent" size={15} />}
                            label="Lampirkan catatan"
                            desc="Ketik @ untuk memilih catatanmu"
                            onClick={() => {
                              setPlusOpen(false);
                              const el = textareaRef.current;
                              const caret = el?.selectionStart ?? text.length;
                              const before = text.slice(0, caret);
                              if (before.endsWith("@") || /\s$/.test(before) || before === "") {
                                setText((t) => t + "@");
                                setMentionQuery("");
                                setMentionOpen(true);
                                requestAnimationFrame(() => {
                                  if (el) {
                                    el.focus();
                                    const pos = el.value.length;
                                    el.setSelectionRange(pos, pos);
                                  }
                                });
                              }
                            }}
                          />
                          {/* Upload file */}
                          <PlusRow
                            icon={<Paperclip trigger="parent" size={15} />}
                            label="Lampirkan file"
                            desc="PDF, Word, PPT, gambar…"
                            onClick={() => {
                              setPlusOpen(false);
                              fileInputRef.current?.click();
                            }}
                          />
                          {/* Mode Eureka Multi Agent (toggle loop) */}
                          {showMultiAgentToggle && (
                            <PlusRow
                              icon={<Sparkles trigger="parent" size={15} />}
                              label="Eureka Multi Agent"
                              desc={multiAgentOn ? "Mode loop tutoring aktif — klik untuk matikan" : "Aktifkan loop tutoring & artifact canvas"}
                              active={multiAgentOn}
                              onClick={() => {
                                onMultiAgentToggle?.(!multiAgentOn);
                              }}
                            />
                          )}
                          {/* Reasoning — toggle */}
                          <PlusRow
                            icon={<Brain trigger="parent" size={15} />}
                            label="Reasoning"
                            desc={reasoning ? "Model thinking aktif" : "Model biasa — lebih cepat"}
                            active={reasoning}
                            onClick={() => {
                              const v = !reasoning;
                              setReasoning(v);
                              try {
                                localStorage.setItem("eureka_reasoning", String(v));
                              } catch {}
                            }}
                          />
                          {onCall && (
                            <PlusRow
                              icon={<PhoneCall trigger="parent" size={15} />}
                              label="Panggilan Momo atau Lala"
                              desc="Tanya jawab suara langsung"
                              silent
                              onClick={() => {
                                setPlusOpen(false);
                                onCall();
                              }}
                            />
                          )}
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>

                  {speechInput}
                  {transcribing && <span role="status" className="text-xs">Mentranskripsi suara…</span>}
                  {micError && (
                    <span className="inline-flex min-w-0 items-center gap-1 rounded-clay-full border border-red-200 bg-red-50 px-2 py-1 text-[11px] font-bold text-red-600">
                      <span className="truncate">{micError}</span>
                      <button
                        onClick={() => setMicError(null)}
                        className="shrink-0 text-red-400 hover:text-red-600"
                        aria-label="Tutup error mic"
                      >
                        ×
                      </button>
                    </span>
                  )}

                  {/* Input file tersembunyi — dipicu dari menu "+". */}
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept={ACCEPTED_TYPES}
                    onChange={handleFileChange}
                    className="hidden"
                    data-testid="asisten-file-input"
                  />

                  {!compact && (
                    <span className="hidden whitespace-nowrap text-[11px] font-semibold text-clay-muted/70 lg:inline">
                      Enter kirim · Shift+Enter baris baru · / perintah
                    </span>
                  )}
                </div>
              <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
                {/* Pilihan kecepatan/model AI — di samping kiri tombol kirim.
                    Popover di-anchor ke tepi atas KARTU (lihat wrapper speedRef). */}
                <div ref={speedRef}>
                  {(() => {
                    const cur = SPEED_OPTIONS.find((o) => o.value === speedMode) ?? SPEED_OPTIONS[1];
                    return (
                      <button
                        onClick={() => setSpeedOpen((o) => !o)}
                        aria-label={`Effort: ${cur.label}`}
                        aria-pressed={speedOpen}
                        title={`Effort: ${cur.label} — ${cur.desc}`}
                        className={`flex items-center justify-center gap-1 rounded-clay-full font-extrabold transition-all duration-75 hover:-translate-y-0.5 ${
                          "border-2 border-clay-borderLight bg-clay-cream text-clay-muted hover:text-clay-dark"
                        } ${
                          compact ? "!min-h-[40px] !px-2.5 text-[11px]" : "!min-h-[38px] !px-2.5 text-[11px]"
                        }`}
                      >
                        {(
                          <>
                            {/* Dot status tier kecil — warna tetap jadi penanda
                                ringan, tombol utama tetap netral (task 5.1). */}
                            <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${cur.dot}`} />
                            <span className="hidden whitespace-nowrap leading-none sm:inline">{cur.label}</span>
                          </>
                        )}
                        <ChevronDown trigger="parent" size={10} />
                      </button>
                    );
                  })()}

                  {/* Popover: 3 pilihan effort */}
                  <AnimatePresence>
                    {speedOpen && (
                      <motion.div
                        initial={{ opacity: 0, y: -8, scale: 0.97 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: -8, scale: 0.97 }}
                        transition={{ duration: 0.15 }}
                        className="absolute bottom-full right-2 z-40 mb-2 max-h-[60dvh] w-64 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-clay-md border-2 border-clay-borderLight bg-clay-cream p-1 shadow-clay-lg"
                      >
                        {SPEED_OPTIONS.map((o) => {
                          const active = speedMode === o.value;
                          return (
                            <button
                              key={o.value}
                              onClick={() => {
                                setSpeedMode(o.value);
                                // Simpan effort untuk percakapan berikutnya.
                                setSpeedOpen(false);
                                try {
                                  localStorage.setItem(SPEED_STORAGE_KEY, o.value);
                                } catch {
                                  // abaikan
                                }
                              }}
                              className={`flex w-full items-center gap-2 rounded-clay-md px-2.5 py-2 text-left transition-colors ${
                                active ? "bg-clay-primary/10" : "hover:bg-clay-beige"
                              }`}
                            >
                              <span
                                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${o.active}`}
                              >
                                <o.icon size={12} />
                              </span>
                              <span
                                className={`flex-1 text-[12.5px] font-extrabold ${
                                  active ? "text-clay-primary" : "text-clay-dark"
                                }`}
                              >
                                {o.label}
                              </span>
                              {active && (
                                <Check trigger="parent" size={13} className="shrink-0 text-clay-primary" />
                              )}
                            </button>
                          );
                        })}

                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>

                {sending ? (
                  <button
                    onClick={onStop}
                    className={`inline-flex shrink-0 items-center justify-center gap-1 rounded-clay-full bg-clay-primary/15 font-extrabold text-clay-primary transition-all duration-150 ease-out hover:bg-clay-primary/20 active:scale-[0.97] ${compact ? "!min-h-[40px] !px-3.5 text-[11px]" : "!min-h-[38px] !px-4 text-[11px]"}`}
                    aria-label="Hentikan"
                    data-testid="asisten-stop"
                  >
                    <Square trigger="parent" size={compact ? 13 : 15} className="fill-current" />
                    {!compact && <span className="whitespace-nowrap leading-none">Stop</span>}
                  </button>
                ) : (
                  <button
                    onClick={submit}
                    disabled={!canSend}
                    className={`inline-flex shrink-0 items-center justify-center rounded-clay-full bg-clay-primary font-extrabold text-white shadow-[0_2px_10px_rgb(var(--clay-primary)/0.35)] transition-all duration-150 ease-out hover:-translate-y-px hover:brightness-105 active:translate-y-0 active:scale-[0.97] disabled:pointer-events-none disabled:opacity-50 ${
                      compact
                        ? "!min-h-[40px] !min-w-[40px] !px-2.5"
                        : "!min-h-[38px] !min-w-[38px] !px-4"
                    }`}
                    aria-label="Kirim"
                    data-testid="asisten-send"
                  >
                    <Send trigger="parent" size={compact ? 14 : 16} />
                  </button>
                )}
              </div>
              </div>
            </div>
          </div>
          </BorderBeam>

          {/* Popover perintah "/" — kuis, flashcards */}
          <AnimatePresence>
            {commandOpen && (
              <motion.div
                ref={commandRef}
                initial={{ opacity: 0, y: -8, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -8, scale: 0.97 }}
                transition={{ duration: 0.15 }}
                className="absolute bottom-full left-2 z-30 mb-2 max-h-[60dvh] w-full max-w-md overflow-hidden rounded-clay-md border-2 border-clay-borderLight bg-clay-cream shadow-clay-lg"
              >
                <div className="flex items-center gap-2 border-b-2 border-clay-borderLight px-3.5 py-2.5 text-xs font-extrabold text-clay-muted">
                  <Terminal trigger="parent" size={14} className="text-clay-primary" />
                  Perintah chat — pilih lalu tekan Enter
                </div>
                <div className="max-h-[min(14rem,45dvh)] overflow-y-auto p-1.5">
                  {filteredCommands.length === 0 && (
                    <p className="px-3 py-3 text-xs font-bold text-clay-muted">
                      Tidak ada perintah cocok.
                    </p>
                  )}
                  {filteredCommands.map((cmd, i) => (
                    <button
                      key={cmd.id}
                      onMouseEnter={() => setSelectedIdx(i)}
                      onClick={() => pickCommand(cmd)}
                      className={`flex w-full items-center gap-2.5 rounded-clay-md px-3 py-2.5 text-left transition-colors ${
                        i === selectedIdx ? "bg-clay-primary/10" : ""
                      }`}
                    >
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-clay-beige">
                        <cmd.icon size={13} className="text-clay-primary" />
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-[13.5px] font-extrabold text-clay-dark">
                          {cmd.id}
                        </span>
                        <span className="block text-[11px] font-bold text-clay-muted">
                          {cmd.desc}
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Popover mention */}
          <AnimatePresence>
            {mentionOpen && (
              <motion.div
                ref={popoverRef}
                initial={{ opacity: 0, y: -8, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -8, scale: 0.97 }}
                transition={{ duration: 0.15 }}
                className="absolute bottom-full left-2 z-30 mb-2 max-h-[60dvh] w-full max-w-md overflow-hidden rounded-clay-md border-2 border-clay-borderLight bg-clay-cream shadow-clay-lg"
              >
                <div className="flex items-center gap-2 border-b-2 border-clay-borderLight px-3.5 py-2.5 text-xs font-extrabold text-clay-muted">
                  <BookOpen trigger="parent" size={14} className="text-clay-primary" />
                  Lampirkan catatan{mentionQuery ? ` — "…${mentionQuery}"` : ""}
                </div>
                <div className="max-h-[min(14rem,45dvh)] overflow-y-auto p-1.5">
                  {loadingNotes && (
                    <p className="px-3 py-3 text-xs font-bold text-clay-muted">
                      Memuat catatan…
                    </p>
                  )}
                  {!loadingNotes && filteredNotes.length === 0 && (
                    <p className="px-3 py-3 text-xs font-bold text-clay-muted">
                      Tidak ada catatan cocok.
                    </p>
                  )}
                  {filteredNotes.map((note, i) => (
                    <button
                      key={note.id}
                      onMouseEnter={() => setSelectedIdx(i)}
                      onClick={() => pickMention(note)}
                      className={`flex w-full items-center gap-2.5 rounded-clay-md px-3 py-2.5 text-left transition-colors ${
                        i === selectedIdx ? "bg-clay-primary/10" : ""
                      }`}
                    >
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-clay-beige">
                        <AtSign trigger="parent" size={13} className="text-clay-primary" />
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-[13.5px] font-extrabold text-clay-dark">
                          {note.title}
                        </span>
                        {note.subject && (
                          <span className="block text-[11px] font-bold text-clay-muted">
                            {note.subject}
                          </span>
                        )}
                      </span>
                    </button>
                  ))}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
        <AiDisclaimer />
      </div>

    </div>
  );
}
