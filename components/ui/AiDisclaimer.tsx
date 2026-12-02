"use client";

import { useI18n } from "@/context/LocaleContext";

/**
 * Teks peringatan kecil di bawah prompt bar untuk mengingatkan siswa/mahasiswa
 * memeriksa kembali respons AI (terutama angka, rumus, dan referensi penting).
 */
export default function AiDisclaimer({ className = "" }: { className?: string }) {
  const { locale } = useI18n();
  const text =
    locale === "en"
      ? "AI can make mistakes. Please double-check responses."
      : "AI dapat membuat kesalahan. Mohon periksa kembali respons yang diberikan.";
  return (
    <p className={`ai-prompt-disclaimer${className ? ` ${className}` : ""}`}>
      {text}
    </p>
  );
}
