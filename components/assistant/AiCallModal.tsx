"use client";

import { useEffect, useRef, useState } from "react";
import { VoiceBeam } from "voice-glow";
import { ArrowUp, ChevronRight, List, Mic, MicOff, PenTool, PhoneOff, SlidersHorizontal, Video, VideoOff, X } from "lucide-react";
import { apiFetch } from "@/lib/apiClient";
import { readCallEvents } from "@/lib/audio/callReply";
import { playCallSound } from "@/lib/sound/cuelume";
import { useMomoCall, type CallProvider } from "./useMomoCall";
import "./momo-call.css";
import "./call-teaching-board.css";
import VoiceAssistantCard from "./VoiceAssistantCard";
import LalaAvatar from "./LalaAvatar";
import LalaCallVideo from "./LalaCallVideo";
import AiLiveCanvas from "@/components/canvas/AiLiveCanvas";
import type { LiveBoardScene } from "@/lib/canvas/liveBoardSchema";
import type { StudyCallContext } from "@/lib/audio/studyCallContext";
import StudyClipPlayer from "@/components/dashboard/StudyClipPlayer";

const LALA_PROMPT_COLORS = ["#b39cf9", "#d6b9fa", "#8c68d7", "#c6b5ee", "#e2d9fa"];
const TRIVIAL_UTTERANCE = /^(halo|hai|hei|hi|hello|oke|ok|siap|baik|terima kasih|makasih|sama-sama|sampai jumpa|dadah)\b/i;

type BoardPage = { id: number; scene: LiveBoardScene; incremental: boolean };
type BoardEvent = { type: "board"; board: LiveBoardScene } | { type: "done" | "error" };

const labels = {
  permission: "Menunggu izin mikrofon…",
  connecting: "Menghubungkan…",
};

