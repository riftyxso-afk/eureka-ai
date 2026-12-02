"use client";

import { useEffect, useRef, useState } from "react";
import { Download, Headphones, Pause, Play, RotateCcw, Square, Volume2 } from "lucide-react";
import { apiFetch } from "@/lib/apiClient";
import {
  GEMINI_STORY_VOICES,
  type StoryVoiceGender,
} from "@/lib/storyVoices";
import { activeStoryCue, type StoryCue } from "@/lib/storySubtitles";
import AiLiveCanvas from "@/components/canvas/AiLiveCanvas";
import type { LiveBoardScene } from "@/lib/canvas/liveBoardSchema";
import "./note-story-bar.css";

interface NoteStoryBarProps {
  noteId: string;
  noteTitle: string;
  chapterId?: number | null;
  chapterTitle?: string;
}

const SPEEDS = [1, 1.25, 1.5] as const;

function formatClock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export default function NoteStoryBar({
  noteId,
  noteTitle,
  chapterId = null,
  chapterTitle,
}: NoteStoryBarProps) {
  const [gender, setGender] = useState<StoryVoiceGender>("female");
  const [voiceId, setVoiceId] = useState<string>(GEMINI_STORY_VOICES[0].id);
  const [scope, setScope] = useState<"chapter" | "all">(chapterId ? "chapter" : "all");
  const [stage, setStage] = useState<"idle" | "writing" | "voicing">("idle");
  const [story, setStory] = useState("");
  const [audioUrl, setAudioUrl] = useState("");
  const [audioVoiceId, setAudioVoiceId] = useState("");
  const [cues, setCues] = useState<StoryCue[]>([]);
  const [board, setBoard] = useState<LiveBoardScene | null>(null);
  const [boardLoading, setBoardLoading] = useState(false);
  const [error, setError] = useState("");
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [speedIndex, setSpeedIndex] = useState(0);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const objectUrlRef = useRef("");
  const abortRef = useRef<AbortController | null>(null);
  const busy = stage !== "idle";

  const genderVoices = GEMINI_STORY_VOICES.filter((v) => v.gender === gender);
  const selectedVoice =
    GEMINI_STORY_VOICES.find((v) => v.id === voiceId) ?? genderVoices[0];

  useEffect(() => {
    setScope(chapterId ? "chapter" : "all");
  }, [chapterId]);

  // Reset audio when switching note or chapter scope
  useEffect(() => {
    abortRef.current?.abort();
    audioRef.current?.pause();
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = "";
    }
    setStory("");
    setAudioUrl("");
    setAudioVoiceId("");
    setCues([]);
    setBoard(null);
    setBoardLoading(false);
    setPlaying(false);
    setTime(0);
    setDuration(0);
    setError("");
    setStage("idle");
  }, [noteId, chapterId, scope]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      audioRef.current?.pause();
      if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
    };
  }, []);

  const selectGender = (nextGender: StoryVoiceGender) => {
    if (busy || nextGender === gender) return;
    setGender(nextGender);
    const defaultForGender = GEMINI_STORY_VOICES.find((v) => v.gender === nextGender);
    if (defaultForGender) setVoiceId(defaultForGender.id);
  };

  const stopGeneration = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setStage("idle");
  };

  const generate = async (reuseExistingStory = false) => {
    if (busy) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setError("");

    try {
      let narration = reuseExistingStory && story ? story : "";
      if (!narration) {
        setStage("writing");
        const storyRes = await apiFetch(`/api/notes/${encodeURIComponent(noteId)}/story`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chapterId: scope === "chapter" && chapterId ? chapterId : null,
            gender,
            voiceId: selectedVoice.id,
          }),
          signal: controller.signal,
        });
        const storyData = await storyRes.json().catch(() => null);
        if (!storyRes.ok || typeof storyData?.story !== "string" || !storyData.story.trim()) {
          throw new Error(storyData?.error || "Naskah cerita belum dapat dibuat.");
        }
        narration = storyData.story.trim();
        setStory(narration);
      }

      setStage("voicing");
      const needBoard = !reuseExistingStory || !board;
      if (needBoard) setBoardLoading(true);
      const boardPromise = needBoard
        ? apiFetch(`/api/notes/${encodeURIComponent(noteId)}/story`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "board",
              text: narration,
              title: scope === "chapter" && chapterTitle ? chapterTitle : noteTitle,
            }),
            signal: controller.signal,
          })
            .then(async (r) => (r.ok ? ((await r.json()) as { board?: LiveBoardScene }).board ?? null : null))
            .catch(() => null)
        : Promise.resolve(board);

      const audioPromise = apiFetch(`/api/notes/${encodeURIComponent(noteId)}/story/audio`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: narration,
          gender,
          voiceId: selectedVoice.id,
          subtitles: true,
        }),
        signal: controller.signal,
      });

      const [audioRes, nextBoard] = await Promise.all([audioPromise, boardPromise]);
      if (!controller.signal.aborted && needBoard) {
        if (nextBoard) setBoard(nextBoard);
        setBoardLoading(false);
      }
      const audioData = await audioRes.json().catch(() => null);
      if (!audioRes.ok || typeof audioData?.audio !== "string") {
        throw new Error(audioData?.error || "Suara podcast belum berhasil dibuat.");
      }

      const raw = atob(audioData.audio);
      const bytes = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
      const mimeType = typeof audioData.mimeType === "string" ? audioData.mimeType : "audio/wav";
      const blob = new Blob([bytes], { type: mimeType });
      if (!blob.size) throw new Error("Audio kosong. Silakan coba lagi.");

      if (controller.signal.aborted) return;
      if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
      const nextUrl = URL.createObjectURL(blob);
      objectUrlRef.current = nextUrl;

      setAudioUrl(nextUrl);
      setAudioVoiceId(selectedVoice.id);
      setCues(Array.isArray(audioData.cues) ? audioData.cues : []);
      setTime(0);
      setDuration(Number.isFinite(audioData.duration) ? Number(audioData.duration) : 0);
      setPlaying(false);
    } catch (failure) {
      if (!controller.signal.aborted) {
        setError(failure instanceof Error ? failure.message : "Cerita audio belum bisa disiapkan.");
      }
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      if (!controller.signal.aborted) {
        setStage("idle");
        setBoardLoading(false);
      }
    }
  };

  const togglePlayback = async () => {
    const el = audioRef.current;
    if (!el) return;
    try {
      if (el.paused) await el.play();
      else el.pause();
    } catch {
      setError("Audio belum bisa diputar. Silakan coba lagi.");
    }
  };

  const cycleSpeed = () => {
    const nextIdx = (speedIndex + 1) % SPEEDS.length;
    setSpeedIndex(nextIdx);
    if (audioRef.current) audioRef.current.playbackRate = SPEEDS[nextIdx];
  };

  const downloadAudio = () => {
    if (!audioUrl) return;
    const safeName = (scope === "chapter" && chapterTitle ? chapterTitle : noteTitle)
      .replace(/[<>:"/\\|?*]+/g, "")
      .trim()
      .slice(0, 80) || "cerita-catatan";
    const link = document.createElement("a");
    link.href = audioUrl;
    link.download = `${safeName}-${selectedVoice.gender}.wav`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const voiceChangedSinceAudio = Boolean(audioUrl && audioVoiceId && audioVoiceId !== selectedVoice.id);
  const currentCaption = activeStoryCue(cues, time)?.text;

  return (
    <section className="nsb-card" aria-label="Ceritakan catatan ini">
      <div className="nsb-top">
        <div className="nsb-title-wrap">
          <span className="nsb-icon" aria-hidden="true">
            <Headphones size={18} />
          </span>
          <div>
            <h3>Ceritakan catatan ini</h3>
            <p>
              Narasi santai bergaya podcast lewat Gemini Audio ·{" "}
              <strong>{selectedVoice.name}</strong> ({gender === "female" ? "Perempuan" : "Laki-laki"})
            </p>
          </div>
        </div>

        <div className="nsb-controls-row">
          {chapterId != null && (
            <div className="nsb-seg" role="group" aria-label="Cakupan cerita">
              <button
                type="button"
                aria-pressed={scope === "chapter"}
                disabled={busy}
                onClick={() => setScope("chapter")}
              >
                Bab ini
              </button>
              <button
                type="button"
                aria-pressed={scope === "all"}
                disabled={busy}
                onClick={() => setScope("all")}
              >
                Semua
              </button>
            </div>
          )}

          <div className="nsb-seg" role="group" aria-label="Pilih jenis suara">
            <button
              type="button"
              aria-pressed={gender === "female"}
              disabled={busy}
              onClick={() => selectGender("female")}
            >
              Perempuan
            </button>
            <button
              type="button"
              aria-pressed={gender === "male"}
              disabled={busy}
              onClick={() => selectGender("male")}
            >
              Laki-laki
            </button>
          </div>

          {busy ? (
            <button type="button" className="nsb-stop" onClick={stopGeneration}>
              <Square size={13} fill="currentColor" />
              Hentikan
            </button>
          ) : (
            <button
              type="button"
              className="nsb-primary"
              onClick={() => void generate(voiceChangedSinceAudio)}
            >
              <Volume2 size={15} />
              {voiceChangedSinceAudio
                ? `Pakai suara ${selectedVoice.name}`
                : audioUrl
                  ? "Buat ulang"
                  : scope === "chapter" && chapterId
                    ? "Ceritakan bab ini"
                    : "Ceritakan catatan"}
            </button>
          )}
        </div>
      </div>

      <div className="nsb-voices" role="radiogroup" aria-label="Karakter suara host">
        {genderVoices.map((v) => (
          <button
            key={v.id}
            type="button"
            role="radio"
            aria-checked={voiceId === v.id}
            disabled={busy}
            className="nsb-voice-chip"
            onClick={() => setVoiceId(v.id)}
          >
            <strong>{v.name}</strong>
            <span>{v.description.split("·")[1]?.trim() ?? v.description}</span>
          </button>
        ))}
      </div>

      {busy && (
        <p className="nsb-status" role="status" aria-live="polite">
          {stage === "writing"
            ? "Menyusun naskah podcast santai dari catatanmu…"
            : `Merekam suara ${selectedVoice.name} (${gender === "female" ? "Perempuan" : "Laki-laki"}) dengan Gemini…`}
        </p>
      )}

      {error && (
        <p className="nsb-error" role="alert">
          {error}
        </p>
      )}

      {audioUrl && (
        <div className="nsb-player">
          <audio
            ref={audioRef}
            src={audioUrl}
            preload="metadata"
            onPlay={() => {
              if (audioRef.current) audioRef.current.playbackRate = SPEEDS[speedIndex];
              setPlaying(true);
            }}
            onPause={() => setPlaying(false)}
            onEnded={() => setPlaying(false)}
            onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
            onLoadedMetadata={(e) => {
              const d = e.currentTarget.duration;
              if (Number.isFinite(d) && d > 0) setDuration(d);
            }}
          />

          <button
            type="button"
            className="nsb-play-btn"
            aria-label={playing ? "Jeda cerita" : "Putar cerita"}
            onClick={() => void togglePlayback()}
          >
            {playing ? <Pause size={17} fill="currentColor" /> : <Play size={17} fill="currentColor" />}
          </button>

          <div className="nsb-timeline">
            <div className="nsb-timeline-meta">
              <span>
                {playing ? `Sedang mendengarkan · ${selectedVoice.name}` : `Siap diputar · ${selectedVoice.name}`}
              </span>
              <strong>
                {formatClock(time)} / {formatClock(duration)}
              </strong>
            </div>
            <input
              type="range"
              min={0}
              max={duration || 0}
              step={0.1}
              value={Math.min(time, duration || 0)}
              disabled={!duration}
              aria-label="Posisi audio cerita"
              onChange={(e) => {
                const next = Number(e.target.value);
                if (audioRef.current) audioRef.current.currentTime = next;
                setTime(next);
              }}
            />
          </div>

          <button
            type="button"
            className="nsb-mini-btn"
            title="Ubah kecepatan putar"
            aria-label={`Kecepatan ${SPEEDS[speedIndex]} kali`}
            onClick={cycleSpeed}
          >
            {SPEEDS[speedIndex]}×
          </button>

          <button
            type="button"
            className="nsb-mini-btn"
            title="Unduh audio WAV"
            aria-label="Unduh audio cerita"
            onClick={downloadAudio}
          >
            <Download size={15} />
          </button>

          <button
            type="button"
            className="nsb-mini-btn"
            title="Ulang dari awal"
            aria-label="Putar dari awal"
            onClick={() => {
              if (audioRef.current) {
                audioRef.current.currentTime = 0;
                setTime(0);
              }
            }}
          >
            <RotateCcw size={15} />
          </button>
        </div>
      )}

      {(board || boardLoading) && (
        <AiLiveCanvas
          scene={board}
          loading={boardLoading}
          progress={audioUrl && duration > 0 ? time / duration : undefined}
          loadingLabel="Menyiapkan sketsa papan tulis realtime…"
        />
      )}

      {audioUrl && currentCaption && (
        <p className="nsb-caption" aria-live="off">
          {currentCaption}
        </p>
      )}

      {story && !busy && (
        <details className="nsb-script">
          <summary>Lihat naskah podcast</summary>
          <p>{story}</p>
        </details>
      )}
    </section>
  );
}
