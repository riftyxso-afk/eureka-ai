"use client";

import "./study-production.css";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  ArrowUp,
  BarChart3,
  BookOpen,
  CornerDownRight,
  FileText,
  Film,
  Globe,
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
import type { StudySource } from "@/lib/study-sources-types";
import { apiFetch } from "@/lib/apiClient";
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
  { id: "audio", label: "Audio", icon: Headphones, tone: "indigo", prompt: "Jelaskan secara santai seperti podcast tentang ", focus: "understand" as StudyFocusMode },
  { id: "slides", label: "Slide Deck", icon: Presentation, tone: "rose", prompt: "Buatkan Slide Deck presentasi terstruktur (8–10 slide) tentang ", focus: "understand" as StudyFocusMode },
  { id: "video", label: "Video", icon: Video, tone: "emerald", prompt: "Carikan video pembelajaran terbaik dan ringkas poin utamanya tentang ", focus: "research" as StudyFocusMode },
  { id: "mindmap", label: "Mind Map", icon: Network, tone: "violet", prompt: "Buatkan mind map interaktif tentang ", focus: "understand" as StudyFocusMode },
  { id: "report", label: "Laporan PDF", icon: FileText, tone: "pink", prompt: "Buatkan laporan belajar lengkap format PDF tentang ", focus: "research" as StudyFocusMode },
  { id: "flashcards", label: "Flashcards", icon: Layers, tone: "amber", prompt: "Buatkan 10 kartu hafalan (Flashcards) tentang ", focus: "exam" as StudyFocusMode },
  { id: "quiz", label: "Kuis", icon: ListChecks, tone: "sky", prompt: "Buat 5 soal pilihan ganda dan 1 soal esai tentang ", focus: "exam" as StudyFocusMode },
  { id: "infographic", label: "Infografis", icon: BarChart3, tone: "gold", prompt: "Buatkan infografis ringkasan terstruktur tentang ", focus: "understand" as StudyFocusMode },
] as const;

const focusLength = 25 * 60;

function focusKey() {
  return "eureka:study-focus:" + getUserId();
}

function safeHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

