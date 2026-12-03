"use client";

import "./study-production.css";
import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  ArrowUp,
  BarChart3,
  BookOpen,
  CornerDownRight,
  FileText,
  Film,
  Headphones,
  Image as ImageIcon,
  Layers,
  ListChecks,
  Network,
  Paperclip,
  Plus,
  Presentation,
  Sparkles,
  Timer,
  Upload,
  Video,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import StudyTarget from "./StudyTarget";
import { studyGoalPrompt } from "@/lib/study-goal";
import DocumentLogo from "@/components/ui/DocumentLogo";
import AiDisclaimer from "@/components/ui/AiDisclaimer";

import { useDashboardNotes } from "@/components/dashboard/useDashboardNotes";
import { openStudyChat } from "@/lib/study-chat-pending";
import {
  defaultStudyPromptForAttachment,
  prepareStudyAttachment,
  STUDY_ACCEPT_ALL,
  STUDY_ACCEPT_FILES,
  STUDY_ACCEPT_IMAGES,
  STUDY_ACCEPT_VIDEO,
  type StudyAttachment,
  type StudyFocusMode,
} from "@/lib/assistant/prepareStudyAttachment";
import { getUserId } from "@/lib/identity";
import { usePremium } from "@/lib/usePremium";
import { ProLockedCard } from "@/components/ProGate";

const STARTER_CARDS = [
  {
    title: "Pelajari topik baru",
    prompt: "Jelaskan secara mendalam dan terstruktur konsep ",
    focus: "understand" as StudyFocusMode,
  },
  {
    title: "Buat materi atau mind map",
    prompt: "Buatkan mind map interaktif dan ringkasan lengkap tentang ",
    focus: "understand" as StudyFocusMode,
  },
  {
    title: "Bedah soal & verifikasi",
    prompt: "Bantu bedah soal berikut langkah demi langkah beserta verifikasinya: ",
    focus: "solve" as StudyFocusMode,
  },
] as const;

const STUDIO_TILES = [
  { id: "audio", label: "Audio Overview", icon: Headphones, tone: "indigo", prompt: "Jelaskan secara santai seperti podcast tentang ", focus: "understand" as StudyFocusMode },
  { id: "slides", label: "Slide Deck", icon: Presentation, tone: "rose", prompt: "Buatkan Slide Deck presentasi terstruktur (8–10 slide) tentang ", focus: "understand" as StudyFocusMode },
  { id: "video", label: "Video Overview", icon: Video, tone: "emerald", prompt: "Carikan video pembelajaran terbaik dan ringkas poin utamanya tentang ", focus: "research" as StudyFocusMode },
  { id: "mindmap", label: "Mind Map", icon: Network, tone: "violet", prompt: "Buatkan mind map interaktif tentang ", focus: "understand" as StudyFocusMode },
  { id: "report", label: "Laporan PDF", icon: FileText, tone: "pink", badge: "Baru", prompt: "Buatkan laporan belajar lengkap format PDF tentang ", focus: "research" as StudyFocusMode },
  { id: "flashcards", label: "Flashcards", icon: Layers, tone: "amber", prompt: "Buatkan 10 kartu hafalan (Flashcards) tentang ", focus: "exam" as StudyFocusMode },
  { id: "quiz", label: "Kuis Latihan", icon: ListChecks, tone: "sky", prompt: "Buat 5 soal pilihan ganda dan 1 soal esai tentang ", focus: "exam" as StudyFocusMode },
  { id: "infographic", label: "Infografis", icon: BarChart3, tone: "gold", prompt: "Buatkan infografis ringkasan terstruktur tentang ", focus: "understand" as StudyFocusMode },
] as const;

const focusLength = 25 * 60;

function focusKey() {
  return "eureka:study-focus:" + getUserId();
}

