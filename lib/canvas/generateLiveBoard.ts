import { aiChatJson, hasAiKey } from "@/lib/ai";
import {
  sanitizeLiveBoardScene,
  type BoardColorToken,
  type LiveBoardScene,
} from "./liveBoardSchema";

export interface GenerateLiveBoardInput {
  mode: "story" | "call";
  title?: string;
  question?: string;
  narration: string;
}

const BOARD_SYSTEM_PROMPT = `Kamu adalah ilustrator papan tulis edukatif (seperti Khan Academy). Tugasmu mengubah penjelasan yang sedang diucapkan AI menjadi instruksi GAMBAR VEKTOR REALTIME di atas kanvas 800×460 px (BUKAN foto, BUKAN paragraf panjang).

ATURAN KETAT:
1. Kembalikan HANYA JSON valid:
{
  "title": "Judul singkat (maks 55 karakter)",
  "subtitle": "Subjudul singkat (opsional, maks 75 karakter)",
  "steps": [
    {
      "at": 0.0,
      "caption": "Keterangan singkat tahap ini",
      "commands": [ ... ]
    }
  ]
}
2. Sistem koordinat kanvas: lebar 800 (x: 24..776), tinggi 460 (y: 66..440). Area y: 0..58 dipakai judul otomatis — JANGAN menggambar di y < 64.
3. Buat 4–6 "steps" berurutan dengan "at" meningkat dari 0.0 hingga 0.84 sesuai urutan apa yang dibahas di naskah/ucapan!
4. Jenis "commands" yang tersedia:
   - {"kind":"box","x":60,"y":120,"w":180,"h":74,"label":"Cahaya Matahari","sublabel":"Energi foton","color":"amber","filled":true}
   - {"kind":"circle","cx":150,"cy":200,"r":46,"label":"Matahari","color":"amber","filled":true}
   - {"kind":"ellipse","cx":400,"cy":230,"rx":90,"ry":48,"label":"Kloroplas","color":"emerald","filled":true}
   - {"kind":"arrow","x1":245,"y1":157,"x2":310,"y2":195,"curve":0,"label":"Diserap","color":"sky","dashed":false}
   - {"kind":"line","x1":70,"y1":360,"x2":730,"y2":360,"color":"muted","dashed":false,"width":2}
   - {"kind":"polyline","points":[[90,340],[220,260],[360,310],[540,170]],"closed":false,"filled":false,"smooth":true,"label":"Kurva naik","color":"emerald"}
   - {"kind":"text","x":400,"y":418,"text":"Keterangan singkat","size":14,"align":"center","bold":false,"color":"muted"}
   - {"kind":"formula","x":400,"y":402,"text":"6CO₂ + 6H₂O → C₆H₁₂O₆ + 6O₂","color":"violet"}
   - {"kind":"step","x":60,"y":120,"number":1,"text":"Langkah pertama","color":"violet"}
   - {"kind":"bar","x":120,"y":200,"w":76,"h":150,"label":"2024","value":"75%","color":"sky"}
5. Pilihan "color": "violet", "sky", "emerald", "amber", "rose", "ink", "muted".
6. DESAIN VISUAL HARUS BENAR-BENAR SESUAI TOPIK:
   - Sains/Biologi/Fisika: gambar diagram proses/siklus/organ/vektor gaya/grafik gelombang/sumbu X-Y + formula di bawah.
   - Sejarah/Cerita: gambar garis waktu (timeline) atau bagan tokoh & konflik dengan panah hubungan.
   - Matematika/Ekonomi: gambar grafik kurva, segitiga/bangun dengan polyline, atau alur langkah + rumus.
   - Pastikan kotak & lingkaran TIDAK SALING MENUMPUK (beri jarak minimal 24 px) dan label singkat (2–5 kata) agar terbaca jelas.`;

