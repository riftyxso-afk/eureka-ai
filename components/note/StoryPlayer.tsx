"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { VoiceRing } from "voice-ring";
import { ChevronDown, Headphones, Music2, Pause, Play } from "lucide-react";
import MomoCompanion from "@/components/asisten/MomoCompanion";
import { apiFetch } from "@/lib/apiClient";
import { GEMINI_STORY_VOICES, type StoryVoiceGender } from "@/lib/storyVoices";
import { activeStoryCue, type StoryCue } from "@/lib/storySubtitles";
import AiLiveCanvas from "@/components/canvas/AiLiveCanvas";
import type { LiveBoardScene } from "@/lib/canvas/liveBoardSchema";
import "./story-player.css";

export default function StoryPlayer({ noteId, noteTitle }: { noteId: string; noteTitle: string }) {
  const [story, setStory] = useState("");
  const [audioUrl, setAudioUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [playing, setPlaying] = useState(false);
  const [stage, setStage] = useState<"idle" | "writing" | "voicing">("idle");
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [cues, setCues] = useState<StoryCue[]>([]);
  const [board, setBoard] = useState<LiveBoardScene | null>(null);
  const [boardLoading, setBoardLoading] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [gender, setGender] = useState<StoryVoiceGender>("female");
  const [voiceId, setVoiceId] = useState<string>(GEMINI_STORY_VOICES[0].id);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const objectUrl = useRef("");
  const locked = useRef(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const contextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const samplesRef = useRef<Uint8Array<ArrayBuffer> | null>(null);

  const level = useCallback(() => {
    const analyser = analyserRef.current;
    const samples = samplesRef.current;
    if (!analyser || !samples || !audioRef.current || audioRef.current.paused) return 0;
    analyser.getByteTimeDomainData(samples);
    let total = 0;
    for (const value of samples) total += ((value - 128) / 128) ** 2;
    return Math.min(1, Math.sqrt(total / samples.length) * 4);
  }, []);

  function beginPlayback() {
    const audio = audioRef.current;
    if (!audio) return;
    try {
      if (!contextRef.current) {
        const context = new AudioContext();
        const source = context.createMediaElementSource(audio);
        const analyser = context.createAnalyser();
        analyser.fftSize = 1024;
        source.connect(analyser);
        analyser.connect(context.destination);
        contextRef.current = context;
        analyserRef.current = analyser;
        samplesRef.current = new Uint8Array(analyser.fftSize);
      }
      void contextRef.current.resume();
    } catch {
      // Playback remains usable if the browser does not support audio analysis.
    }
    setPlaying(true);
  }

  useEffect(() => () => {
    controller.current?.abort();
    void contextRef.current?.close();
    if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
  }, []);

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  async function prepare() {
    if (locked.current) return;
    locked.current = true;
    setLoading(true);
    setStage(story ? "voicing" : "writing");
    setError("");
    const request = new AbortController();
    controller.current = request;
    try {
      let narration = story;
      if (!narration) {
        const response = await apiFetch(`/api/notes/${encodeURIComponent(noteId)}/story`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ gender, voiceId }),
          signal: request.signal,
        });
        const result = await response.json();
        if (!response.ok || typeof result.story !== "string" || !result.story.trim()) throw new Error(result.error || "Cerita belum bisa disiapkan.");
        narration = result.story;
        setStory(narration);
      }
      setStage("voicing");
      const needBoard = !board;
      if (needBoard) setBoardLoading(true);
      const boardPromise = needBoard
        ? apiFetch(`/api/notes/${encodeURIComponent(noteId)}/story`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "board", text: narration, title: noteTitle }),
            signal: request.signal,
          })
            .then(async (r) => (r.ok ? ((await r.json()) as { board?: LiveBoardScene }).board ?? null : null))
            .catch(() => null)
        : Promise.resolve(board);

      const audioPromise = apiFetch(`/api/notes/${encodeURIComponent(noteId)}/story/audio`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: narration, gender, voiceId, subtitles: true }), signal: request.signal,
      });
      const [audio, nextBoard] = await Promise.all([audioPromise, boardPromise]);
      if (!request.signal.aborted && needBoard) {
        if (nextBoard) setBoard(nextBoard);
        setBoardLoading(false);
      }
      if (!audio.ok) {
        const result = await audio.json().catch(() => null);
        throw new Error(result?.error || "Suara belum bisa disiapkan.");
      }
      const result = await audio.json();
      if (typeof result.audio !== "string" || !Array.isArray(result.cues)) throw new Error("Audio belum bisa disiapkan.");
      const bytes = Uint8Array.from(atob(result.audio), character => character.charCodeAt(0));
      const mimeType = typeof result.mimeType === "string" ? result.mimeType : "audio/wav";
      const blob = new Blob([bytes], { type: mimeType });
      if (!blob.size) throw new Error("Audio kosong. Silakan coba lagi.");
      if (request.signal.aborted) return;
      if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
      objectUrl.current = URL.createObjectURL(blob);
      setCues(result.cues);
      setAudioUrl(objectUrl.current);
    } catch (failure) {
      if (!request.signal.aborted) setError(failure instanceof Error ? failure.message : "Cerita belum bisa disiapkan.");
    } finally {
      locked.current = false;
      if (!request.signal.aborted) { setLoading(false); setStage("idle"); setBoardLoading(false); }
    }
  }

  const formatTime = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
  const togglePlayback = async () => {
    const audio = audioRef.current;
    if (!audio) return;
    try { if (audio.paused) await audio.play(); else audio.pause(); }
    catch { setError("Audio belum bisa diputar. Silakan coba lagi."); }
  };
  const chooseVoice = (id: string) => {
    if (id === voiceId) return;
    const found = GEMINI_STORY_VOICES.find((v) => v.id === id);
    if (found) setGender(found.gender);
    audioRef.current?.pause();
    void contextRef.current?.close(); contextRef.current = null; analyserRef.current = null; samplesRef.current = null;
    if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
    objectUrl.current = ""; setAudioUrl(""); setCues([]); setPlaying(false); setTime(0); setDuration(0); setError(""); setVoiceId(id);
  };
  const selectedVoice = GEMINI_STORY_VOICES.find((voice) => voice.id === voiceId) ?? GEMINI_STORY_VOICES[0];

  return <section className="story-player" aria-label="Cerita suara podcast">
    <div className="story-player-header"><span className="story-player-icon"><Headphones size={19} aria-hidden="true" /></span><div><p className="story-player-label">CERITA PODCAST GEMINI</p><h2>Ceritakan catatan ini</h2><p>Dengarkan catatanmu dalam format podcast santai dengan suara Perempuan atau Laki-laki.</p></div></div>
    <div className="story-player-stage">
      <div className="story-player-visual" aria-hidden="true">
        <VoiceRing size={176} state={loading ? "processing" : playing ? "speaking" : "idle"} level={level} emotion="calm" theme="light" paused={reducedMotion} />
        <div className="story-player-momo"><MomoCompanion thinking={loading} response={playing ? "Mari belajar bersama." : ""} /></div>
        {loading && <><Music2 className="story-dream story-dream-one" size={16} /><Music2 className="story-dream story-dream-two" size={13} /><Music2 className="story-dream story-dream-three" size={15} /></>}
      </div>
      <div className="story-player-copy">
        <span className="story-player-status"><span />{loading ? "SEDANG MENYIAPKAN" : playing ? "SEDANG DIPUTAR" : audioUrl ? "SIAP DIDENGARKAN" : "SIAP BERCERITA"}</span>
        <h3>{loading ? (stage === "writing" ? "Menyusun naskah podcast" : `Merekam suara ${selectedVoice.name}`) : audioUrl ? noteTitle : "Belajar lewat cerita podcast"}</h3>
        {audioUrl ? <div className="story-caption" aria-label="Subtitle cerita"><span>SUBTITLE</span><p>{cues.length ? activeStoryCue(cues, time)?.text ?? "Tekan putar untuk mendengarkan cerita." : "Subtitle tidak tersedia untuk audio ini."}</p></div> : <p>{loading ? (stage === "writing" ? "Membaca catatan dan menyusun narasi santai…" : "Menghasilkan audio podcast dengan Gemini…") : `Pilih suara Perempuan atau Laki-laki, lalu dengarkan rangkuman catatan ini bersama ${selectedVoice.name}.`}</p>}
        {!audioUrl && <button type="button" className="story-primary" disabled={loading} onClick={() => void prepare()}>{loading ? <><Music2 size={16} /> Sedang disiapkan</> : <><Play size={16} fill="currentColor" /> {story ? `Buat audio (${selectedVoice.name})` : "Ceritakan catatan ini"}</>}</button>}
        {loading && <p className="story-live" role="status" aria-live="polite">{stage === "writing" ? "Menyusun narasi dari catatan…" : "Membuat audio podcast Gemini…"}</p>}
      </div>
    </div>
    <div className="story-voices">
      <button type="button" className="story-voice-toggle" disabled={loading} aria-expanded={voiceOpen} onClick={() => setVoiceOpen((o) => !o)}><span><Headphones size={16} /> Suara: <strong>{selectedVoice.name} ({selectedVoice.gender === "female" ? "Perempuan" : "Laki-laki"})</strong></span><span>Ganti suara <ChevronDown size={15} /></span></button>
      {voiceOpen && <div className="story-voice-panel"><p>Pilih host podcast yang paling nyaman buat kamu (powered by Gemini Audio):</p>
        <div role="radiogroup" aria-label="Pilih suara podcast" className="story-voice-list">{GEMINI_STORY_VOICES.map(voice => <div className="story-voice-row" key={voice.id}><label><input type="radio" name="story-voice" checked={voiceId === voice.id} onChange={() => chooseVoice(voice.id)} /><span><strong>{voice.name}</strong><small>{voice.description}</small></span></label></div>)}</div>
      </div>}
    </div>
    {audioUrl && <div className="story-controls">
      <audio ref={audioRef} preload="metadata" src={audioUrl} aria-label="Putar cerita Momo" onPlay={beginPlayback} onPause={() => setPlaying(false)} onTimeUpdate={event => setTime(event.currentTarget.currentTime)} onLoadedMetadata={event => setDuration(Number.isFinite(event.currentTarget.duration) ? event.currentTarget.duration : 0)} onEnded={() => setPlaying(false)} onError={() => { void contextRef.current?.close(); contextRef.current = null; analyserRef.current = null; samplesRef.current = null; setPlaying(false); if (objectUrl.current) URL.revokeObjectURL(objectUrl.current); objectUrl.current = ""; setAudioUrl(""); setError("Audio belum bisa diputar. Silakan coba lagi."); }} />
      <button type="button" className="story-play" aria-label={playing ? "Jeda cerita" : "Putar cerita"} onClick={() => void togglePlayback()}>{playing ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}</button>
      <div className="story-timeline"><div className="story-timeline-top"><strong>{playing ? "Momo sedang bercerita" : "Cerita Momo"}</strong><span>{formatTime(time)} / {formatTime(duration)}</span></div><input type="range" min={0} max={duration || 0} step="0.1" value={Math.min(time, duration || 0)} aria-label="Posisi cerita" disabled={!duration} onChange={event => { const value = Number(event.target.value); if (audioRef.current) audioRef.current.currentTime = value; setTime(value); }} /></div>
    </div>}
    {(board || boardLoading) && (
      <div style={{ marginTop: 14 }}>
        <AiLiveCanvas
          scene={board}
          loading={boardLoading}
          progress={audioUrl && duration > 0 ? time / duration : undefined}
          loadingLabel="AI sedang menggambar konsep catatan di kanvas…"
        />
      </div>
    )}
    {error && <p role="alert" className="story-error">{error}</p>}
  </section>;
}