export default function StudyMode({ active }: { active: boolean }) {
  const router = useRouter();
  const { isPremium, loading: planLoading } = usePremium();
  const input = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [fileAccept, setFileAccept] = useState(STUDY_ACCEPT_ALL);
  const [goal, setGoal] = useState("");
  const [studyFocus, setStudyFocus] = useState<StudyFocusMode>("understand");
  const [researchQuery, setResearchQuery] = useState("");
  const [researchKind, setResearchKind] = useState<"web" | "video" | "paper">("web");
  const [researchDepth, setResearchDepth] = useState<"fast" | "deep">("fast");
  const [attachment, setAttachment] = useState<StudyAttachment | null>(null);
  const [preparingFile, setPreparingFile] = useState(false);
  const [opening, setOpening] = useState(false);
  const openingRef = useRef(false);
  const imported = useRef(false);
  const [days, setDays] = useState(0);
  const [noteId, setNoteId] = useState("");
  const [notesOpen, setNotesOpen] = useState(false);
  const [error, setError] = useState("");
  const [end, setEnd] = useState<number | null>(null);
  const [seconds, setSeconds] = useState(focusLength);
  const { notes, loading, error: noteError, refresh } = useDashboardNotes(active && (notesOpen || Boolean(noteId)));

  useEffect(() => {
    if (!active) return;
    if (!imported.current) {
      const prompt = new URL(location.href).searchParams.get("prompt");
      if (prompt) setGoal(prompt.slice(0, 2000));
      imported.current = true;
    }
    try {
      const storedEnd = Number(localStorage.getItem(focusKey()));
      if (storedEnd > 0 && Number.isFinite(storedEnd)) setEnd(storedEnd);
    } catch { /* Storage is optional. */ }
  }, [active]);

  useEffect(() => {
    if (end === null) return;
    const tick = () => {
      const remaining = Math.max(0, Math.ceil((end - Date.now()) / 1000));
      setSeconds(remaining);
      if (!remaining) {
        setEnd(null);
        try { localStorage.removeItem(focusKey()); } catch { /* Timer remains available in this tab. */ }
      }
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [end]);

  function toggleFocus() {
    const next = end === null ? Date.now() + focusLength * 1000 : null;
    setSeconds(focusLength);
    setEnd(next);
    try {
      if (next === null) localStorage.removeItem(focusKey());
      else localStorage.setItem(focusKey(), String(next));
    } catch { /* optional */ }
  }

  function triggerPick(accept: string) {
    if (opening || preparingFile) return;
    setFileAccept(accept);
    requestAnimationFrame(() => fileInput.current?.click());
  }

  async function handleFileSelect(selected: FileList | null) {
    const file = selected?.[0];
    if (!file || opening || preparingFile) return;
    setPreparingFile(true);
    setError("");
    try {
      const prepared = await prepareStudyAttachment(file);
      setAttachment(prepared);
      input.current?.focus();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Lampiran belum dapat dibaca.");
    } finally {
      setPreparingFile(false);
    }
  }

  async function launchNotebook(
    customPrompt?: string,
    overrideFocus?: StudyFocusMode
  ) {
    const typed = (customPrompt ?? goal).trim();
    const focus = overrideFocus ?? studyFocus;
    const prompt =
      typed || (attachment ? defaultStudyPromptForAttachment(attachment, focus) : "");
    if (!prompt || openingRef.current || preparingFile) return;
    openingRef.current = true;
    setOpening(true);
    setError("");
    try {
      const path = await openStudyChat(
        studyGoalPrompt(prompt, days),
        noteId || undefined,
        undefined,
        { attachment, studyFocus: focus }
      );
      router.push(path);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Coba lagi.");
      openingRef.current = false;
      setOpening(false);
    }
  }

  function submitFastResearch(event: React.FormEvent) {
    event.preventDefault();
    const q = researchQuery.trim();
    if (q.length < 2 || opening) return;
    const kindHint =
      researchKind === "video"
        ? `Carikan video YouTube dan jelaskan secara mendalam tentang ${q}`
        : researchKind === "paper"
          ? `Cari paper ilmiah dan jelaskan tinjauan literatur tentang ${q}`
          : researchDepth === "deep"
            ? `Lakukan riset mendalam dari sumber web terpercaya dan rangkum secara menyeluruh tentang ${q}`
            : `Carikan sumber web terpercaya dan buat ringkasan menyeluruh tentang ${q}`;
    void launchNotebook(kindHint, "research");
  }

  const canSubmit = (goal.trim().length > 0 || Boolean(attachment)) && !opening && !preparingFile;
  const selectedNote = notes.find((n) => n.id === noteId);
  const sourceCount = (attachment ? 1 : 0) + (noteId ? 1 : 0);

  return (
    <section hidden={!active} className="dv2-study-mode" aria-labelledby="dv2-study-title">
      {!planLoading && !isPremium ? (
        <div className="dv2-study-workspace">
          <ProLockedCard
            title="Mode Belajar Riset & Computer Use"
            description="Riset multi-sumber otomatis (web, berita, paper, video), susun dokumen PDF/Word siap unduh, petakan konsep interaktif, dan gunakan browser live bersama Momo di Eureka Pro."
          />
        </div>
      ) : (
        <div className="dv2-nb-grid">
          {/* LEFT PANEL: Sumber & Fast Research (persis referensi NotebookLM) */}
          <aside className="dv2-nb-card dv2-nb-left" aria-label="Sumber notebook">
            <div className="dv2-nb-card-head">
              <strong>Sumber</strong>
              <button
                type="button"
                className={`dv2-nb-timer-btn${end !== null ? " is-active" : ""}`}
                onClick={toggleFocus}
                title={end === null ? "Mulai timer fokus 25 menit" : "Hentikan timer fokus"}
              >
                <Timer size={14} aria-hidden="true" />
                <span>{end === null ? "Fokus 25m" : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`}</span>
              </button>
            </div>

            <div className="dv2-nb-source-actions">
              <button
                type="button"
                disabled={opening || preparingFile}
                onClick={() => triggerPick(STUDY_ACCEPT_ALL)}
              >
                <Plus size={14} aria-hidden="true" />
                Tambah sumber
              </button>
              <button
                type="button"
                aria-expanded={notesOpen}
                onClick={() => setNotesOpen((o) => !o)}
              >
                <BookOpen size={14} aria-hidden="true" />
                {noteId ? "Ganti catatan" : "Pakai catatan"}
              </button>
            </div>

            <form className="dv2-nb-research" onSubmit={submitFastResearch}>
              <input
                type="text"
                value={researchQuery}
                disabled={opening}
                maxLength={200}
                onChange={(e) => setResearchQuery(e.target.value)}
                placeholder="Cari topik riset (mis. mahabarata)…"
                aria-label="Cari sumber riset"
              />
              <div className="dv2-nb-research-bar">
                <select
                  aria-label="Jenis sumber"
                  value={researchKind}
                  disabled={opening}
                  onChange={(e) => setResearchKind(e.target.value as "web" | "video" | "paper")}
                >
                  <option value="web">Web</option>
                  <option value="video">YouTube</option>
                  <option value="paper">Paper</option>
                </select>
                <select
                  aria-label="Kedalaman riset"
                  value={researchDepth}
                  disabled={opening}
                  onChange={(e) => setResearchDepth(e.target.value as "fast" | "deep")}
                >
                  <option value="fast">Riset Cepat</option>
                  <option value="deep">Mendalam</option>
                </select>
                <button
                  type="submit"
                  className="dv2-nb-research-go"
                  disabled={opening || researchQuery.trim().length < 2}
                  aria-label="Mulai riset sumber"
                >
                  <ArrowRight size={14} aria-hidden="true" />
                </button>
              </div>
            </form>

            {notesOpen && (
              <div className="dv2-nb-note-picker">
                <label>
                  <span>Pilih catatan tersimpan</span>
                  <select
                    value={noteId}
                    disabled={loading}
                    onChange={(e) => {
                      setNoteId(e.target.value);
                      if (e.target.value) setNotesOpen(false);
                    }}
                  >
                    <option value="">{loading ? "Memuat catatan…" : "Tanpa catatan"}</option>
                    {notes.map((n) => (
                      <option key={n.id} value={n.id}>{n.title}</option>
                    ))}
                  </select>
                </label>
                {noteError && (
                  <p role="alert">
                    {noteError}{" "}
                    <button type="button" onClick={refresh}>Muat ulang</button>
                  </p>
                )}
              </div>
            )}

            {/* Daftar sumber terpasang atau dropzone */}
            <div
              className="dv2-nb-dropzone"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                void handleFileSelect(e.dataTransfer.files);
              }}
            >
              {attachment || selectedNote ? (
                <div className="dv2-nb-attached-list">
                  {attachment && (
                    <div className="dv2-nb-attached-item">
                      {attachment.kind === "image" ? (
                        <img src={attachment.dataUrl} alt="" className="dv2-nb-thumb" />
                      ) : attachment.kind === "video" || attachment.kind === "audio" ? (
                        <Film size={16} aria-hidden="true" />
                      ) : (
                        <DocumentLogo name={attachment.filename} />
                      )}
                      <div>
                        <strong title={attachment.filename}>{attachment.filename}</strong>
                        <small>{attachment.kind === "image" ? "Foto" : attachment.kind === "video" ? "Video" : "Dokumen"}</small>
                      </div>
                      <button type="button" aria-label="Hapus lampiran" onClick={() => setAttachment(null)}>
                        <X size={14} />
                      </button>
                    </div>
                  )}
                  {selectedNote && (
                    <div className="dv2-nb-attached-item">
                      <BookOpen size={16} aria-hidden="true" />
                      <div>
                        <strong title={selectedNote.title}>{selectedNote.title}</strong>
                        <small>Catatan tersimpan</small>
                      </div>
                      <button type="button" aria-label="Lepas catatan" onClick={() => setNoteId("")}>
                        <X size={14} />
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <>
                  <Upload size={20} aria-hidden="true" />
                  <strong>Sumber tersimpan muncul di sini</strong>
                  <p>
                    Tambahkan PDF, foto soal, video pendek, atau tautan web.{" "}
                    <button type="button" onClick={() => triggerPick(STUDY_ACCEPT_ALL)}>
                      Pilih file
                    </button>
                  </p>
                </>
              )}
            </div>
          </aside>

          {/* CENTER PANEL: Welcome + 3 Starter Cards + Bottom Pill Prompt Bar */}
          <div className="dv2-nb-center">
            <div className="dv2-nb-welcome">
              <span className="dv2-nb-wave" aria-hidden="true">👋</span>
              <h1 id="dv2-study-title">Mulai notebook belajarmu…</h1>
              <p>
                Ruang fokus untuk memahami konsep secara mendalam, meriset sumber terpercaya, dan menyusun Mind Map, Slide, maupun Kuis.
              </p>

              <p className="dv2-nb-starter-label">Ingin notebook ini membantu apa hari ini?</p>
              <div className="dv2-nb-starters">
                {STARTER_CARDS.map((card) => (
                  <button
                    key={card.title}
                    type="button"
                    disabled={opening}
                    onClick={() => {
                      setGoal(card.prompt);
                      setStudyFocus(card.focus);
                      setError("");
                      input.current?.focus();
                    }}
                  >
                    <span>{card.title}</span>
                    <CornerDownRight size={14} aria-hidden="true" />
                  </button>
                ))}
              </div>

              {error && (
                <p role="alert" className="dv2-error">
                  {error} <Link href="/dashboard-v2/misi">Buka Misi</Link>
                </p>
              )}
              {opening && (
                <p className="dv2-nb-status" role="status">
                  Membuka notebook belajar…
                </p>
              )}
              {seconds === 0 && (
                <p role="status" className="dv2-study-finished">
                  Sesi fokus selesai. Istirahat sebentar sebelum lanjut.
                </p>
              )}
            </div>

            <form
              className="dv2-nb-prompt-wrap"
              onSubmit={(e) => {
                e.preventDefault();
                void launchNotebook();
              }}
            >
              <div className="dv2-nb-prompt-pill">
                <div className="dv2-nb-prompt-attach">
                  <button
                    type="button"
                    disabled={opening || preparingFile}
                    title="Lampirkan dokumen PDF/Word/PPT"
                    aria-label="Lampirkan file dokumen"
                    onClick={() => triggerPick(STUDY_ACCEPT_FILES)}
                  >
                    <Paperclip size={16} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    disabled={opening || preparingFile}
                    title="Lampirkan foto soal atau catatan"
                    aria-label="Lampirkan foto"
                    onClick={() => triggerPick(STUDY_ACCEPT_IMAGES)}
                  >
                    <ImageIcon size={16} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    disabled={opening || preparingFile}
                    title="Lampirkan video pendek"
                    aria-label="Lampirkan video"
                    onClick={() => triggerPick(STUDY_ACCEPT_VIDEO)}
                  >
                    <Film size={16} aria-hidden="true" />
                  </button>
                </div>

                <textarea
                  ref={input}
                  value={goal}
                  onChange={(e) => {
                    setGoal(e.target.value);
                    setError("");
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      if (canSubmit) void launchNotebook();
                    }
                  }}
                  rows={1}
                  maxLength={2000}
                  aria-label="Tanya atau buat materi di Mode Belajar"
                  placeholder={
                    preparingFile
                      ? "Menyiapkan lampiran…"
                      : attachment
                        ? "Tanyakan sesuatu tentang lampiran ini…"
                        : "Tanyakan sesuatu atau minta buat materi…"
                  }
                />

                <div className="dv2-nb-prompt-right">
                  <StudyTarget value={days} onChange={setDays} disabled={opening} />
                  <span className="dv2-nb-src-badge">{sourceCount} sumber</span>
                  <button
                    type="submit"
                    className="dv2-nb-send-btn"
                    disabled={!canSubmit}
                    aria-label="Mulai percakapan belajar"
                  >
                    <ArrowUp size={17} aria-hidden="true" />
                  </button>
                </div>
              </div>
              <AiDisclaimer />
            </form>
          </div>

          {/* RIGHT PANEL: Studio 2×4 Grid (persis referensi NotebookLM) */}
          <aside className="dv2-nb-card dv2-nb-right" aria-label="Studio Belajar">
            <div className="dv2-nb-card-head">
              <strong>Studio</strong>
            </div>

            <div className="dv2-nb-studio-grid">
              {STUDIO_TILES.map((tile) => (
                <button
                  key={tile.id}
                  type="button"
                  className={`dv2-nb-tile is-${tile.tone}`}
                  disabled={opening}
                  onClick={() => {
                    setGoal(tile.prompt);
                    setStudyFocus(tile.focus);
                    setError("");
                    input.current?.focus();
                  }}
                >
                  <tile.icon size={15} aria-hidden="true" />
                  <span>{tile.label}</span>
                  {"badge" in tile && tile.badge && (
                    <em className="dv2-nb-tile-badge">{tile.badge}</em>
                  )}
                </button>
              ))}
            </div>

            <div className="dv2-nb-studio-empty">
              <Sparkles size={18} aria-hidden="true" />
              <strong>Hasil Studio tersimpan di sini</strong>
              <p>
                Setelah menambahkan sumber atau topik, klik untuk membuat Audio Overview, Mind Map, Slide Deck, Kuis, dan lainnya.
              </p>
            </div>
          </aside>

          <input
            ref={fileInput}
            className="sr-only"
            type="file"
            aria-label="Lampirkan file, foto, atau video ke Mode Belajar"
            accept={fileAccept}
            onChange={(e) => {
              void handleFileSelect(e.target.files);
              e.target.value = "";
            }}
          />
        </div>
      )}
    </section>
  );
}
