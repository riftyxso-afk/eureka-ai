/**
 * Stabilo otomatis dari AI: pilih kalimat-kalimat penting dari tiap bab dan
 * beri warna sesuai maknanya. Hasil disimpan ke store highlight yang sama
 * dengan stabilo manual (userId "ai"), sehingga langsung tampil di catatan.
 *
 * Warna: yellow = poin penting, pink = definisi/istilah, blue = contoh/fakta.
 */
import { aiChatJson, hasAiKey } from "./ai";
import { addHighlight, removeAiHighlights, type HighlightColor } from "./highlights-store";
import type { NoteChapter } from "./types";

const AI_USER_ID = "ai";
const MAX_PER_CHAPTER = 3;
const MAX_TOTAL = 15;
// Batas panjang segmen stabilo — enforce di kode (bukan hanya prompt) agar
// stabilo tetap berupa frasa/kalimat singkat, bukan paragraf utuh.
const MIN_TEXT_LENGTH = 6;
const MAX_TEXT_LENGTH = 120;

export interface HighlightCandidate {
  chapterId: number;
  text: string;
  color: HighlightColor;
}

/** Hasil resolusi kandidat → teks persis yang cocok di konten bab. */
interface ResolvedHighlight {
  chapterId: number;
  text: string;
  color: HighlightColor;
}

function normalize(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/**
 * Cari potongan teks persis di dalam konten bab (case-insensitive, spasi
 * dinormalisasi, toleran terhadap penanda markdown inline seperti **bold**).
 * TIDAK ada fallback kata kunci — kandidat yang tidak cocok persis diabaikan.
 */
function stripInlineMarkdown(text: string): string {
  return text
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\([^)\s]+\)/g, "$1");
}

function findExactInContent(text: string, content: string): string | null {
  const needle = normalize(stripInlineMarkdown(text));
  if (!needle) return null;
  const plainHaystack = normalize(stripInlineMarkdown(content));
  const plainIdx = plainHaystack.toLowerCase().indexOf(needle.toLowerCase());
  if (plainIdx >= 0) return plainHaystack.slice(plainIdx, plainIdx + needle.length);
  const rawHaystack = normalize(content);
  const rawIdx = rawHaystack.toLowerCase().indexOf(needle.toLowerCase());
  if (rawIdx >= 0) return rawHaystack.slice(rawIdx, rawIdx + needle.length);
  return null;
}

/**
 * Pilih kandidat stabilo final dari daftar kandidat hasil AI:
 * 1. Cocokkan persis ke konten bab (findExactInContent) — kandidat yang tidak
 *    cocok dibuang.
 * 2. Buang yang di luar batas panjang (MIN/MAX_TEXT_LENGTH) — ukur dari teks
 *    persis hasil pencocokan, bukan panjang usulan AI.
 * 3. Anti-overlap per bab: kandidat yang lebih panjang diprioritaskan; kandidat
 *    yang terkandung dalam / mengandung highlight yang sudah dipilih pada bab
 *    yang sama dibuang (tidak ada sorotan bertumpuk).
 * 4. Kepadatan: maks MAX_PER_CHAPTER per bab & MAX_TOTAL per catatan, dengan
 *    distribusi merata antar-bab (bab yang kuotanya penuh dilewati, sisanya
 *    tetap diproses sampai total tercapai).
 *
 * Fungsi murni (tanpa DB) — mudah diuji.
 */
