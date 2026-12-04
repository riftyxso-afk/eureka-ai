"use client";

import Image from "next/image";
import "./mobile.css";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import Flame from "kubai-icons-react/icons/flame";
import FolderOpen from "kubai-icons-react/icons/folder-open";
import Globe from "kubai-icons-react/icons/globe";
import MessageCircle from "kubai-icons-react/icons/message-circle";
import Trophy from "kubai-icons-react/icons/trophy";
import Crown from "kubai-icons-react/icons/crown";
import { ArrowUpRight, PhoneCall, Upload, X } from "lucide-react";
import {
  CHAT_ACCEPT_TYPES,
  isChatImageFile,
  prepareChatAttachment,
} from "@/lib/assistant/prepareChatAttachment";
import DocumentLogo from "@/components/ui/DocumentLogo";
import AiDisclaimer from "@/components/ui/AiDisclaimer";
import type { ChatAttachment } from "@/lib/assistant/types";
import PromptBar from "@/components/asisten/reactbits/PromptBar";
import MomoCompanion from "@/components/asisten/MomoCompanion";
import ChristmasMission, { ChristmasSnow, SantaMomo, useChristmas } from "@/components/dashboard/ChristmasMission";
import DocumentAttachments from "@/components/dashboard/DocumentAttachments";
import V2MobileSidebar from "@/components/dashboard/V2MobileSidebar";
import PageTutorial from "@/components/tutorial/PageTutorial";
import StudyMode from "@/components/dashboard/StudyMode";
import ProfileChecklist from "@/components/tutorial/ProfileChecklist";
import { usePromptNoteJob } from "@/components/dashboard/usePromptNoteJob";
import PromptNoteProgress from "@/components/dashboard/PromptNoteProgress";
import { NotificationBell } from "@/components/dashboard/NotificationBell";
import SpeechInput from "@/components/asisten/SpeechInput";
import AiCallModal from "@/components/assistant/AiCallModal";
import CallIntroBanner from "@/components/dashboard/CallIntroBanner";
import CourseIntroBanner from "@/components/dashboard/CourseIntroBanner";
import { apiFetch } from "@/lib/apiClient";
import { usePremium } from "@/lib/usePremium";
import { getUserId } from "@/lib/identity";
import { useV2Progress } from "@/components/dashboard/V2Progress";
import { supabase } from "@/lib/supabase/client";
import { savePendingPrompt, type PendingPrompt } from "@/lib/assistant/pendingPrompt";
import type { NoteCreatePrefs } from "@/components/note/NoteCreateWizard";
import { NoteCreateWizardPanel } from "@/components/note/NoteCreateWizard";
import {
  selectAgenticGreeting,
  type GreetingAction,
  type GreetingNoteSummary,
  type GreetingProfileSummary,
  type GreetingSessionSummary,
} from "@/lib/dashboard/agenticGreeting";
import "./v2.css";
import "./simple-home.css";
import "./study-mode.css";