export default function StudyMode({ active }: { active: boolean }) {
  const router = useRouter();
  const { isPremium, loading: planLoading } = usePremium();
  const input = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [fileAccept, setFileAccept] = useState(STUDY_ACCEPT_ALL);
  const [goal, setGoal] = useState("");
  const [studyFocus, setStudyFocus] = useState<StudyFocusMode>("understand");

  // Riset sumber langsung di panel kiri (tidak mengirim prompt ke chat!)
  const [researchQuery, setResearchQuery] = useState("");
  const [researchKind, setResearchKind] = useState<"web" | "video" | "paper">("web");
  const [researchDepth, setResearchDepth] = useState<"fast" | "deep">("fast");
  const [researching, setResearching] = useState(false);
  const [researchError, setResearchError] = useState("");
  const [foundSources, setFoundSources] = useState<StudySource[]>([]);
  const [uncheckedUrls, setUncheckedUrls] = useState<Set<string>>(() => new Set());
  const [lastSearchedTopic, setLastSearchedTopic] = useState("");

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
        try { localStorage.removeItem(focusKey()); } catch { /* optional */ }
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

  const selectedWebSources = useMemo(
    () => foundSources.filter((s) => !uncheckedUrls.has(s.url)),
    [foundSources, uncheckedUrls]
  );

  const allChecked =
    foundSources.length > 0 && foundSources.every((s) => !uncheckedUrls.has(s.url));

  function toggleAllSources() {
    if (allChecked) setUncheckedUrls(new Set(foundSources.map((s) => s.url)));
    else setUncheckedUrls(new Set());
  }

  function toggleSource(url: string) {
    setUncheckedUrls((prev) => {
      const next = new Set(prev);
      if (next.has(url)) next.delete(url);
      else next.add(url);
      return next;
    });
  }

  /** Cari sumber web / YouTube / paper langsung ke panel Sumber (BUKAN kirim prompt chat). */
  async function submitFastResearch(event: React.FormEvent) {
    event.preventDefault();
    const q = researchQuery.trim();
    if (q.length < 2 || researching) return;
    setResearching(true);
    setResearchError("");
    try {
      const res = await apiFetch("/api/study-sources", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "research",
          query: q,
          kind: researchKind,
          depth: researchDepth,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || "Pencarian web belum berhasil. Coba lagi.");
      const items: StudySource[] = Array.isArray(data?.sources) ? data.sources : [];
      if (!items.length) {
        setResearchError(`Tidak menemukan hasil untuk "${q}". Coba kata kunci lain.`);
        return;
      }
      setLastSearchedTopic(q);
      setFoundSources((prev) => {
        const merged = new Map<string, StudySource>();
        for (const s of [...items, ...prev]) merged.set(s.url.split("#")[0].toLowerCase(), s);
        return [...merged.values()].slice(0, 16);
      });
    } catch (cause) {
      setResearchError(cause instanceof Error ? cause.message : "Pencarian sumber gagal.");
    } finally {
      setResearching(false);
    }
  }

  async function launchNotebook(
    customPrompt?: string,
    overrideFocus?: StudyFocusMode
  ) {
    const typed = (customPrompt ?? goal).trim();
    const focus = overrideFocus ?? studyFocus;
    const prompt =
      typed ||
      (attachment
        ? defaultStudyPromptForAttachment(attachment, focus)
        : selectedWebSources.length > 0
          ? `Rangkum dan jelaskan inti materi tentang "${lastSearchedTopic || "sumber terpilih"}" secara menyeluruh berdasarkan sumber yang dipilih.`
          : "");
    if (!prompt || openingRef.current || preparingFile) return;
    openingRef.current = true;
    setOpening(true);
    setError("");
    try {
      const path = await openStudyChat(
        studyGoalPrompt(prompt, days),
        noteId || undefined,
        undefined,
        {
          attachment,
          studyFocus: focus,
          sources: selectedWebSources,
        }
      );
      router.push(path);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Coba lagi.");
      openingRef.current = false;
      setOpening(false);
    }
  }

  const canSubmit =
    (goal.trim().length > 0 || Boolean(attachment) || selectedWebSources.length > 0) &&
    !opening &&
    !preparingFile;
  const selectedNote = notes.find((n) => n.id === noteId);
  const sourceCount = selectedWebSources.length + (attachment ? 1 : 0) + (noteId ? 1 : 0);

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
          {/* LEFT PANEL: Sumber & Pencarian Web Nyata */}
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
                <span>
                  {end === null
                    ? "Fokus 25m"
                    : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`}
                </span>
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

            <form className="dv2-nb-research" onSubmit={(e) => void submitFastResearch(e)}>
              <input
                type="text"
                value={researchQuery}
                disabled={researching}
                maxLength={200}
                onChange={(e) => {
                  setResearchQuery(e.target.value);
                  if (researchError) setResearchError("");
                }}
                placeholder="Cari sumber web / YouTube…"
                aria-label="Cari sumber web"
              />
              <div className="dv2-nb-research-bar">
                <select
                  aria-label="Jenis sumber"
                  value={researchKind}
                  disabled={researching}
                  onChange={(e) => setResearchKind(e.target.value as "web" | "video" | "paper")}
                >
                  <option value="web">Web</option>
                  <option value="video">YouTube</option>
                  <option value="paper">Paper</option>
                </select>
                <select
                  aria-label="Kedalaman riset"
                  value={researchDepth}
                  disabled={researching}
                  onChange={(e) => setResearchDepth(e.target.value as "fast" | "deep")}
                >
                  <option value="fast">Riset Cepat</option>
                  <option value="deep">Mendalam</option>
                </select>
                <button
                  type="submit"
                  className="dv2-nb-research-go"
                  disabled={researching || researchQuery.trim().length < 2}
                  aria-label="Cari sumber di web"
                  title="Cari sumber di web"
                >
                  {researching ? (
                    <span className="dv2-nb-spin" aria-hidden="true" />
                  ) : (
                    <ArrowRight size={14} aria-hidden="true" />
                  )}
                </button>
              </div>
            </form>

            {researchError && (
              <p className="dv2-nb-research-err" role="alert">
                {researchError}
              </p>
            )}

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
                      <option key={n.id} value={n.id}>
                        {n.title}
                      </option>
                    ))}
                  </select>
                </label>
                {noteError && (
                  <p role="alert">
                    {noteError}{" "}
                    <button type="button" onClick={refresh}>
                      Muat ulang
                    </button>
                  </p>
                )}
              </div>
            )}

            {foundSources.length > 0 && (
              <div className="dv2-nb-select-all">
                <span>
                  {selectedWebSources.length}/{foundSources.length} sumber
                </span>
                <label>
                  <span>Pilih semua</span>
                  <input type="checkbox" checked={allChecked} onChange={toggleAllSources} />
                </label>
              </div>
            )}

            {/* Daftar sumber hasil riset web + lampiran atau dropzone */}
            <div
              className={`dv2-nb-source-area${foundSources.length || attachment || selectedNote || researching ? " has-items" : ""}`}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                void handleFileSelect(e.dataTransfer.files);
              }}
            >
              {researching && (
                <div className="dv2-nb-skel-list" role="status" aria-label="Mencari sumber web">
                  {[0, 1, 2, 3].map((k) => (
                    <div key={k} className="dv2-nb-skel-row" />
                  ))}
                </div>
              )}

              {attachment || selectedNote || foundSources.length > 0 ? (
                <div className="dv2-nb-attached-list">
                  {attachment && (
                    <div className="dv2-nb-attached-item">
                      {attachment.kind === "image" ? (
                        <img src={attachment.dataUrl} alt="" className="dv2-nb-thumb" />
                      ) : attachment.kind === "video" || attachment.kind === "audio" ? (
                        <span className="dv2-nb-ico"><Film size={15} aria-hidden="true" /></span>
                      ) : (
                        <span className="dv2-nb-ico"><DocumentLogo name={attachment.filename} /></span>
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
                      <span className="dv2-nb-ico"><BookOpen size={15} aria-hidden="true" /></span>
                      <div>
                        <strong title={selectedNote.title}>{selectedNote.title}</strong>
                        <small>Catatan tersimpan</small>
                      </div>
                      <button type="button" aria-label="Lepas catatan" onClick={() => setNoteId("")}>
                        <X size={14} />
                      </button>
                    </div>
                  )}
                  {foundSources.map((s) => {
                    const host = safeHost(s.url);
                    const checked = !uncheckedUrls.has(s.url);
                    return (
                      <div key={s.url} className="dv2-nb-attached-item">
                        <span className="dv2-nb-ico">
                          {host ? (
                            /* eslint-disable-next-line @next/next/no-img-element */
                            <img
                              src={`https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=32`}
                              alt=""
                              width={16}
                              height={16}
                              loading="lazy"
                            />
                          ) : (
                            <Globe size={14} aria-hidden="true" />
                          )}
                        </span>
                        <a href={s.url} target="_blank" rel="noopener noreferrer">
                          <strong title={s.title}>{s.title}</strong>
                          <small>{s.byline || host}</small>
                        </a>
                        <input
                          type="checkbox"
                          checked={checked}
                          aria-label={`Pilih sumber ${s.title}`}
                          onChange={() => toggleSource(s.url)}
                        />
                      </div>
                    );
                  })}
                </div>
              ) : !researching ? (
                <div className="dv2-nb-dropzone">
                  <Upload size={19} aria-hidden="true" />
                  <strong>Sumber tersimpan muncul di sini</strong>
                  <p>
                    Cari topik di atas atau unggah PDF, foto soal, dan video.{" "}
                    <button type="button" onClick={() => triggerPick(STUDY_ACCEPT_ALL)}>
                      Pilih file
                    </button>
                  </p>
                </div>
              ) : null}
            </div>
          </aside>

          {/* CENTER PANEL: Welcome / Sumber Siap + Bottom Pill Prompt Bar */}
          <div className="dv2-nb-center">
            <div className="dv2-nb-welcome">
              {selectedWebSources.length > 0 ? (
                <>
                  <span className="dv2-nb-ready-badge">
                    <Sparkles size={13} aria-hidden="true" />
                    {selectedWebSources.length} sumber web siap dipakai
                  </span>
                  <h1 id="dv2-study-title">
                    {lastSearchedTopic ? `Siap belajar tentang ${lastSearchedTopic}` : "Sumber siap dipelajari"}
                  </h1>
                  <p>
                    Tanyakan apa saja di bawah berdasarkan sumber terpilih di sebelah kiri, atau langsung buat Ringkasan, Mind Map, dan Kuis.
                  </p>
                  <div className="dv2-nb-starters">
                    <button
                      type="button"
                      disabled={opening}
                      onClick={() =>
                        void launchNotebook(
                          `Ringkas dan jelaskan inti materi tentang "${lastSearchedTopic || "sumber ini"}" secara terstruktur berdasarkan sumber terpilih.`,
                          "research"
                        )
                      }
                    >
                      <span>Ringkas semua sumber terpilih</span>
                      <CornerDownRight size={14} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      disabled={opening}
                      onClick={() =>
                        void launchNotebook(
                          `Buatkan mind map interaktif tentang "${lastSearchedTopic || "sumber ini"}" berdasarkan sumber terpilih.`,
                          "understand"
                        )
                      }
                    >
                      <span>Buat Mind Map dari sumber</span>
                      <CornerDownRight size={14} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      disabled={opening}
                      onClick={() =>
                        void launchNotebook(
                          `Buat 5 soal pilihan ganda dan 1 esai tentang "${lastSearchedTopic || "sumber ini"}" dari sumber terpilih.`,
                          "exam"
                        )
                      }
                    >
                      <span>Buat Kuis dari sumber</span>
                      <CornerDownRight size={14} aria-hidden="true" />
                    </button>
                  </div>
                </>
              ) : (
                <>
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
                </>
              )}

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
                        : selectedWebSources.length > 0
                          ? `Tanyakan tentang ${lastSearchedTopic || "sumber terpilih"}…`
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

          {/* RIGHT PANEL: Studio 2×4 Grid (borderless soft tonal cards) */}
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
                    if (selectedWebSources.length > 0 && lastSearchedTopic) {
                      void launchNotebook(`${tile.prompt}${lastSearchedTopic}`, tile.focus);
                      return;
                    }
                    setGoal(tile.prompt);
                    setStudyFocus(tile.focus);
                    setError("");
                    input.current?.focus();
                  }}
                >
                  <tile.icon size={15} aria-hidden="true" />
                  <span>{tile.label}</span>
                </button>
              ))}
            </div>

            <div className="dv2-nb-studio-empty">
              <Sparkles size={18} aria-hidden="true" />
              <strong>Hasil Studio tersimpan di sini</strong>
              <p>
                Setelah mencari sumber atau menulis topik, klik alat di atas untuk membuat Audio, Mind Map, Slide Deck, Kuis, dan lainnya.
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