export function selectHighlights(
  candidates: HighlightCandidate[],
  chapters: NoteChapter[],
  maxPerChapter = MAX_PER_CHAPTER
): ResolvedHighlight[] {
  // Langkah 1 & 2: cocokkan persis + batas panjang.
  const resolved: ResolvedHighlight[] = [];
  for (const candidate of candidates) {
    const chapter = chapters.find((ch) => ch.id === candidate.chapterId);
    if (!chapter) continue;
    const exact = findExactInContent(candidate.text, chapter.content);
    if (!exact) continue;
    if (exact.length < MIN_TEXT_LENGTH || exact.length > MAX_TEXT_LENGTH) {
      continue;
    }
    resolved.push({
      chapterId: candidate.chapterId,
      text: exact,
      color: candidate.color,
    });
  }

  // Kelompokkan per bab, urutkan dari yang terpanjang (prioritas anti-overlap).
  const byChapter = new Map<number, ResolvedHighlight[]>();
  for (const r of resolved) {
    const list = byChapter.get(r.chapterId) ?? [];
    list.push(r);
    byChapter.set(r.chapterId, list);
  }
  for (const list of byChapter.values()) {
    list.sort((a, b) => b.text.length - a.text.length);
  }

  // Langkah 3 & 4: pilih per bab dengan anti-overlap & kuota, round-robin
  // antar-bab agar distribusi merata.
  const chosen: ResolvedHighlight[] = [];
  const chosenTextByChapter = new Map<number, string[]>();
  const countByChapter = new Map<number, number>();

  // Sampai total tercapai, ambil 1 kandidat dari tiap bab yang masih punya
  // kuota, bergantian (round-robin).
  const chapterIds = [...byChapter.keys()];
  let cursor = 0;
  let progressed = true;
  while (chosen.length < MAX_TOTAL && progressed) {
    progressed = false;
    for (let k = 0; k < chapterIds.length; k++) {
      if (chosen.length >= MAX_TOTAL) break;
      const cid = chapterIds[(cursor + k) % chapterIds.length];
      const list = byChapter.get(cid) ?? [];
      if ((countByChapter.get(cid) ?? 0) >= maxPerChapter) continue;
      const taken = chosenTextByChapter.get(cid) ?? [];
      // Ambil kandidat terpanjang yang belum dipilih & tidak overlap.
      let picked: ResolvedHighlight | null = null;
      for (const cand of list) {
        const norm = normalize(cand.text);
        const overlaps = taken.some(
          (t) => t.includes(norm) || norm.includes(t)
        );
        if (!overlaps) {
          picked = cand;
          break;
        }
      }
      if (picked) {
        chosen.push(picked);
        chosenTextByChapter.set(cid, [...taken, normalize(picked.text)]);
        countByChapter.set(cid, (countByChapter.get(cid) ?? 0) + 1);
        byChapter.set(
          cid,
          list.filter((c) => c !== picked)
        );
        progressed = true;
      }
    }
    cursor++;
  }

  return chosen;
}

/**
 * Hasilkan stabilo untuk semua bab sebuah catatan.
 * Mengganti stabilo AI lama (regenerasi), menyimpan yang baru, dan
 * mengembalikan jumlah highlight yang berhasil disimpan.
 *
 * `onEvent` (opsional): dipanggil realtime selama proses berjalan —
 * "status" saat AI menganalisis/menyimpan, "highlight" setiap kali satu
 * stabilo berhasil disimpan (untuk UI loading realtime di poin/teks).
 */
export type AiHighlightEvent =
  | { type: "status"; message: string; chapterId?: number }
  | { type: "highlight"; chapterId: number; text: string; color: HighlightColor };

/** Jeda antar event realtime — supaya stabilo terisi satu per satu per bab. */
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const PACING_MS = 450; // antar highlight dalam satu bab
const BAB_PACING_MS = 600; // jeda setelah status bab (biar scroll & animasi terlihat)