export default function DashboardV2() {
  const { isPremium, loading: planLoading } = usePremium();
  const router = useRouter();
  const fileInput = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [draft, setDraft] = useState("");
  const generation = usePromptNoteJob();
  const christmas = useChristmas();
  const christmasCreating = useRef(false);
  const [workspace, setWorkspace] = useState<"chat" | "study">("chat");
  const [mode, setMode] = useState<"ask" | "note">("ask");
  const [openingChat, setOpeningChat] = useState(false);
  const chatLock = useRef(false);
  const [effort, setEffort] = useState("Seimbang");
  const { stats } = useV2Progress();
  const [recentNotes, setRecentNotes] = useState<GreetingNoteSummary[]>([]);
  const [recentSessions, setRecentSessions] = useState<GreetingSessionSummary[]>([]);
  const [agentProfile, setAgentProfile] = useState<GreetingProfileSummary | null>(null);
  const [greetingTick, setGreetingTick] = useState(0);
  const [clientNow, setClientNow] = useState<Date | null>(null);
  const [inputError, setInputError] = useState("");
  const [callOpen, setCallOpen] = useState<"default" | "chat" | null>(null);

  useEffect(() => {
    setClientNow(new Date());
  }, []);

  useEffect(() => {
    let request: AbortController | undefined;
    const loadAgenticContext = async () => {
      request?.abort();
      const controller = new AbortController();
      request = controller;
      try {
        const sessionUserId = (await supabase?.auth.getSession())?.data.session?.user?.id;
        const uid = sessionUserId || getUserId();
        if (!uid || controller.signal.aborted) return;
        const encoded = encodeURIComponent(uid);
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]);
        const profile = apiFetch(`/api/profile?userId=${encoded}`, { signal })
          .then((res) => res.ok ? res.json() : null)
          .then((payload) => {
            if (!signal.aborted && payload?.user) setAgentProfile(payload.user);
          });
        const requests = [
          profile,
          apiFetch(`/api/assistant/sessions?userId=${encoded}`, { signal })
            .then((res) => res.ok ? res.json() : null)
            .then((payload) => {
              if (!signal.aborted && Array.isArray(payload?.sessions)) {
                setRecentSessions(payload.sessions.slice(0, 5));
              }
            }),
          apiFetch(`/api/notes?userId=${encoded}`, { signal })
            .then((res) => res.ok ? res.json() : null)
            .then((payload) => {
              if (!signal.aborted && Array.isArray(payload?.notes)) {
                setRecentNotes(payload.notes.slice(0, 5));
              }
            }),
        ];
        await Promise.allSettled(requests);
      } catch {
        // konteks opsional — tetap gunakan stats lokal & mode aktif
      }
    };

    void loadAgenticContext();
    window.addEventListener("eureka:profile-updated", loadAgenticContext);
    return () => {
      request?.abort();
      window.removeEventListener("eureka:profile-updated", loadAgenticContext);
    };
  }, []);

  useEffect(() => {
    setGreetingTick(0);
  }, [mode, effort]);

  useEffect(() => {
    if (workspace !== "chat" || draft.trim().length > 0 || openingChat || generation.busy) {
      return undefined;
    }
    const timer = window.setInterval(() => {
      setClientNow(new Date());
      setGreetingTick((prev) => prev + 1);
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [workspace, draft, openingChat, generation.busy]);
  useEffect(() => {
    if (generation.job?.status !== "done" || !generation.job.noteId) return;
    const noteId = generation.job.noteId;
    const timer = window.setTimeout(() => {
      router.push(`/dashboard-v2/note/${encodeURIComponent(noteId)}`);
    }, 1100);
    return () => window.clearTimeout(timer);
  }, [generation.job?.status, generation.job?.noteId, router]);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("mode") === "note") setMode("note");
    else if (params.get("workspace") === "study") setWorkspace("study");
    // Keep previously shared collection links working after the move.
    if (params.has("subject") || window.location.hash === "#dv2-notes-title") {
      router.replace("/dashboard-v2/catatan" + (params.has("subject") ? "?subject=" + encodeURIComponent(params.get("subject") || "") : ""));
    }
  }, [router]);
  function selectWorkspace(next: typeof workspace) {
    setWorkspace(next);
    const url = new URL(window.location.href);
    if (next === "study") {
      url.searchParams.delete("mode");
      url.searchParams.set("workspace", "study");
    } else {
      url.searchParams.delete("workspace");
    }
    window.history.replaceState(null, "", url);
  }

  const [chatAttachment, setChatAttachment] = useState<ChatAttachment | null>(null);
  const [preparingAttachment, setPreparingAttachment] = useState(false);
  const attachmentLock = useRef(false);

  async function attach(selected: FileList | null) {
    if (!selected?.length || generation.busy || chatLock.current) return;
    if (attachmentLock.current) return;
    const incoming = Array.from(selected);

    // Di mode Chat (`ask`), lampiran foto maupun dokumen (PDF, Word, PPT, Excel, teks)
    // TETAP berada di mode Chat — tidak otomatis pindah ke mode Note.
    if (mode === "ask") {
      if (incoming.length !== 1) {
        setInputError("Lampirkan satu foto atau dokumen untuk setiap pesan chat.");
        return;
      }
      attachmentLock.current = true;
      setPreparingAttachment(true);
      setInputError("");
      try {
        const attachment = await prepareChatAttachment(incoming[0]);
        setChatAttachment(attachment);
      } catch (error) {
        setInputError(error instanceof Error ? error.message : "File belum dapat dilampirkan.");
      } finally {
        attachmentLock.current = false;
        setPreparingAttachment(false);
      }
      return;
    }

    // Di mode Note (`note`), lampiran dokumen/audio/video disiapkan untuk pembuatan catatan.
    const images = incoming.filter(isChatImageFile);
    if (images.length) {
      setInputError("Lampiran foto hanya didukung di mode Chat. Pindah ke tab Chat untuk menanyakan gambar.");
      return;
    }
    if (files.length + incoming.length > 5) { setInputError("Lampirkan maksimal 5 file."); return; }
    if (incoming.some(file => !file.size || file.size > 4 * 1024 * 1024)) { setInputError("Setiap file harus berisi materi dan berukuran maksimal 4 MB."); return; }
    if (incoming.some(file => !/\.(pdf|doc|docx|ppt|pptx|xlsx|xls|csv|txt|md|rtf|odt|mp3|wav|m4a|ogg|flac|aac|mp4|webm|mov)$/i.test(file.name))) { setInputError("Gunakan dokumen PDF/Office/teks, audio, atau video yang didukung."); return; }
    setFiles(previous => [...previous, ...incoming]); setInputError("");
    if (!draft.trim()) setDraft("Buat catatan lengkap dari materi terlampir.");
  }
  function chooseNotePrompt(value: string) {
    if (generation.busy || chatLock.current) return;
    setMode("note");
    setChatAttachment(null);
    setInputError("");
    setDraft(value);
  }
  async function askMomo(question: string, connector?: string) {
    if ((!question && !chatAttachment) || chatLock.current || attachmentLock.current) return;
    chatLock.current = true;
    setOpeningChat(true);
    setInputError("");
    try {
      const userId = (await supabase?.auth.getSession())?.data.session?.user.id;
      if (!userId) throw new Error("Masuk ke akunmu untuk memulai percakapan.");
      const response = await apiFetch("/api/assistant/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId }),
      });
      const data = await response.json();
      if (!response.ok || typeof data.session?.id !== "string") {
        throw new Error(data.error || "Percakapan belum bisa dibuat.");
      }
      const defaultAttachPrompt = chatAttachment?.mimeType.startsWith("image/")
        ? "Tolong jelaskan isi gambar ini."
        : "Tolong ringkas dan jelaskan isi dokumen ini.";
      const pending: PendingPrompt = {
        prompt: question || defaultAttachPrompt,
        connector,
        attachment: chatAttachment,
        sessionId: data.session.id,
        speedMode: effort === "Kilat" ? "fast" : effort === "Mendalam" ? "deep" : "normal",
      };
      savePendingPrompt(pending);
      router.push(`/dashboard-v2/tanya-momo/${encodeURIComponent(data.session.id)}`);
    } catch (error) {
      chatLock.current = false;
      setOpeningChat(false);
      setInputError(error instanceof Error ? error.message : "Percakapan belum bisa dibuat.");
    }
  }
  function removeAttachment(index: number) {
    setFiles(previous => previous.filter((_, item) => item !== index));
    if (files.length === 1 && draft === "Buat catatan lengkap dari materi terlampir.") setDraft("");
  }
  const [noteRequest, setNoteRequest] = useState<{ prompt: string; files: File[] } | null>(null);
  function startConfiguredNote(prefs: NoteCreatePrefs) {
    if (!noteRequest || generation.busy) return;
    const request = noteRequest;
    setNoteRequest(null);
    const forChristmas = christmasCreating.current;
    christmasCreating.current = false;
    void generation.start(request.prompt, prefs, request.files, forChristmas);
  }
  const greetingInput = {
    userName: agentProfile?.name,
    now: clientNow ?? new Date(2026, 0, 1, 10, 0, 0),
    mode,
    effort,
    stats,
    recentNotes,
    recentSessions,
    profile: agentProfile,
    rotationIndex: greetingTick,
  };
  const greeting = clientNow
    ? selectAgenticGreeting(greetingInput)
    : {
        id: "ssr-default",
        eyebrow: "Momo AI",
        headline: "Mau belajar apa hari ini?",
        subline: "Tanya konsep, buat catatan, atau latihan soal.",
      };

  function triggerGreetingAction(action: GreetingAction) {
    if (action.href) {
      router.push(action.href);
      return;
    }
    if (action.prompt) {
      if (action.mode) setMode(action.mode);
      setInputError("");
      setDraft(action.prompt);
      requestAnimationFrame(() => {
        const input = document.querySelector<HTMLTextAreaElement>(".dv2-prompt .prompt-bar__input");
        input?.focus();
      });
    }
  }
  function submit(text: string, options?: {connector?: string}) {
    if (generation.busy || chatLock.current || attachmentLock.current) return;
    if (options?.connector) {
      if (!isPremium) { router.push("/dashboard-v2/pricing"); return; }
      void askMomo(text.trim(), options.connector);
      return;
    }
    if (mode === "ask") { void askMomo(text.trim()); return; }
    if (files.length) { setInputError(""); setNoteRequest({ prompt: text.trim() || "Buat catatan dari materi terlampir", files: [...files] }); return; }
    if (text.trim().length < 10) { setInputError("Ceritakan topikmu sedikit lebih lengkap, minimal 10 karakter."); return; }
    setInputError("");
    const topic = text.trim().replace(/^(buatkan|buat|bikin)\s+(catatan\s+)?(tentang\s+)?/i, "");
    if (topic.length < 10 || topic.length > 2000) { setInputError("Isi topik belajar antara 10 dan 2.000 karakter."); return; }
    setNoteRequest({ prompt: `Buat catatan tentang ${topic}`, files: [] });
  }
  return <div className="dv2 dv2-simple">
    <header className="dv2-topbar dv2-mode-topbar">
      <V2MobileSidebar desktop />
      <Link className="dv2-brand" href="/dashboard-v2"><Image src="/icons/momo-192.png" alt="" width={32} height={32} className="eureka-brand-mark" />eureka! <span>V2 · Beta</span></Link>
      <nav aria-label="Navigasi Dashboard V2" className="dv2-topnav"><Link href="/dashboard-v2/catatan"><FolderOpen trigger="none" size={16} />Catatan</Link><Link href="/dashboard-v2/tanya-momo"><MessageCircle trigger="none" size={16} />Tanya Momo</Link></nav>
      <div className="dv2-workspace-toggle" role="group" aria-label="Mode Eureka" data-workspace={workspace}>
        <span aria-hidden="true" />
        <button type="button" aria-pressed={workspace === "chat"} onClick={() => selectWorkspace("chat")}>Chat</button>
        <button type="button" aria-pressed={workspace === "study"} onClick={() => selectWorkspace("study")}>Belajar</button>
      </div>
      <div className="dv2-account"><PageTutorial guideId={workspace === "study" ? "study-mode" : "dashboard"} /><NotificationBell /><Link href="/dashboard-v2/aktivitas" className="dv2-stat dv2-streak"><Flame trigger="none" size={16} />{stats ? `${stats.streak} hari` : "Streak"}</Link><Link href="/dashboard-v2/profil" className="dv2-stat dv2-level"><Trophy trigger="none" size={16} />{stats ? `Level ${stats.level}` : "Profil"}</Link><Link href="/dashboard-v2/pricing" className="dv2-stat dv2-upgrade"><Crown trigger="none" size={16} />{isPremium ? "Pro" : "Upgrade"}</Link></div>
    </header>
    <main className="dv2-main">
      {noteRequest && <section className="dv2-note-options" aria-label="Atur catatan sebelum membuat"><NoteCreateWizardPanel prompt={noteRequest.prompt} onClose={() => { christmasCreating.current = false; setNoteRequest(null); }} onStart={startConfiguredNote} /></section>}
      {christmas.visible && !noteRequest && <ChristmasMission notes={recentNotes} onCreate={() => {
        if (generation.busy) return;
        generation.dismiss();
        christmasCreating.current = true;
        selectWorkspace("chat");
        setMode("note");
        requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>(".dv2-prompt textarea")?.focus());
      }} />}
      {!noteRequest && <Link href="/dashboard-v2/wrapped" className="wrapped-entry"><img src="/wrapped/wave.webp" width="44" height="44" alt="" /><span><strong>Eureka Wrapped 2026</strong><small>Lihat tahun belajarmu</small></span><ArrowUpRight size={22} aria-hidden /></Link>}
      <StudyMode active={workspace === "study"} />
      <section className="dv2-workspace" hidden={workspace === "study"} aria-labelledby="dv2-title">
        <div className="dv2-greeting">
          <div className="dv2-momo" data-momo-splash-target>
            {christmas.visible ? <SantaMomo /> : <MomoCompanion
              mode={effort === "Kilat" ? "fast" : effort === "Mendalam" ? "deep" : "normal"}
              thinking={openingChat}
              question={draft}
            />}
          </div>
          <div className="dv2-greeting-copy" key={greeting.id}>
            <span className="dv2-greeting-eyebrow">{greeting.eyebrow}</span>
            <h1 id="dv2-title">{greeting.headline}</h1>
            <p className="dv2-greeting-sub">{greeting.subline}</p>
          </div>
        </div>
        <div className="dv2-compose-area">
          {generation.job ? <PromptNoteProgress generation={generation} /> : <>
          {mode === "ask" && chatAttachment && (
            <div className="mb-3 flex items-center gap-3 rounded-xl border border-[var(--composer-border)] bg-[var(--v2-popover)] px-3 py-2" aria-label="Lampiran chat">
              {chatAttachment.mimeType.startsWith("image/") ? (
                <img src={chatAttachment.dataUrl} alt="Preview lampiran" className="h-12 w-12 shrink-0 rounded-lg object-cover" />
              ) : (
                <span className="dv2-attachment-logo" aria-hidden="true">
                  <DocumentLogo name={chatAttachment.filename} />
                </span>
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-[var(--v2-ink)]" title={chatAttachment.filename}>{chatAttachment.filename}</p>
                <p className="text-xs text-[var(--v2-muted)]">Dilampirkan untuk chat · tidak membuat catatan</p>
              </div>
              <button
                type="button"
                disabled={openingChat}
                aria-label="Hapus lampiran"
                title="Hapus lampiran"
                className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-[var(--v2-muted)] hover:text-[var(--v2-ink)]"
                onClick={() => setChatAttachment(null)}
              >
                <X size={15} />
              </button>
            </div>
          )}
          {preparingAttachment && <p role="status" className="mb-2 text-sm">Menyiapkan lampiran…</p>}
          {mode === "note" && files.length > 0 && <DocumentAttachments files={files} onRemove={removeAttachment} />}
          <div className="dv2-prompt">
            {christmas.visible && <ChristmasSnow paused={Boolean(draft.trim() || openingChat || generation.busy)} />}
            <PromptBar clearOnSend={false} hasExternalAttachment={mode === "ask" ? Boolean(chatAttachment) : files.length > 0} value={draft} onDraftChange={setDraft}
              placeholder={mode === "ask" ? (chatAttachment ? "Tanyakan sesuatu tentang file ini…" : "Tanya Momo apa saja…") : "Tulis topik atau tempel tautan materi…"}
              onSend={submit} disabled={openingChat || preparingAttachment} background="transparent" color="var(--v2-ink)"
              menuBackground="var(--v2-popover)" sparkColor="transparent" width={880}
              models={[]} efforts={["Kilat", "Seimbang", "Mendalam"]} defaultEffort={effort}
              onEffortChange={setEffort} commands={[]}
              leadingSlot={<div className="dv2-mode-slider" role="group" aria-label="Mode prompt" data-mode={mode}>
                <span className="dv2-mode-indicator" aria-hidden="true" />
                <button type="button" aria-pressed={mode === "ask"} disabled={openingChat}
                  onClick={() => { setMode("ask"); setInputError(""); }}>Chat</button>
                <button type="button" aria-pressed={mode === "note"} disabled={openingChat}
                  onClick={() => { setMode("note"); setChatAttachment(null); setInputError(""); }}>Note</button>
              </div>}
              voiceSlot={<SpeechInput userId={getUserId()} disabled={openingChat || generation.busy}
                  onText={text => { setInputError(""); setDraft(previous => previous + (previous && !/\s$/.test(previous) ? " " : "") + text); }}
                  onError={setInputError} />}
              sources={[
                ...(mode === "ask" && !openingChat ? [{
                  key: "momo-call",
                  name: "Panggilan Momo atau Lala",
                  description: !planLoading && !isPremium ? "Eureka Pro · Panggilan suara & kamera" : "Panggilan suara dan kamera untuk Lala",
                  icon: <PhoneCall size={16} />,
                  action: () => isPremium ? setCallOpen("default") : router.push("/dashboard-v2/pricing"),
                }] : []),
                {
                  key: "upload",
                  name: mode === "ask" ? "Lampirkan file ke chat" : "Unggah materi",
                  description: mode === "ask" ? "Foto, PDF, Word, Excel, atau teks untuk ditanyakan" : "PDF, dokumen, slide, audio, atau video untuk catatan",
                  icon: <Upload size={16} />,
                },
                { key: "web", name: "Tautan web", description: "Ringkas artikel menjadi catatan", icon: <Globe trigger="none" size={16} /> },
                { key: "youtube", name: "YouTube", description: "Pelajari isi video", icon: <span className="dv2-youtube-logo" aria-hidden="true" /> },
              ]}
              onAttach={() => fileInput.current?.click()}
              onSourceSelect={source => source.key === "upload" ? fileInput.current?.click() : chooseNotePrompt(`Buat catatan dari ${source.key === "youtube" ? "video YouTube" : "artikel web"}: `)} />
          </div>

        {inputError && <p className="dv2-error" role="alert">{inputError}</p>}
        {openingChat && <p className="dv2-chat-opening" role="status">Membuka percakapan…</p>}
        </>}
        </div>
        {!generation.job && <AiDisclaimer />}
        {clientNow && !openingChat && !generation.busy && (greeting.primaryAction || greeting.secondaryAction) && (
          <div className="dv2-agentic-actions" aria-label="Rekomendasi langkah belajar">
            {greeting.primaryAction && (
              <button
                type="button"
                className="dv2-agentic-chip is-primary"
                onClick={() => triggerGreetingAction(greeting.primaryAction!)}
              >
                <span>{greeting.primaryAction.label}</span>
                <ArrowUpRight size={13} aria-hidden="true" />
              </button>
            )}
            {greeting.secondaryAction && (
              <button
                type="button"
                className="dv2-agentic-chip"
                onClick={() => triggerGreetingAction(greeting.secondaryAction!)}
              >
                <span>{greeting.secondaryAction.label}</span>
                <ArrowUpRight size={13} aria-hidden="true" />
              </button>
            )}
          </div>
        )}

      </section>

    </main>
    <ProfileChecklist />
    <CourseIntroBanner paused={Boolean(callOpen || openingChat || generation.busy || workspace === "study")} />
    {isPremium && <CallIntroBanner paused={Boolean(callOpen || openingChat || generation.busy || workspace === "study")} onTry={() => setCallOpen("chat")} />}
    <AiCallModal open={callOpen !== null} chat={callOpen === "chat"} onClose={() => setCallOpen(null)} />
    <input
      ref={fileInput}
      className="sr-only"
      type="file"
      multiple={mode === "note"}
      aria-label={mode === "ask" ? "Lampirkan file untuk chat" : "Lampirkan materi catatan"}
      accept={mode === "ask" ? CHAT_ACCEPT_TYPES : ".pdf,.doc,.docx,.ppt,.pptx,.xlsx,.xls,.csv,.txt,.md,.rtf,.odt,.mp3,.wav,.m4a,.ogg,.flac,.aac,.mp4,.webm,.mov"}
      onChange={event => { void attach(event.target.files); event.target.value = ""; }}
    />
  </div>;
}
