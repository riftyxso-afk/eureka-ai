"use client";

import { useEffect, useRef, useState } from "react";
import { VoiceBeam } from "voice-glow";
import { ArrowUp, ChevronRight, Mic, MicOff, PenTool, PhoneOff, SlidersHorizontal, Video, VideoOff, X } from "lucide-react";
import { apiFetch } from "@/lib/apiClient";
import { playCallSound } from "@/lib/sound/cuelume";
import { useMomoCall, type CallProvider } from "./useMomoCall";
import "./momo-call.css";
import VoiceAssistantCard from "./VoiceAssistantCard";
import LalaCallVideo from "./LalaCallVideo";
import AiLiveCanvas from "@/components/canvas/AiLiveCanvas";
import type { LiveBoardScene } from "@/lib/canvas/liveBoardSchema";
import type { StudyCallContext } from "@/lib/audio/studyCallContext";
import StudyClipPlayer from "@/components/dashboard/StudyClipPlayer";

const LALA_PROMPT_COLORS = ["#b39cf9", "#d6b9fa", "#8c68d7", "#c6b5ee", "#e2d9fa"];
const TRIVIAL_UTTERANCE = /^(halo|hai|hei|hi|hello|oke|ok|siap|baik|terima kasih|makasih|sama-sama|sampai jumpa|dadah)\b/i;

const labels = {
  permission: "Menunggu izin mikrofon…",
  connecting: "Menghubungkan…",
};