export async function generateHighlightsForChapters(
  noteId: string,
  chapters: NoteChapter[],
  onEvent?: (ev: AiHighlightEvent) => void,
  targetChapterId?: number
): Promise<number> {
  if (!hasAiKey()) {
    throw new Error(
      "Stabilo AI butuh API key di .env.local (mis. OPENAGENTIC_API_KEY)."
    );
  }

  const scopedChapters =
    targetChapterId != null
      ? chapters.filter((c) => c.id === targetChapterId)
      : chapters;

  const isSingleScope = targetChapterId != null;
  const maxPerChapter = isSingleScope ? 5 : MAX_PER_CHAPTER;

  const chapterList = scopedChapters
    .map((c) => {
      const clean = normalize(stripInlineMarkdown(c.content)).slice(0, 6000);
      const heading = c.id === 0 ? `Bagian 0 — ${c.title}` : `Bab ${c.id} — ${c.title}`;
      return `${heading}\n${clean}`;
    })
    .join("\n\n---\n\n")
    .slice(0, 30000);

  if (!chapterList.trim()) {
    throw new Error("Bagian catatan ini belum memiliki isi untuk ditandai.");
  }

  onEvent?.({
    type: "status",
    message: isSingleScope
      ? targetChapterId === 0
        ? "AI sedang menandai poin penting di ringkasan..."
        : `AI sedang menandai poin penting di bab ${targetChapterId}...`
      : "AI sedang membaca bab-bab catatan...",
  });

  const candidates = await aiChatJson<HighlightCandidate[]>(
    {
      system:
        "Kamu adalah guru yang menandai poin-poin penting buku catatan dengan stabilo. Jawab HANYA dengan JSON array valid, tanpa markdown atau teks lain.",
      user: `Berikut isi catatan belajar:

${chapterList}

Pilih poin-poin PENTING untuk ditandai dengan stabilo (maksimal ${maxPerChapter} per bagian${isSingleScope ? "" : ", total maksimal 15"}):
- "text": potongan teks yang PERSIS ada di konten — SALIN PERSIS apa adanya dari teks di atas (tanpa tanda ** atau *), JANGAN parafrase, JANGAN mengubah/menambah/mengurangi kata. Boleh 1 kalimat utuh atau frasa kunci, panjang 6-120 karakter (idealnya 10-75).
- "chapterId": angka ID bagian/bab tempat teks itu berasal (gunakan 0 untuk Bagian 0 / Ringkasan, atau nomor bab sesuai heading di atas).
- "color": "yellow" untuk poin penting/inti, "pink" untuk definisi/istilah/kunci, "blue" untuk contoh/data/fakta.
Prioritaskan kalimat yang berisi gagasan utama, bukan contoh bertele-tele. JANGAN menandai judul bab/heading.

Output HANYA JSON array, tanpa teks lain:
[{"chapterId": ${scopedChapters[0]?.id ?? 1}, "text": "potongan teks persis", "color": "yellow"}, ...]`,
      json: true,
      maxTokens: 9000,
      temperature: 0.2,
    },
    (raw) => {
      const clean = raw.replace(/```(?:json)?/gi, "").trim();
      const start = clean.indexOf("[");
      const end = clean.lastIndexOf("]");
      if (start === -1 || end === -1 || end <= start) {
        throw new Error("Respons AI tidak mengandung array JSON.");
      }
      const parsed = JSON.parse(clean.slice(start, end + 1)) as Record<string, unknown>[];
      if (!Array.isArray(parsed)) throw new Error("Respons AI bukan array.");
      return parsed
        .map((item) => ({
          chapterId: Number(item.chapterId),
          text: typeof item.text === "string" ? item.text.trim() : "",
          color: item.color === "pink" || item.color === "blue" ? item.color : "yellow",
        }))
        .filter(
          (c): c is HighlightCandidate =>
            Number.isInteger(c.chapterId) &&
            c.chapterId >= 0 &&
            c.text.length > 0 &&
            scopedChapters.some((ch) => ch.id === c.chapterId)
        );
    }
  );

  // Jangan hapus stabilo lama jika model tidak mengembalikan kutipan yang bisa dipakai.
  const chosen = selectHighlights(candidates, scopedChapters, maxPerChapter);
  if (!chosen.length) return 0;
  await removeAiHighlights(noteId, targetChapterId);

  // Kelompokkan per bab agar status "Menstabilo bab N..." akurat per bab.
  const byChapter = new Map<number, ResolvedHighlight[]>();
  for (const item of chosen) {
    const list = byChapter.get(item.chapterId) ?? [];
    list.push(item);
    byChapter.set(item.chapterId, list);
  }
  // Isi stabilo dari bab 0/1 → ... (urutan naik, bukan acak).
  const chapterIds = [...byChapter.keys()].sort((a, b) => a - b);

  onEvent?.({ type: "status", message: "Menandai poin penting..." });

  let saved = 0;
  for (const chapterId of chapterIds) {
    const items = byChapter.get(chapterId) ?? [];
    const chapter = scopedChapters.find((c) => c.id === chapterId);
    onEvent?.({
      type: "status",
      message:
        chapterId === 0
          ? "Menandai poin penting ringkasan..."
          : `Menandai bab ${chapterId}${chapter?.title ? ` — ${chapter.title}` : ""}...`,
      chapterId,
    });
    // Jeda singkat biar scroll ke bab terlihat dulu, lalu highlight berjalan.
    if (onEvent) await sleep(BAB_PACING_MS);
    for (const item of items) {
      const entry = await addHighlight({
        noteId,
        chapterId: item.chapterId,
        text: item.text,
        color: item.color,
        userId: AI_USER_ID,
      });
      if (entry) {
        saved++;
        onEvent?.({
          type: "highlight",
          chapterId: item.chapterId,
          text: item.text,
          color: item.color,
        });
        // Jeda antar highlight — efek "satu per satu" saat streaming.
        if (onEvent) await sleep(PACING_MS);
      }
    }
  }

  return saved;
}

/** Hapus stabilo AI tanpa generate ulang (dipakai endpoint). */
export { removeAiHighlights };
