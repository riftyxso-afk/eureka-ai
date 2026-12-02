/**
 * Gemini TTS Podcast Audio Synthesizer.
 * Menggunakan Gemini API (`gemini-2.5-flash-preview-tts`) untuk menghasilkan
 * narasi audio bergaya host podcast yang hangat, santai, dan nyaman didengar
 * dengan pilihan suara Laki-laki dan Perempuan.
 */
import { podcastWave } from "@/lib/podcastAudio";
import type { StoryCue } from "@/lib/storySubtitles";
import { resolveGeminiStoryVoice, type GeminiStoryVoice } from "@/lib/storyVoices";

const DEFAULT_GEMINI_TTS_MODEL = "gemini-2.5-flash-preview-tts";
const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";
const MAX_CHUNK_CHARS = 1500;
const PCM_SAMPLE_RATE = 24000;
const PCM_BYTES_PER_SECOND = PCM_SAMPLE_RATE * 2; // 16-bit mono

export function getGeminiApiKey(): string {
  return (
    process.env.GEMINI_API_KEY?.trim() ||
    process.env.GOOGLE_API_KEY?.trim() ||
    ""
  );
}

export function hasGeminiTtsKey(): boolean {
  return getGeminiApiKey().length > 0;
}

/** Pecah teks narasi panjang per batas kalimat agar intonasi Gemini tetap stabil. */
export function splitNarrationChunks(text: string, maxChars = MAX_CHUNK_CHARS): string[] {
  const clean = text.replace(/\r\n/g, "\n").trim();
  if (!clean) return [];
  if (clean.length <= maxChars) return [clean];

  const paragraphs = clean.split(/\n+/).map((p) => p.trim()).filter(Boolean);
  const chunks: string[] = [];
  let current = "";

  const pushSentence = (sentence: string) => {
    const piece = sentence.trim();
    if (!piece) return;
    if (current && current.length + piece.length + 1 > maxChars) {
      chunks.push(current.trim());
      current = piece;
    } else {
      current = current ? `${current} ${piece}` : piece;
    }
  };

  for (const para of paragraphs) {
    if (para.length <= maxChars) {
      if (current && current.length + para.length + 2 > maxChars) {
        chunks.push(current.trim());
        current = para;
      } else {
        current = current ? `${current}\n\n${para}` : para;
      }
      continue;
    }
    const sentences = para.split(/(?<=[.!?])\s+/);
    for (const s of sentences) {
      if (s.length <= maxChars) {
        pushSentence(s);
      } else {
        // Fallback potong di spasi jika satu kalimat sangat panjang
        let rest = s;
        while (rest.length > maxChars) {
          let cut = rest.lastIndexOf(" ", maxChars);
          if (cut < 200) cut = maxChars;
          pushSentence(rest.slice(0, cut));
          rest = rest.slice(cut).trim();
        }
        if (rest) pushSentence(rest);
      }
    }
  }
  if (current.trim()) chunks.push(current.trim());
  return chunks;
}

/** Buat subtitle per kalimat secara proporsional terhadap durasi audio aktual. */
export function buildEstimatedCues(text: string, totalDurationSeconds: number): StoryCue[] {
  if (!text.trim() || !Number.isFinite(totalDurationSeconds) || totalDurationSeconds <= 0) {
    return [];
  }
  const rawSentences = text
    .replace(/\r\n/g, "\n")
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.replace(/\s+/g, " ").trim())
    .filter(Boolean);

  if (!rawSentences.length) return [];

  // Bobot = jumlah karakter + bobot jeda tanda baca
  const weights = rawSentences.map((s) => Math.max(8, s.length + (/[.!?]$/.test(s) ? 6 : 2)));
  const totalWeight = weights.reduce((acc, w) => acc + w, 0);

  const cues: StoryCue[] = [];
  let cursor = 0;
  for (let i = 0; i < rawSentences.length; i++) {
    const share = (weights[i] / totalWeight) * totalDurationSeconds;
    const start = Number(cursor.toFixed(2));
    const end = i === rawSentences.length - 1
      ? Number(totalDurationSeconds.toFixed(2))
      : Number((cursor + share).toFixed(2));
    cues.push({ start, end, text: rawSentences[i] });
    cursor += share;
  }
  return cues;
}