function CallScreen({ onClose, chat, studyContext, initialVideo = false, initialBoard = false }: { onClose: () => void; chat: boolean; studyContext?: StudyCallContext; initialVideo?: boolean; initialBoard?: boolean }) {
  const opened = useRef(false);
  const dismissed = useRef(false);

  function dismiss() {
    if (dismissed.current) return;
    dismissed.current = true;
    playCallSound("close");
    onClose();
  }

  const { phase, muted, error, transcript, reply, backup, level, start, stop, toggleMute,
    workspaceLinks, workspaceLoading, deleteTitle, confirmWorkspaceDelete, turns, showCurrent, sendText, sendVideoFrame, studyVideo, speakerLevel } = useMomoCall(dismiss);
  const waiting = phase === "permission" || phase === "connecting";
  const dialog = useRef<HTMLDialogElement>(null);
  const thread = useRef<HTMLDivElement>(null);
  const followThread = useRef(true);
  const [draft, setDraft] = useState("");
  const [settings, setSettings] = useState(false);
  const [captions, setCaptions] = useState(true);
  const [boardEnabled, setBoardEnabled] = useState(initialBoard);
  const [boardTranscript, setBoardTranscript] = useState(false);
  const [boardFailed, setBoardFailed] = useState(false);
  const [boardAttempt, setBoardAttempt] = useState(0);
  const [boardPages, setBoardPages] = useState<BoardPage[]>([]);
  const [selectedBoardId, setSelectedBoardId] = useState<number | null>(null);
  const nextBoardId = useRef(0);
  const lastBoardPage = useRef<{ key: string; id: number } | null>(null);
  const [boardLoading, setBoardLoading] = useState(false);
  const lastBoardKey = useRef("");
  const boardAbort = useRef<AbortController | null>(null);
  const [provider, setProvider] = useState<CallProvider | null>(null);
  const [lalaAvailable, setLalaAvailable] = useState<boolean | null>();
  const [videoEnabled, setVideoEnabled] = useState(false);
  const canUseVideo = provider === "lala" && !waiting && phase !== "idle";
  const videoCall = videoEnabled && canUseVideo;
  const showLiveBoard = boardEnabled && !videoCall;
  const selectedBoard = boardPages.find(page => page.id === selectedBoardId) ?? boardPages.at(-1);
  const selectedBoardIndex = selectedBoard ? boardPages.indexOf(selectedBoard) : -1;
  const workspaceVisible = Boolean(deleteTitle || workspaceLoading || workspaceLinks.length || error);
  const name = provider === "lala" ? "Lala" : "Momo";
  const showLalaInTranscript = provider === "lala" && (chat || showLiveBoard)
    && captions && !videoCall && (!showLiveBoard || boardTranscript || workspaceVisible);
  let lastAnswerIndex = turns.length - 1;
  while (lastAnswerIndex >= 0 && !turns[lastAnswerIndex].answer) lastAnswerIndex--;
  const status = phase === "idle" ? `Bicara dengan ${name}`
    : phase === "listening" ? (muted ? "Mikrofon dimatikan" : `${name} mendengarkan`)
    : phase === "thinking" ? `${name} sedang berpikir`
    : phase === "searching" ? `${name} sedang mencari informasi…`
    : phase === "working" ? (deleteTitle ? "Lala menunggu konfirmasi" : "Lala sedang mengerjakan permintaanmu…")
    : phase === "speaking" ? `${name} sedang berbicara`
    : labels[phase];

  useEffect(() => {
    const element = thread.current;
    if ((chat || boardTranscript) && followThread.current && element) element.scrollTop = element.scrollHeight;
  }, [chat, boardTranscript, turns, transcript, reply, captions, workspaceLinks, workspaceLoading, deleteTitle, error]);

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
      setBoardTranscript(false);
    }
    setBoardEnabled(enabled);
  }

  const currentAnswer = reply.trim();
  const latestTurn = turns.at(-1);
  const boardQuestion = (currentAnswer ? transcript : latestTurn?.question)?.trim() ?? "";
  const openingBoard = initialBoard && studyContext && !transcript.trim()
    && !turns.some(turn => Boolean(turn.question.trim()));
  const boardAnswer = openingBoard ? studyContext.material.slice(-3500) : currentAnswer || latestTurn?.answer.trim() || "";
  const boardReady = boardAnswer.length >= (phase === "speaking" ? 95 : 65)
    && (Boolean(boardQuestion || studyContext) || !TRIVIAL_UTTERANCE.test(boardAnswer));
  // Keep the key stable while the same answer grows and moves into the transcript.
  const boardKey = openingBoard ? `materi:${studyContext.title}` : boardReady ? boardAnswer.slice(0, 64) : "";
  const boardInput = useRef({ question: boardQuestion, answer: boardAnswer });
  useEffect(() => {
    boardInput.current = { question: boardQuestion, answer: boardAnswer };
  }, [boardQuestion, boardAnswer]);

  useEffect(() => {
    if (!showLiveBoard || !provider || !boardKey || boardKey === lastBoardKey.current) return;
    const timer = window.setTimeout(() => {
      lastBoardKey.current = boardKey;
      boardAbort.current?.abort();
      const controller = new AbortController();
      const pageId = lastBoardPage.current?.key === boardKey ? lastBoardPage.current.id : ++nextBoardId.current;
      lastBoardPage.current = { key: boardKey, id: pageId };
      boardAbort.current = controller;
      setBoardLoading(true);
      setBoardFailed(false);

      function update(scene: LiveBoardScene, incremental: boolean) {
        if (controller.signal.aborted) return;
        setBoardPages(previous => {
          const page = { id: pageId, scene, incremental };
          return previous.some(item => item.id === pageId)
            ? previous.map(item => item.id === pageId ? page : item)
            : [...previous, page].slice(-12);
        });
      }

      void apiFetch("/api/call", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "draw-board", stream: true, ...boardInput.current, studyContext }),
        signal: controller.signal,
      }).then(async response => {
        if (!response.ok) throw new Error("Papan tidak tersedia");
        if (!response.headers.get("content-type")?.includes("application/x-ndjson")) {
          const { board } = await response.json() as { board?: LiveBoardScene };
          if (!board) throw new Error("Papan kosong");
          update(board, false);
          return;
        }
        let completed = false;
        await readCallEvents<BoardEvent>(response, event => {
          if (event.type === "board") update(event.board, true);
          if (event.type === "done") completed = true;
        });
        if (!completed) throw new Error("Papan terputus");
      }).catch(() => {
        if (!controller.signal.aborted) setBoardFailed(true);
      }).finally(() => {
        if (!controller.signal.aborted) setBoardLoading(false);
      });
    }, 180);
    return () => window.clearTimeout(timer);
  }, [boardAttempt, boardKey, provider, showLiveBoard, studyContext]);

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
      <h2 id="momo-call-title">{initialVideo ? "Jelaskan lewat video" : initialBoard ? "Pilih tutor untuk papan belajar" : "Mau ngobrol dengan siapa?"}</h2>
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

  return <dialog className={`momo-call${!videoCall ? " has-voice-card" : ""}${chat || showLiveBoard ? " is-chat-call" : ""}${videoCall ? " is-video-call" : ""}${showLiveBoard ? " has-live-board" : ""}`} data-provider={provider} ref={dialog} aria-labelledby="momo-call-title"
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
        {showLiveBoard && <button type="button" className={`momo-call-settings${boardTranscript ? " is-active" : ""}`}
          aria-label={boardTranscript ? "Sembunyikan transkrip" : "Buka transkrip panggilan"} aria-pressed={boardTranscript}
          onClick={() => setBoardTranscript(value => !value)}><List size={18} aria-hidden="true" /></button>}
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
      captions={captions} transcript={transcript} reply={reply} level={level} speakerLevel={speakerLevel} onMic={micAction} compact={chat || showLiveBoard} hideIdentity={showLalaInTranscript} />}
    {showLiveBoard && <section className="call-teaching-board" aria-label="Papan belajar realtime">
      <div className="call-teaching-toolbar">
        <strong>Papan belajar</strong>
        <div className="call-teaching-navigation">
          {boardPages.length > 0 && <>
            <button type="button" disabled={selectedBoardIndex <= 0} aria-label="Papan sebelumnya"
              onClick={() => setSelectedBoardId(boardPages[selectedBoardIndex - 1].id)}><ChevronRight className="call-teaching-previous" size={17} /></button>
            <span>{selectedBoardIndex + 1}/{boardPages.length}</span>
            <button type="button" disabled={selectedBoardIndex >= boardPages.length - 1} aria-label="Papan berikutnya"
              onClick={() => setSelectedBoardId(boardPages[selectedBoardIndex + 1].id)}><ChevronRight size={17} /></button>
            {selectedBoardId !== null && <button type="button" onClick={() => setSelectedBoardId(null)}>Ikuti terbaru</button>}
          </>}
        </div>
      </div>
      <div className="call-teaching-content">
        {selectedBoard && <AiLiveCanvas key={`${selectedBoard.id}-${boardAttempt}`} scene={selectedBoard.scene} incremental={selectedBoard.incremental} />}
        {!selectedBoard && !boardFailed && <div className="call-teaching-empty">
          {captions && reply.trim()
            ? <p>{reply.trim().slice(0, 300)}{reply.trim().length > 300 ? "…" : ""}</p>
            : <p>{waiting ? `Menghubungkan ke ${name}…` : "Ketik atau tanyakan konsep untuk digambar di sini."}</p>}
        </div>}
        {boardLoading && <div className="momo-call-work-progress" role="status">
          <span className="momo-call-work-spinner" aria-hidden="true" />
          <span>{selectedBoard ? "Menambahkan tahap gambar…" : "Menyiapkan sketsa…"}</span>
        </div>}
        {boardFailed && <div className="momo-call-work-progress">
          <span role="status">Sketsa belum selesai.</span>
          <button type="button" className="momo-call-board-retry" onClick={() => {
            lastBoardKey.current = "";
            setBoardAttempt(attempt => attempt + 1);
          }}>Coba lagi</button>
        </div>}
      </div>
    </section>}
    <div className="momo-call-text" data-board-transcript={boardTranscript} ref={thread} hidden={videoCall && !workspaceVisible && !studyVideo} aria-label={chat && !videoCall ? "Transkrip panggilan" : undefined}
      onScroll={chat ? event => {
        const el = event.currentTarget;
        followThread.current = el.scrollHeight - el.scrollTop - el.clientHeight < 56;
      } : undefined}
      data-workspace={workspaceVisible}>
      {studyVideo && <StudyClipPlayer video={studyVideo} quiet />}
      {(chat || showLiveBoard) && captions && !videoCall && <>
        {turns.map((turn, index) => <div className="momo-call-turn" key={index}>
          {turn.question && <p className="momo-call-user" aria-label="Kamu">{turn.question}</p>}
          {turn.answer && <CallResponse name={name} text={turn.answer}
            speakerLevel={phase === "speaking" && !showCurrent && index === lastAnswerIndex && showLalaInTranscript ? speakerLevel : undefined} />}
        </div>)}
        {showCurrent && <div className="momo-call-turn">
          {transcript && <p className="momo-call-user" aria-label="Kamu">{transcript}</p>}
          {reply && <CallResponse name={name} text={reply}
            speakerLevel={phase === "speaking" && showLalaInTranscript ? speakerLevel : undefined} />}
        </div>}
      </>}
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
      if ((chat || showLiveBoard) && sendText(draft)) { followThread.current = true; setDraft(""); }
    }}>
      {(chat || showLiveBoard) && provider === "lala" && <VoiceBeam className="momo-call-prompt-aura"
        type="pill" theme="dark" colors={LALA_PROMPT_COLORS} idle={0}
        active={phase !== "idle"} processing={["thinking", "searching", "working", "connecting"].includes(phase)}
        level={phase === "speaking" || (phase === "listening" && !muted) ? level : 0}
        aria-hidden="true">{null}</VoiceBeam>}
      {(chat || showLiveBoard) && <>
        <input aria-label="Ketik pesan saat panggilan" placeholder="Ketik pesan…" value={draft}
          maxLength={2000} onChange={event => setDraft(event.target.value)} />
        {draft.trim() && <button type="submit" className="momo-call-control momo-call-send"
          disabled={phase !== "listening"} aria-label="Kirim pesan"><ArrowUp size={19} aria-hidden="true" /></button>}
      </>}
      {provider === "lala" && <button type="button" className="momo-call-control momo-call-camera"
        disabled={!canUseVideo} aria-pressed={videoCall}
        aria-label={videoCall ? "Matikan kamera" : "Aktifkan kamera"}
        title={videoCall ? "Matikan kamera" : "Aktifkan kamera untuk menunjukkan soal"}
        onClick={() => {
          if (!videoEnabled && boardEnabled) changeBoard(false);
          setVideoEnabled(value => !value);
        }}>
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

function CallResponse({ name, text, speakerLevel }: { name: string; text: string; speakerLevel?: () => number }) {
  if (name !== "Lala") return <p className="momo-call-response" aria-label={name}>{text}</p>;

  return <div className="momo-call-response is-lala">
    <LalaAvatar speakerLevel={speakerLevel} />
    <p aria-label="Lala">{text}</p>
  </div>;
}

export default function AiCallModal({ open, onClose, chat = false, studyContext, initialVideo = false, initialBoard = false }: { open: boolean; onClose: () => void; chat?: boolean; studyContext?: StudyCallContext; initialVideo?: boolean; initialBoard?: boolean }) {
  return open ? <CallScreen onClose={onClose} chat={chat} studyContext={studyContext} initialVideo={initialVideo} initialBoard={initialBoard} /> : null;
}
