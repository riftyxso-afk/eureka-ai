"use client";

import "./study-production.css";
import { useEffect, useRef, useState } from "react";
import ArrowUp from "kubai-icons-react/icons/arrow-up";
import ChevronDown from "kubai-icons-react/icons/chevron-down";
import BookOpen from "kubai-icons-react/icons/book-open";
import Timer from "kubai-icons-react/icons/timer";
import { FileText, Film, Image as ImageIcon, Paperclip, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import StudyArt from "@/components/dashboard/StudyArt";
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

const FOCUS_OPTIONS: { id: StudyFocusMode; label: string; hint: string }[] = [
  { id: "understand", label: "Pahami Konsep", hint: "Intuisi, contoh nyata & cek pemahaman" },
  { id: "solve", label: "Bedah Soal", hint: "Langkah runtut + verifikasi jawaban" },
  { id: "research", label: "Riset Sumber", hint: "Cari web/paper & sitasi terverifikasi" },
  { id: "exam", label: "Siap Ujian", hint: "Inti wajib hafal & jebakan soal" },
];

const examples = [
  { title: "Siap ulangan dalam 7 hari", body: "Susun bab, cari sumber, dan ulangi konsep yang masih sulit.", prompt: "Persiapan ulangan persamaan kuadrat", art: "map", focus: "exam" as StudyFocusMode },
  { title: "Belajar dari video", body: "Temukan bagian yang menjawab pertanyaanmu.", prompt: "Bantu aku mempelajari video YouTube ini: ", art: "search", focus: "understand" as StudyFocusMode },
  { title: "Buat dokumen belajar", body: "Dari ide menjadi PDF atau Word yang siap diunduh.", prompt: "Buat PDF tentang energi terbarukan dengan contoh dan sumber.", art: "notebook", focus: "research" as StudyFocusMode },
  { title: "Petakan konsep", body: "Lihat hubungan ide, lalu bahas tiap cabangnya.", prompt: "Buat mindmap interaktif tentang sistem tata surya.", art: "map", focus: "understand" as StudyFocusMode },
  { title: "Bedah soal & verifikasi", body: "Selesaikan soal hitungan lengkap dengan cek satuan & substitusi balik.", prompt: "Bantu bedah soal fisika/matematika langkah demi langkah dan verifikasi hasilnya.", art: "notebook", focus: "solve" as StudyFocusMode },
  { title: "Riset bersama teman", body: "Bagi bacaan dan bandingkan abstrak dengan sitasi jujur.", prompt: "Bantu aku mencari dan membandingkan paper untuk riset bersama teman.", art: "friends", focus: "research" as StudyFocusMode },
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
  const { notes, loading, error: noteError, refresh } = useDashboardNotes(active && notesOpen);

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
    } catch {
      // The timer can still run while this workspace is open.
    }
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

  async function submitGoal() {
    const typed = goal.trim();
    const prompt = typed || (attachment ? defaultStudyPromptForAttachment(attachment, studyFocus) : "");
    if (!prompt || openingRef.current || preparingFile) return;
    openingRef.current = true;
    setOpening(true);
    setError("");
    try {
      const path = await openStudyChat(
        studyGoalPrompt(prompt, days),
        noteId || undefined,
        undefined,
        { attachment, studyFocus }
      );
      router.push(path);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Coba lagi.");
      openingRef.current = false;
      setOpening(false);
    }
  }

  const canSubmit = (goal.trim().length > 0 || Boolean(attachment)) && !opening && !preparingFile;

  return (
    <section hidden={!active} className="dv2-study-mode" aria-labelledby="dv2-study-title">
      <div className="dv2-study-workspace">
        {!planLoading && !isPremium ? (
          <ProLockedCard
            title="Mode Belajar Riset & Computer Use"
            description="Riset multi-sumber otomatis (web, berita, paper, video), susun dokumen PDF/Word siap unduh, petakan konsep interaktif, dan gunakan browser live bersama Momo di Eureka Pro."
          />
        ) : <>
        <h1 id="dv2-study-title">Apa yang ingin kamu kuasai?</h1>
        <div className="dv2-study-focus-row" role="radiogroup" aria-label="Strategi Mode Belajar">
          {FOCUS_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              role="radio"
              aria-checked={studyFocus === opt.id}
              disabled={opening}
              title={opt.hint}
              onClick={() => setStudyFocus(opt.id)}
            >
              <strong>{opt.label}</strong>
              <span>{opt.hint}</span>
            </button>
          ))}
        </div>

        <form className="dv2-study-composer" onSubmit={event => { event.preventDefault(); void submitGoal(); }}>
          <div className="dv2-study-input">
            {attachment && (
              <div className="dv2-study-attach-preview" aria-label="Lampiran Mode Belajar">
                {attachment.kind === "image" ? (
                  <img src={attachment.dataUrl} alt="Pratinjau foto" className="dv2-study-attach-thumb" />
                ) : attachment.kind === "video" || attachment.kind === "audio" ? (
                  <span className="dv2-study-attach-icon" aria-hidden="true"><Film size={18} /></span>
                ) : (
                  <span className="dv2-study-attach-icon" aria-hidden="true"><DocumentLogo name={attachment.filename} /></span>
                )}
                <div className="dv2-study-attach-meta">
                  <strong title={attachment.filename}>{attachment.filename}</strong>
                  <small>
                    {attachment.kind === "image"
                      ? "Foto siap dianalisis visual"
                      : attachment.kind === "video" || attachment.kind === "audio"
                        ? "Video/audio siap ditranskripsi & dibahas"
                        : "Dokumen siap dibedah mendalam"}
                  </small>
                </div>
                <button
                  type="button"
                  disabled={opening}
                  aria-label="Hapus lampiran"
                  title="Hapus lampiran"
                  onClick={() => setAttachment(null)}
                >
                  <X size={15} />
                </button>
              </div>
            )}
            {preparingFile && <p className="dv2-study-attach-loading" role="status">Menyiapkan lampiran…</p>}
            <textarea
              ref={input}
              value={goal}
              onChange={event => { setGoal(event.target.value); setError(""); }}
              onKeyDown={event => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  if (canSubmit) void submitGoal();
                }
              }}
              rows={3}
              maxLength={2000}
              aria-label="Tujuan belajar"
              placeholder={
                attachment
                  ? "Tulis pertanyaan tentang lampiran ini (atau langsung kirim)…"
                  : studyFocus === "solve"
                    ? "Tempel soal atau lampirkan foto/PDF soal untuk dibedah & diverifikasi…"
                    : studyFocus === "research"
                      ? "Tulis topik riset, tempel tautan YouTube, atau unggah paper/PDF…"
                      : "Tulis tujuan belajar, tempel tautan YouTube, atau lampirkan foto/PDF/video…"
              }
            />
            <div className="dv2-study-composer-actions">
              <div className="dv2-study-attach-buttons" role="group" aria-label="Lampirkan materi ke Mode Belajar">
                <button
                  type="button"
                  disabled={opening || preparingFile}
                  title="Lampirkan PDF, Word, PowerPoint, Excel, atau teks"
                  aria-label="Lampirkan file dokumen"
                  onClick={() => triggerPick(STUDY_ACCEPT_FILES)}
                >
                  <FileText size={15} aria-hidden="true" />
                  <span>File</span>
                </button>
                <button
                  type="button"
                  disabled={opening || preparingFile}
                  title="Lampirkan foto soal atau catatan"
                  aria-label="Lampirkan foto"
                  onClick={() => triggerPick(STUDY_ACCEPT_IMAGES)}
                >
                  <ImageIcon size={15} aria-hidden="true" />
                  <span>Foto</span>
                </button>
                <button
                  type="button"
                  disabled={opening || preparingFile}
                  title="Lampirkan video/audio pendek (atau tempel tautan YouTube di prompt)"
                  aria-label="Lampirkan video"
                  onClick={() => triggerPick(STUDY_ACCEPT_VIDEO)}
                >
                  <Film size={15} aria-hidden="true" />
                  <span>Video</span>
                </button>
              </div>
              <StudyTarget value={days} onChange={setDays} disabled={opening} />
              <button
                className="dv2-study-send"
                type="submit"
                aria-label="Mulai percakapan belajar"
                title="Mulai percakapan belajar"
                disabled={!canSubmit}
              >
                <ArrowUp size={20} aria-hidden="true" />
              </button>
            </div>
          </div>
          <div className="dv2-study-tools">
            <button type="button" aria-expanded={notesOpen} aria-label={noteId ? "Ganti catatan" : "Pakai catatan"} aria-controls="dv2-study-notes" onClick={() => setNotesOpen(open => !open)}><BookOpen size={16} aria-hidden="true" />{noteId ? "Catatan dipilih" : "Pakai catatan"}</button>
            <button type="button" onClick={() => triggerPick(STUDY_ACCEPT_ALL)}><Paperclip size={15} aria-hidden="true" />Unggah File / Foto / Video</button>
            <button type="button" onClick={() => { setDays(0); setStudyFocus("research"); setGoal("Buatkan PDF belajar yang rapi. Tanyakan dulu topik yang ingin kubahas."); input.current?.focus(); }}><StudyArt name="notebook" size={19} />Buat PDF / Word</button>
            <button type="button" onClick={toggleFocus} aria-label={end === null ? "Mulai fokus 25 menit" : "Hentikan sesi fokus"}><Timer size={16} aria-hidden="true" />{end === null ? "Fokus 25 mnt" : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`}</button>
          </div>
          <div className="dv2-study-notes" id="dv2-study-notes" hidden={!notesOpen}>
            <label>Catatan untuk percakapan
              <span className="dv2-study-select"><select value={noteId} onChange={event => setNoteId(event.target.value)} disabled={loading}>
                <option value="">{loading ? "Memuat catatan..." : "Tanpa catatan"}</option>
                {notes.map(note => <option key={note.id} value={note.id}>{note.title}</option>)}
              </select><ChevronDown size={16} aria-hidden="true" /></span>
            </label>
            {noteError && <p role="alert">{noteError} <button type="button" onClick={refresh}>Muat ulang</button></p>}
          </div>
          <AiDisclaimer />
        </form>

        <input
          ref={fileInput}
          className="sr-only"
          type="file"
          aria-label="Lampirkan file, foto, atau video ke Mode Belajar"
          accept={fileAccept}
          onChange={event => { void handleFileSelect(event.target.files); event.target.value = ""; }}
        />

        {error && <p role="alert" className="dv2-error">{error} <Link href="/dashboard-v2/misi">Buka Misi</Link></p>}
        {opening && <p className="flow-description" role="status">Membuka percakapan belajar…</p>}
        {seconds === 0 && <p role="status" className="dv2-study-finished">Sesi fokus selesai. Istirahat sebentar sebelum lanjut.</p>}
        <section className="dv2-study-examples" aria-labelledby="dv2-study-examples-title">
          <h2 id="dv2-study-examples-title">Coba cara belajar ini</h2>
          <div className="dv2-study-example-grid">
            {examples.map(example => {
              const label = <><StudyArt name={example.art} size={34} /><span><strong>{example.title}</strong><small>{example.body}</small></span></>;
              return <button key={example.title} type="button" onClick={() => { setGoal(example.prompt); setStudyFocus(example.focus); setDays(example.title.includes("7 hari") ? 7 : 0); setError(""); input.current?.focus(); }}>{label}</button>;
            })}
          </div>
        </section>
        </>}
      </div>
    </section>
  );
}