function parseSampleRate(mimeType?: string): number {
  if (!mimeType) return PCM_SAMPLE_RATE;
  const match = mimeType.match(/rate=(\d+)/i);
  const parsed = match ? Number(match[1]) : PCM_SAMPLE_RATE;
  return Number.isFinite(parsed) && parsed >= 8000 && parsed <= 96000 ? parsed : PCM_SAMPLE_RATE;
}

async function synthesizeChunkPcm(
  chunk: string,
  voice: GeminiStoryVoice,
  signal?: AbortSignal
): Promise<{ pcm: Uint8Array; sampleRate: number }> {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY belum dikonfigurasi di server.");
  }

  const model = process.env.GEMINI_TTS_MODEL?.trim() || DEFAULT_GEMINI_TTS_MODEL;
  const url = `${GEMINI_API_BASE}/${encodeURIComponent(model)}:generateContent`;

  const personaHint =
    voice.gender === "male"
      ? "Gaya host podcast laki-laki yang hangat, tenang, santai, ramah, dan nyaman didengar"
      : "Gaya host podcast perempuan yang hangat, tenang, santai, ramah, dan nyaman didengar";

  const promptText = `${personaHint}. Bacakan naskah berikut secara natural dalam bahasa Indonesia dengan artikulasi jelas, tempo sedang yang enak disimak, dan jeda alami di tiap tanda baca (jangan baca instruksi ini, langsung bacakan naskahnya saja):\n\n${chunk}`;

  const timeoutSignal = AbortSignal.timeout(90_000);
  const combinedSignal = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey,
    },
    body: JSON.stringify({
      contents: [{ parts: [{ text: promptText }] }],
      generationConfig: {
        responseModalities: ["AUDIO"],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: {
              voiceName: voice.voiceName,
            },
          },
        },
      },
    }),
    signal: combinedSignal,
  });

  if (!response.ok) {
    const errBody = await response.json().catch(() => null);
    const errMsg = errBody?.error?.message || `Gemini TTS error (${response.status})`;
    const err = new Error(errMsg) as Error & { status?: number };
    err.status = response.status;
    throw err;
  }

  const payload = await response.json();
  const parts: Array<{ inlineData?: { data?: string; mimeType?: string } }> =
    payload?.candidates?.[0]?.content?.parts ?? [];
  const audioPart = parts.find((p) => typeof p?.inlineData?.data === "string" && p.inlineData.data.length > 0);
  const inlineData = audioPart?.inlineData;
  if (!inlineData?.data) {
    throw new Error("Gemini tidak mengembalikan data audio.");
  }

  const pcm = new Uint8Array(Buffer.from(inlineData.data, "base64"));
  const sampleRate = parseSampleRate(inlineData.mimeType);
  return { pcm, sampleRate };
}

export interface GeminiPodcastAudioResult {
  wav: Uint8Array<ArrayBuffer>;
  mimeType: "audio/wav";
  duration: number;
  cues: StoryCue[];
  voice: GeminiStoryVoice;
}

export async function synthesizeGeminiPodcastAudio(options: {
  text: string;
  voiceId?: string;
  gender?: string;
  signal?: AbortSignal;
}): Promise<GeminiPodcastAudioResult> {
  const voice = resolveGeminiStoryVoice({ voiceId: options.voiceId, gender: options.gender });
  const chunks = splitNarrationChunks(options.text);
  if (!chunks.length) {
    throw new Error("Teks cerita kosong.");
  }

  const pcmParts: Uint8Array[] = [];
  let sampleRate = PCM_SAMPLE_RATE;

  for (let i = 0; i < chunks.length; i++) {
    const res = await synthesizeChunkPcm(chunks[i], voice, options.signal);
    sampleRate = res.sampleRate;
    pcmParts.push(res.pcm);
    // Jeda halus 0.3 detik antar bagian agar transisi terasa seperti podcast alami
    if (i < chunks.length - 1) {
      const pauseBytes = Math.floor(sampleRate * 0.3) * 2;
      pcmParts.push(new Uint8Array(pauseBytes));
    }
  }

  const wav = podcastWave(pcmParts, sampleRate);
  const pcmByteLength = pcmParts.reduce((sum, part) => sum + part.byteLength, 0);
  const duration = Number((pcmByteLength / (sampleRate * 2 || PCM_BYTES_PER_SECOND)).toFixed(2));
  const cues = buildEstimatedCues(options.text, duration);

  return {
    wav,
    mimeType: "audio/wav",
    duration,
    cues,
    voice,
  };
}
