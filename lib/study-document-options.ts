export const STUDY_DOCUMENT_KINDS = ["kajian", "makalah", "laporan", "ringkasan", "modul", "bebas"] as const;
export const STUDY_DOCUMENT_FORMATS = ["pdf", "docx", "both"] as const;
export type StudyDocumentKind = typeof STUDY_DOCUMENT_KINDS[number];
export type StudyDocumentFormat = typeof STUDY_DOCUMENT_FORMATS[number];
export type StudyDocumentOptions = { kind: StudyDocumentKind; format: StudyDocumentFormat };

export const studyDocumentKinds: Record<StudyDocumentKind, { label: string; description: string; structure: string }> = {
  kajian: { label: "Kajian", description: "Bandingkan bukti dan sudut pandang.", structure: "Rumusan masalah dan ruang lingkup, temuan per tema, perbandingan bukti, keterbatasan, kesimpulan." },
  makalah: { label: "Makalah", description: "Susun pembahasan akademik yang runtut.", structure: "Abstrak singkat, pendahuluan (latar belakang, rumusan masalah, tujuan), landasan teori bila relevan, pembahasan, kesimpulan." },
  laporan: { label: "Laporan", description: "Rangkum proses, hasil, dan tindak lanjut.", structure: "Tujuan, metode jika diketahui, hasil, pembahasan, kesimpulan dan tindak lanjut. Tandai data yang belum tersedia." },
  ringkasan: { label: "Ringkasan", description: "Ambil inti materi dan poin penting.", structure: "Gambaran singkat, poin utama per tema, contoh bila perlu, kesimpulan singkat." },
  modul: { label: "Modul belajar", description: "Uraikan materi dan contoh bertahap.", structure: "Tujuan belajar, konsep prasyarat, bagian dari dasar ke penerapan, contoh, rangkuman. Tambahkan latihan hanya jika diminta." },
  bebas: { label: "Sesuai permintaan", description: "Ikuti format yang kamu tulis.", structure: "Ikuti tujuan serta struktur yang diminta. Jika tidak ditentukan, gunakan pendahuluan, pembahasan, dan kesimpulan." },
};

export function studyDocumentFormat(prompt: string): StudyDocumentFormat {
  const pdf = /\bpdf\b/i.test(prompt);
  const word = /\b(docx|word|doc)\b/i.test(prompt);
  return word ? (pdf ? "both" : "docx") : "pdf";
}

export function requestedStudyDocument(prompt: string): StudyDocumentOptions | null {
  const text = prompt.trim();
  if (/^\/dokumen(?:\s|$)/i.test(text)) return { kind: "bebas", format: studyDocumentFormat(text) };
  if (/^(?:(?:tolong|mohon)\s+)?(?:apa|bagaimana|gimana|cara|jelaskan|baca)\b/i.test(text)) return null;
  const request = text.split(/[.!?;\n]|\b(?:tentang|mengenai|seputar|topik)\b/i)[0];
  if (/\b(?:jangan|tidak perlu|tidak usah|batal)\b/i.test(request)) return null;
  if (!/\b(?:buat\w*|bikin\w*|susun\w*|tulis\w*|ubah|jadikan|ekspor|export|create|generate|unduh|minta|ingin|mau)\b/i.test(request)) return null;
  const kind = STUDY_DOCUMENT_KINDS.find(option => option !== "bebas" && new RegExp("\\b" + option + "\\b", "i").test(request));
  const file = /\b(?:dokumen|document|pdf|docx|word)\b/i.test(request) ||
    /\b(?:format|bentuk|jadi|ke|sebagai)\s+(?:file\s+)?(?:pdf|docx|word)\b/i.test(text);
  if (!file && (!kind || kind === "ringkasan")) return null;
  return { kind: kind ?? "bebas", format: studyDocumentFormat(text) };
}