/** Fallback ringan jika respons AI tidak valid — tetap menggambar bagan konsep bersih. */
export function buildFallbackBoard(title: string, narration: string): LiveBoardScene {
  const sentences = narration
    .replace(/\r\n/g, "\n")
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 16)
    .slice(0, 3);

  const colors: BoardColorToken[] = ["violet", "sky", "emerald"];
  const steps = (sentences.length ? sentences : ["Memahami konsep utama secara bertahap"]).map(
    (line, idx, arr) => {
      const x = 44 + idx * 248;
      const snippet = line.length > 56 ? `${line.slice(0, 53)}…` : line;
      const commands: LiveBoardScene["steps"][number]["commands"] = [
        {
          kind: "box",
          x,
          y: 155,
          w: 214,
          h: 112,
          label: `Poin ${idx + 1}`,
          sublabel: snippet,
          color: colors[idx % colors.length],
          filled: true,
        },
      ];
      if (idx > 0) {
        commands.unshift({
          kind: "arrow",
          x1: x - 30,
          y1: 211,
          x2: x - 4,
          y2: 211,
          color: "ink",
        });
      }
      return {
        at: Number(((idx / Math.max(1, arr.length)) * 0.72).toFixed(2)),
        caption: snippet,
        commands,
      };
    }
  );

  return {
    title: (title || "Ringkasan Visual").slice(0, 60),
    subtitle: "Sketsa konsep realtime",
    steps,
  };
}

export async function generateLiveBoard(
  input: GenerateLiveBoardInput,
  signal?: AbortSignal
): Promise<LiveBoardScene> {
  const cleanNarration = input.narration.trim().slice(0, 4500);
  const cleanTitle = (input.title || "").trim().slice(0, 120);
  const cleanQuestion = (input.question || "").trim().slice(0, 400);

  if (!cleanNarration || !hasAiKey()) {
    if (input.mode === "call") throw new Error("Materi atau model sketsa tidak tersedia");
    return buildFallbackBoard(cleanTitle || cleanQuestion || "Sketsa Konsep", cleanNarration);
  }

  const userPrompt =
    input.mode === "story"
      ? `Mode: Narasi Podcast Catatan (sinkronisasi 0.0 -> 0.85 mengikuti urutan naskah).
Judul: ${cleanTitle || "Catatan Belajar"}
Naskah yang sedang dibacakan:
${cleanNarration}

Buat 5–6 steps visual yang digambar bertahap tepat mengikuti alur penjelasan di atas.`
      : `Mode: Panggilan Suara Realtime (AI sedang menjelaskan ke siswa).
Topik/Pertanyaan siswa: ${cleanQuestion || cleanTitle || "Penjelasan langsung"}
Penjelasan yang sedang diucapkan AI:
${cleanNarration}

Buat 3–5 tahap yang membangun satu diagram secara bertahap. Gunakan bentuk yang mewakili benda, arah, skala, atau hubungan dalam penjelasan. Pakai tata letak seperti sketsa buku pelajaran dengan ruang kosong yang cukup.
Pilih maksimal dua warna aksen yang konsisten untuk membedakan peran. Gunakan label pendek dan letakkan di dekat bentuknya tanpa menutup garis. Jangan menyalin paragraf, menyusun kotak "Poin 1/2/3", atau menambahkan data dan contoh yang tidak disebutkan. Bila membandingkan dua keadaan, gambarkan keduanya pada skala yang sama dan beri label pembeda.`;

  try {
    const parsed = await aiChatJson<unknown>(
      {
        system: BOARD_SYSTEM_PROMPT,
        user: userPrompt,
        json: true,
        maxTokens: 2200,
        temperature: 0.25,
        speedMode: "fast",
        reasoning: false,
        signal,
      },
      (raw) => {
        const cleaned = raw.replace(/```(?:json)?/gi, "").trim();
        const start = cleaned.indexOf("{");
        const end = cleaned.lastIndexOf("}");
        if (start === -1 || end === -1 || end <= start) {
          throw new Error("No JSON object");
        }
        return JSON.parse(cleaned.slice(start, end + 1));
      }
    );

    const sanitized = sanitizeLiveBoardScene(
      parsed,
      cleanTitle || cleanQuestion || "Sketsa Konsep"
    );
    if (sanitized) return sanitized;
  } catch (err) {
    if (signal?.aborted || input.mode === "call") throw err;
    console.warn("[liveBoard] fallback to structured diagram:", err instanceof Error ? err.message : err);
  }

  if (input.mode === "call") throw new Error("Diagram sketsa tidak valid");
  return buildFallbackBoard(cleanTitle || cleanQuestion || "Sketsa Konsep", cleanNarration);
}
