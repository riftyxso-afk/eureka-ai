import { NextRequest, NextResponse } from "next/server";
import { elevenLabsFetch, hasElevenLabsKey } from "@/lib/audio/elevenlabs";
import { hasGeminiTtsKey, synthesizeGeminiPodcastAudio } from "@/lib/audio/geminiTts";
import { requirePro } from "@/lib/assistant/auth";
import { checkRateLimit, ensureRateLimitPrune } from "@/lib/rateLimit";
import { db } from "@/lib/supabase/admin";
import { GEMINI_STORY_VOICES, STORY_VOICES } from "@/lib/storyVoices";
import { storyCues } from "@/lib/storySubtitles";

export const runtime = "nodejs";
export const maxDuration = 120;

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePro(request.headers.get("authorization"));
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const body = (await request.json().catch(() => null)) as {
    text?: unknown;
    voiceId?: unknown;
    gender?: unknown;
    provider?: unknown;
    subtitles?: unknown;
  } | null;

  const text = typeof body?.text === "string" ? body.text.trim() : "";
  if (!text || text.length > 5000) {
    return NextResponse.json({ error: "Teks cerita harus berisi 1–5.000 karakter." }, { status: 400 });
  }

  const { id } = await params;
  const { data, error } = await db()
    .from("notes")
    .select("id")
    .eq("id", id)
    .eq("user_id", auth.userId)
    .maybeSingle();
  if (error) return NextResponse.json({ error: "Catatan belum bisa diperiksa." }, { status: 500 });
  if (!data) return NextResponse.json({ error: "Catatan tidak ditemukan." }, { status: 404 });

  ensureRateLimitPrune();
  if (!checkRateLimit(`note-story-audio:${auth.userId}`, 15, 60 * 60 * 1000).ok) {
    return NextResponse.json({ error: "Batas pembuatan suara tercapai. Silakan coba lagi nanti." }, { status: 429 });
  }

  const requestedVoiceId = typeof body?.voiceId === "string" ? body.voiceId.trim() : "";
  const requestedGender = typeof body?.gender === "string" ? body.gender.trim() : "";
  const isLegacyElevenLabsVoice =
    requestedVoiceId.length > 0 && STORY_VOICES.some((v) => v.id === requestedVoiceId);
  const isGeminiVoice =
    !requestedVoiceId ||
    requestedVoiceId === "male" ||
    requestedVoiceId === "female" ||
    GEMINI_STORY_VOICES.some(
      (v) => v.id === requestedVoiceId || v.voiceName.toLowerCase() === requestedVoiceId.toLowerCase()
    );

  if (requestedVoiceId && !isGeminiVoice && !isLegacyElevenLabsVoice) {
    return NextResponse.json({ error: "Pilihan suara tidak tersedia." }, { status: 400 });
  }

  const preferGemini =
    body?.provider !== "elevenlabs" &&
    (hasGeminiTtsKey() || isGeminiVoice || requestedGender.length > 0);

  if (preferGemini && hasGeminiTtsKey()) {
    try {
      const result = await synthesizeGeminiPodcastAudio({
        text,
        voiceId: isGeminiVoice ? requestedVoiceId : undefined,
        gender: requestedGender || undefined,
        signal: request.signal,
      });

      if (body?.subtitles !== true) {
        return new Response(result.wav, {
          headers: {
            "Content-Type": result.mimeType,
            "Cache-Control": "private, no-store",
          },
        });
      }

      return NextResponse.json(
        {
          audio: Buffer.from(result.wav).toString("base64"),
          mimeType: result.mimeType,
          duration: result.duration,
          cues: result.cues,
          voice: result.voice,
          provider: "gemini",
        },
        { headers: { "Cache-Control": "private, no-store" } }
      );
    } catch (err) {
      const status = (err as { status?: number })?.status;
      console.error("[api/notes/[id]/story/audio] Gemini TTS error:", err);
      const message =
        status === 429
          ? "Layanan suara Gemini sedang sibuk. Coba lagi sebentar."
          : "Suara podcast Gemini belum bisa dibuat. Silakan coba lagi.";
      return NextResponse.json({ error: message }, { status: status === 429 ? 429 : 502 });
    }
  }

  // Fallback legacy ElevenLabs jika diminta khusus dan Gemini belum dikonfigurasi
  if (!hasElevenLabsKey()) {
    return NextResponse.json(
      { error: "Layanan suara Gemini belum dikonfigurasi di server." },
      { status: 503 }
    );
  }

  const voice = isLegacyElevenLabsVoice
    ? requestedVoiceId
    : process.env.ELEVENLABS_VOICE_ID?.trim() || "hpp4J3VqNfWAUOO0d1Us";
  const model = process.env.ELEVENLABS_MODEL_ID?.trim() || "eleven_v4";
  try {
    const dialogue = model.startsWith("eleven_v4");
    const baseEndpoint = dialogue ? "text-to-dialogue" : `text-to-speech/${encodeURIComponent(voice)}`;
    const endpoint = body?.subtitles === true ? `${baseEndpoint}/with-timestamps` : baseEndpoint;
    const upstream = await elevenLabsFetch(`https://api.elevenlabs.io/v1/${endpoint}?output_format=mp3_44100_128`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        dialogue
          ? { inputs: [{ text, voice_id: voice }], model_id: model, language_code: "id" }
          : { text, model_id: model, language_code: "id" }
      ),
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(90000)]),
    });
    if (!upstream.ok) {
      const status = upstream.status;
      const message =
        status === 402
          ? "Paket atau kuota suara tidak mendukung."
          : status === 429
            ? "Layanan suara sedang sibuk. Coba lagi sebentar."
            : "Suara belum bisa dibuat.";
      return NextResponse.json({ error: message }, { status: status === 429 ? 429 : 502 });
    }
    if (body?.subtitles !== true) {
      if (!upstream.body) return NextResponse.json({ error: "Audio tidak tersedia." }, { status: 502 });
      return new Response(upstream.body, {
        headers: { "Content-Type": "audio/mpeg", "Cache-Control": "private, no-store" },
      });
    }
    const result = await upstream.json();
    if (typeof result.audio_base64 !== "string" || !result.audio_base64) {
      return NextResponse.json({ error: "Audio tidak tersedia." }, { status: 502 });
    }
    const cues = storyCues(result.alignment ?? result.normalized_alignment);
    return NextResponse.json(
      { audio: result.audio_base64, mimeType: "audio/mpeg", cues, provider: "elevenlabs" },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch {
    return NextResponse.json({ error: "Layanan suara belum dapat dihubungi. Coba lagi." }, { status: 502 });
  }
}