function CallScreen({ onClose, chat, studyContext, initialVideo = false }: { onClose: () => void; chat: boolean; studyContext?: StudyCallContext; initialVideo?: boolean }) {
  const opened = useRef(false);
  const dismissed = useRef(false);

  function dismiss() {
    if (dismissed.current) return;
    dismissed.current = true;
    playCallSound("close");
    onClose();
  }

  const { phase, muted, error, transcript, reply, backup, level, start, stop, toggleMute,
    workspaceLinks, workspaceLoading, deleteTitle, confirmWorkspaceDelete, turns, showCurrent, sendText, sendVideoFrame, studyVideo } = useMomoCall(dismiss);
  const waiting = phase === "permission" || phase === "connecting";
  const dialog = useRef<HTMLDialogElement>(null);
  const thread = useRef<HTMLDivElement>(null);
  const followThread = useRef(true);
  const [draft, setDraft] = useState("");
  const [settings, setSettings] = useState(false);
  const [captions, setCaptions] = useState(true);
  const [boardEnabled, setBoardEnabled] = useState(false);
  const [boardFailed, setBoardFailed] = useState(false);
  const [boardAttempt, setBoardAttempt] = useState(0);
  const [boardScene, setBoardScene] = useState<LiveBoardScene | null>(null);
  const [boardLoading, setBoardLoading] = useState(false);
  const lastBoardKey = useRef("");
  const boardAbort = useRef<AbortController | null>(null);
  const [provider, setProvider] = useState<CallProvider | null>(null);
  const [lalaAvailable, setLalaAvailable] = useState<boolean | null>();
  const [videoEnabled, setVideoEnabled] = useState(false);
  const canUseVideo = provider === "lala" && !waiting && phase !== "idle";
  const videoCall = videoEnabled && canUseVideo;
  const showLiveBoard = boardEnabled && !videoCall && Boolean(boardScene || boardLoading || boardFailed);
  const workspaceVisible = Boolean(deleteTitle || workspaceLoading || workspaceLinks.length || error);
  const name = provider === "lala" ? "Lala" : "Momo";
  const status = phase === "idle" ? `Bicara dengan ${name}`
    : phase === "listening" ? (muted ? "Mikrofon dimatikan" : `${name} mendengarkan`)
    : phase === "thinking" ? `${name} sedang berpikir`
    : phase === "searching" ? `${name} sedang mencari informasi…`
    : phase === "working" ? (deleteTitle ? "Lala menunggu konfirmasi" : "Lala sedang mengerjakan permintaanmu…")
    : phase === "speaking" ? `${name} sedang berbicara`
    : labels[phase];

  useEffect(() => {
    const element = thread.current;
    if (chat && followThread.current && element) element.scrollTop = element.scrollHeight;
  }, [chat, turns, transcript, reply, captions, workspaceLinks, workspaceLoading, deleteTitle, error]);

  useEffect(() => {
    const controller = new AbortController();
    void apiFetch("/api/call/session", { signal: controller.signal })
      .then(async response => response.ok ? (await response.json()).lala === true : null)
      .then(value => { if (!controller.signal.aborted) setLalaAvailable(value); })
      .catch(() => { if (!controller.signal.aborted) setLalaAvailable(null); });
    return () => controller.abort();
  }, []);

  function changeBoard(enabled: boolean) {
    if (!enabled) {
      boardAbort.current?.abort();
      lastBoardKey.current = "";
      setBoardLoading(false);
      setBoardFailed(false);
      setBoardScene(null);
    }
    setBoardEnabled(enabled);
  }

  // Susun sketsa setelah pengguna membuka papan dan ada materi untuk digambar.
  useEffect(() => {
    if (!boardEnabled || !provider || videoCall) return;
    const latestTurn = turns[turns.length - 1];
    const activeReply = reply.trim();
    const activeQuestion = transcript.trim();
    const candidateAnswer =
      activeReply.length >= 42 ? activeReply : (latestTurn?.answer?.trim() ?? "");
    const candidateQuestion =
      activeReply.length >= 42 ? activeQuestion : (latestTurn?.question?.trim() ?? "");

    if (candidateAnswer.length < 90) return;
    if (!candidateQuestion && candidateAnswer.length < 180 && TRIVIAL_UTTERANCE.test(candidateAnswer)) return;

    // Kunci berdasarkan awal jawaban agar tidak spam saat streaming token demi token
    const key = `${candidateQuestion.slice(0, 60)}::${candidateAnswer.slice(0, 64)}`;
    if (key === lastBoardKey.current) return;

    const timer = window.setTimeout(() => {
      if (key === lastBoardKey.current) return;
      lastBoardKey.current = key;
      boardAbort.current?.abort();
      const controller = new AbortController();
      boardAbort.current = controller;
      setBoardLoading(true);
      setBoardFailed(false);
      void apiFetch("/api/call", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "draw-board",
          question: candidateQuestion,
          answer: candidateAnswer,
          studyContext,
        }),
        signal: controller.signal,
      })
        .then(async (res) => (res.ok ? ((await res.json()) as { board?: LiveBoardScene }).board ?? null : null))
        .then((nextBoard) => {
          if (controller.signal.aborted) return;
          if (nextBoard) setBoardScene(nextBoard);
          else setBoardFailed(true);
        })
        .catch(() => { if (!controller.signal.aborted) setBoardFailed(true); })
        .finally(() => {
          if (!controller.signal.aborted) setBoardLoading(false);
        });
    }, phase === "speaking" ? 550 : 220);

    return () => window.clearTimeout(timer);
  }, [boardAttempt, boardEnabled, provider, videoCall, reply, transcript, turns, phase, studyContext]);

  useEffect(() => () => { boardAbort.current?.abort(); }, []);

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) {
      element.showModal();
      if (!opened.current) {
        opened.current = true;
        playCallSound("open");
      }
    }
    return () => { if (element?.open) element.close(); };
  }, []);


  function end() {
    stop();
    dismiss();
  }

  function micAction() {
    if (phase === "idle" && provider) {
      setVideoEnabled(initialVideo && provider === "lala");
      void start(provider, studyContext);
    } else toggleMute();
  }

  function choose(choice: CallProvider) {
    if (provider || (initialVideo && choice !== "lala") || (choice === "lala" && lalaAvailable !== true)) return;
    setProvider(choice);
    setVideoEnabled(initialVideo && choice === "lala");
    void start(choice, studyContext);
  }

  if (!provider) return <dialog className="momo-call is-choosing" ref={dialog} aria-labelledby="momo-call-title"
    onCancel={event => { event.preventDefault(); end(); }}>
    <header className="momo-call-header">
      <h2 id="momo-call-title">{initialVideo ? "Jelaskan lewat video" : "Mau ngobrol dengan siapa?"}</h2>
      <button type="button" className="momo-call-settings" aria-label="Tutup pilihan" onClick={end}>
        <X size={22} aria-hidden="true" />
      </button>
    </header>
    <div className="momo-call-choice">
      {studyContext && <p className="momo-call-topic">Melanjutkan: <strong>{studyContext.title}</strong><br />Materi chat ikut dibawa, jadi kamu tidak perlu mengulang topiknya.</p>}
      {initialVideo && <p>Kamera tersedia bersama Lala. Izinkan kamera setelah panggilan terhubung untuk menunjukkan soal.</p>}
      <div className="momo-call-picker" role="group" aria-label="Teman bicara">
        {!initialVideo && <button type="button" onClick={() => choose("momo")}>
          <span className="momo-call-swatch" aria-hidden="true" />
          <span className="momo-call-option-copy"><strong>Momo</strong><small>Bantu kamu memahami topik langkah demi langkah.</small></span>
          <ChevronRight className="momo-call-option-arrow" size={18} aria-hidden="true" />
        </button>}
        <button type="button" disabled={lalaAvailable !== true} onClick={() => choose("lala")}>
          <span className="momo-call-swatch is-lala" aria-hidden="true" />
          <span className="momo-call-option-copy"><strong>Lala</strong><small>Jawaban cepat. Bisa bantu melihat soal lewat kamera.</small></span>
          <ChevronRight className="momo-call-option-arrow" size={18} aria-hidden="true" />
        </button>
      </div>
      {lalaAvailable !== true && <p role="status">
        {lalaAvailable === undefined ? "Memeriksa ketersediaan Lala…" : "Lala sedang tidak tersedia."}
      </p>}
    </div>
  </dialog>;

  return <dialog className={`momo-call${!videoCall ? " has-voice-card" : ""}${chat ? " is-chat-call" : ""}${videoCall ? " is-video-call" : ""}${showLiveBoard ? " has-live-board" : ""}`} data-provider={provider} ref={dialog} aria-labelledby="momo-call-title"
    onCancel={event => { event.preventDefault(); end(); }}>
    <header className="momo-call-header">
      <h2 id="momo-call-title">{videoCall ? "Panggilan video" : "Panggilan"} {name}</h2>
      <div className="momo-call-header-actions">
        {!videoCall && (
          <button
            type="button"
            className={`momo-call-settings${boardEnabled ? " is-active" : ""}`}
            aria-label={boardEnabled ? "Sembunyikan papan gambar AI" : "Aktifkan papan gambar AI"}
            aria-pressed={boardEnabled}
            title="Papan gambar realtime AI"
            onClick={() => changeBoard(!boardEnabled)}
          >
            <PenTool size={17} aria-hidden="true" />
          </button>
        )}
        <button type="button" className="momo-call-settings" aria-label="Pengaturan panggilan"
          aria-expanded={settings} aria-controls="momo-call-settings-panel" onClick={() => setSettings(value => !value)}>
          <SlidersHorizontal size={18} aria-hidden="true" />
        </button>
      </div>
      {settings && <div className="momo-call-settings-panel" id="momo-call-settings-panel">
        <label><input type="checkbox" checked={captions} onChange={event => setCaptions(event.target.checked)} /> Tampilkan transkrip</label>
        <label><input type="checkbox" checked={boardEnabled} onChange={event => changeBoard(event.target.checked)} /> Papan gambar realtime AI</label>
      </div>}
    </header>
    {videoCall ? <LalaCallVideo status={status} caption={captions ? reply : ""} phase={phase}
      level={level} sendFrame={sendVideoFrame} /> : <VoiceAssistantCard name={name} phase={phase} status={status} muted={muted} waiting={waiting}
      captions={captions} transcript={transcript} reply={reply} level={level} onMic={micAction} compact={chat || showLiveBoard} />}
    <div className="momo-call-text" ref={thread} hidden={videoCall && !workspaceVisible && !studyVideo} aria-label={chat && !videoCall ? "Transkrip panggilan" : undefined}
      onScroll={chat ? event => {
        const el = event.currentTarget;
        followThread.current = el.scrollHeight - el.scrollTop - el.clientHeight < 56;
      } : undefined}
      data-workspace={Boolean(deleteTitle || workspaceLoading || workspaceLinks.length)}>
      {studyVideo && <StudyClipPlayer video={studyVideo} quiet />}
      {chat && captions && !videoCall && <>
        {turns.map((turn, index) => <div className="momo-call-turn" key={index}>
          {turn.question && <p className="momo-call-user" aria-label="Kamu">{turn.question}</p>}
          {turn.answer && <p className="momo-call-response" aria-label={name}>{turn.answer}</p>}
        </div>)}
        {showCurrent && <div className="momo-call-turn">
          {transcript && <p className="momo-call-user" aria-label="Kamu">{transcript}</p>}
          {reply && <p className="momo-call-response" aria-label={name}>{reply}</p>}
        </div>}
      </>}
      {showLiveBoard && <div className="momo-call-board">
        {boardLoading && <div className="momo-call-work-progress" role="status">
          <span className="momo-call-work-spinner" aria-hidden="true" />
          <span>Menyiapkan sketsa…</span>
        </div>}
        {boardFailed && <div className="momo-call-work-progress">
          <span role="status">Sketsa belum bisa dibuat.</span>
          <button type="button" className="momo-call-board-retry" onClick={() => {
            lastBoardKey.current = "";
            setBoardAttempt(attempt => attempt + 1);
          }}>Coba lagi</button>
        </div>}
        {boardScene && <AiLiveCanvas scene={boardScene} compact autoDurationMs={5800} />}
      </div>}
      {deleteTitle && <div className="momo-call-confirm" role="group" aria-label="Konfirmasi hapus catatan">
        <p>Hapus catatan <strong>{deleteTitle}</strong>?</p>
        <div>
          <button type="button" onClick={() => confirmWorkspaceDelete(false)}>Batal</button>
          <button type="button" onClick={() => confirmWorkspaceDelete(true)}>Hapus catatan</button>
        </div>
      </div>}
      {workspaceLoading && !deleteTitle && <div className="momo-call-work-progress" role="status">
        <span className="momo-call-work-spinner" aria-hidden="true" />
        <span>{workspaceLoading}</span>
      </div>}
      {error && <p className="momo-call-error" role="alert">{error}</p>}
      {!error && phase === "idle" && <p>Ketuk mikrofon untuk mulai ngobrol.</p>}
      {backup && !error && phase === "listening" && !muted && !transcript && <p>Bicara lalu jeda sebentar agar Momo bisa menjawab.</p>}
      {workspaceLinks.length > 0 && <p className="momo-call-result-hint">Buka hasilnya kapan saja, atau lanjut ngobrol di sini.</p>}
      {workspaceLinks.map(link => <a key={link.href} href={link.href} className="momo-call-result-link"
        onClick={event => { if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) end(); }}>
        <span><strong>{link.label}</strong><small>{link.title}</small></span>
        <ChevronRight size={17} aria-hidden="true" />
      </a>)}
    </div>
    <form className="momo-call-controls" onSubmit={event => {
      event.preventDefault();
      if (chat && sendText(draft)) { followThread.current = true; setDraft(""); }
    }}>
      {chat && provider === "lala" && <VoiceBeam className="momo-call-prompt-aura"
        type="pill" theme="dark" colors={LALA_PROMPT_COLORS} idle={0}
        active={phase !== "idle"} processing={["thinking", "searching", "working", "connecting"].includes(phase)}
        level={phase === "speaking" || (phase === "listening" && !muted) ? level : 0}
        aria-hidden="true">{null}</VoiceBeam>}
      {chat && <>
        <input aria-label="Ketik pesan saat panggilan" placeholder="Ketik pesan…" value={draft}
          maxLength={2000} onChange={event => setDraft(event.target.value)} />
        {draft.trim() && <button type="submit" className="momo-call-control momo-call-send"
          disabled={phase !== "listening"} aria-label="Kirim pesan"><ArrowUp size={19} aria-hidden="true" /></button>}
      </>}
      {provider === "lala" && <button type="button" className="momo-call-control momo-call-camera"
        disabled={!canUseVideo} aria-pressed={videoCall}
        aria-label={videoCall ? "Matikan kamera" : "Aktifkan kamera"}
        title={videoCall ? "Matikan kamera" : "Aktifkan kamera untuk menunjukkan soal"}
        onClick={() => setVideoEnabled(value => !value)}>
        {videoCall ? <Video size={21} aria-hidden="true" /> : <VideoOff size={21} aria-hidden="true" />}
      </button>}
      {videoCall && <button type="button" disabled={waiting} className="momo-call-control"
        aria-label={muted ? "Aktifkan mikrofon" : "Bisukan mikrofon"} aria-pressed={muted} onClick={micAction}>
        {muted ? <MicOff size={21} aria-hidden="true" /> : <Mic size={21} aria-hidden="true" />}
      </button>}
      <button type="button" className="momo-call-control" onClick={end} title="Akhiri panggilan" aria-label="Akhiri panggilan">
        {videoCall ? <PhoneOff size={20} aria-hidden="true" /> : <X size={22} aria-hidden="true" />}
      </button>
    </form>
  </dialog>;
}

export default function AiCallModal({ open, onClose, chat = false, studyContext, initialVideo = false }: { open: boolean; onClose: () => void; chat?: boolean; studyContext?: StudyCallContext; initialVideo?: boolean }) {
  return open ? <CallScreen onClose={onClose} chat={chat} studyContext={studyContext} initialVideo={initialVideo} /> : null;
}
