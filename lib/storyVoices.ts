export type StoryVoiceGender = "female" | "male";

export interface GeminiStoryVoice {
  id: string;
  gender: StoryVoiceGender;
  voiceName: "Sulafat" | "Aoede" | "Charon" | "Orus";
  name: string;
  description: string;
}

/**
 * Pilihan suara podcast Gemini TTS (gemini-2.5-flash-preview-tts).
 * Tersedia opsi Perempuan & Laki-laki dengan karakter hangat dan nyaman didengar.
 */
export const GEMINI_STORY_VOICES: readonly GeminiStoryVoice[] = [
  {
    id: "gemini-female-sulafat",
    gender: "female",
    voiceName: "Sulafat",
    name: "Nadia",
    description: "Perempuan · Hangat & santai seperti host podcast",
  },
  {
    id: "gemini-female-aoede",
    gender: "female",
    voiceName: "Aoede",
    name: "Rani",
    description: "Perempuan · Ringan, ramah & mudah diikuti",
  },
  {
    id: "gemini-male-charon",
    gender: "male",
    voiceName: "Charon",
    name: "Bima",
    description: "Laki-laki · Tenang, informatif & nyaman didengar",
  },
  {
    id: "gemini-male-orus",
    gender: "male",
    voiceName: "Orus",
    name: "Arga",
    description: "Laki-laki · Jernih, hangat & bersahabat",
  },
] as const;

export function resolveGeminiStoryVoice(input?: {
  voiceId?: string;
  gender?: string;
}): GeminiStoryVoice {
  const voiceId = typeof input?.voiceId === "string" ? input.voiceId.trim().toLowerCase() : "";
  const gender = typeof input?.gender === "string" ? input.gender.trim().toLowerCase() : "";

  if (voiceId) {
    const exact = GEMINI_STORY_VOICES.find(
      (v) => v.id === voiceId || v.voiceName.toLowerCase() === voiceId
    );
    if (exact) return exact;
    if (voiceId === "male" || voiceId === "laki-laki" || voiceId === "pria") {
      return GEMINI_STORY_VOICES.find((v) => v.gender === "male")!;
    }
    if (voiceId === "female" || voiceId === "perempuan" || voiceId === "wanita") {
      return GEMINI_STORY_VOICES.find((v) => v.gender === "female")!;
    }
  }

  if (gender === "male" || gender === "laki-laki" || gender === "pria") {
    return GEMINI_STORY_VOICES.find((v) => v.gender === "male")!;
  }
  return GEMINI_STORY_VOICES[0];
}

/** Daftar suara ElevenLabs legacy (tetap dipertahankan untuk kompatibilitas). */
export const STORY_VOICES = [
  { id: "hpp4J3VqNfWAUOO0d1Us", name: "Bella", description: "Hangat & profesional" },
  { id: "cgSgspJ2msm6clMCkdW9", name: "Jessica", description: "Ceria & ramah" },
  { id: "EXAVITQu4vr4xnSDxMaL", name: "Sarah", description: "Tenang & meyakinkan" },
  { id: "Xb7hH8MSUJpSbSDYk0k2", name: "Alice", description: "Jelas & edukatif" },
] as const;
