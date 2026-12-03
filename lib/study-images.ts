import { z } from "zod";
import { aiChatJson, hasAiKey } from "./ai";

export const studyVisualImageSchema = z.object({
  url: z.string().url().max(1200),
  title: z.string().trim().min(1).max(160),
  caption: z.string().trim().max(260).optional(),
  sourceUrl: z.string().url().max(1000).optional(),
  credit: z.string().trim().max(120).optional(),
  width: z.number().int().positive().max(4000).optional(),
  height: z.number().int().positive().max(4000).optional(),
});

export type StudyVisualImage = z.infer<typeof studyVisualImageSchema>;

const WIKI_UA = "EurekaAI/2.1 (https://www.eureka-ai.web.id; study-visuals)";

const JUNK_IMAGE_RE =
  /flag_of|coat_of_arms|emblem_of|seal_of|_seal\.|logo|commons-logo|wiki-letter|disambig|question_book|ambox|edit-clear|padlock|crystal_clear|nuvola|stub|icon|portrait_placeholder|no_image|symbol_question/i;

const TRIVIAL_CHAT_RE =
  /^(halo|hai|hi|hello|oke|ok|makasih|terima kasih|siap|paham|lanjut|jelaskan lagi|coba lagi|ya|tidak|bukan)\b/i;

const STOP_WORDS = new Set([
  "the", "of", "and", "in", "to", "for", "a", "an", "on", "at", "by", "from", "with", "is", "are",
  "dan", "yang", "di", "ke", "dari", "untuk", "pada", "dalam", "dengan", "atau", "adalah", "tentang",
]);

interface WikiPage {
  title?: string;
  index?: number;
  fullurl?: string;
  extract?: string;
  thumbnail?: {
    source?: string;
    width?: number;
    height?: number;
  };
}

function cleanFallbackQuery(raw: string): string {
  return raw
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/[?!.,:;"'()[\]{}]/g, " ")
    .replace(
      /\b(tolong|bantu|buatkan|buat|bikin|jelaskan|sebutkan|carikan|berikan|susun|gambarkan|tentang|mengenai|adalah|apa itu|bagaimana|mengapa|kenapa|secara|lengkap|singkat|mudah|dipahami|untuk|siswa|mahasiswa|dalam|di|ke|dari|yang|dan|atau|dengan|ini|itu)\b/gi,
      " "
    )
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
}

/** Keep only trusted HTTPS Wikimedia thumbnail URLs, stripped of tracking params. */
function normalizeWikiImageUrl(raw: string): string | null {
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:") return null;
    if (!/(^|\.)wikimedia\.org$/i.test(u.hostname)) return null;
    u.search = "";
    return u.toString();
  } catch {
    return null;
  }
}

function extractTokens(text: string): string[] {
  return [...new Set(
    text
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter((w) => w.length >= 3 && !STOP_WORDS.has(w))
  )];
}

function isRelevantPage(page: WikiPage, expectedTokens: string[]): boolean {
  if (!expectedTokens.length) return true;
  const hay = `${page.title ?? ""} ${page.extract ?? ""}`.toLowerCase();
  return expectedTokens.some((tok) => hay.includes(tok));
}

function pageToVisual(page: WikiPage, lang: "en" | "id"): StudyVisualImage | null {
  const thumb = page.thumbnail;
  if (!thumb?.source || !page.title) return null;
  if ((thumb.width ?? 0) < 240 || (thumb.height ?? 0) < 150) return null;
  if (JUNK_IMAGE_RE.test(thumb.source) || JUNK_IMAGE_RE.test(page.title)) return null;
  const url = normalizeWikiImageUrl(thumb.source);
  if (!url) return null;
  return {
    url,
    title: page.title.slice(0, 140),
    caption: page.extract?.replace(/\s+/g, " ").trim().slice(0, 200) || undefined,
    sourceUrl: page.fullurl,
    credit: lang === "id" ? "Wikipedia Indonesia" : "Wikipedia",
    width: thumb.width,
    height: thumb.height,
  };
}

/** Lookup langsung berdasarkan judul artikel Wikipedia (akurasi jauh lebih tinggi daripada search bebas). */
async function lookupWikipediaTitles(
  lang: "en" | "id",
  titles: string[],
  signal?: AbortSignal
): Promise<StudyVisualImage[]> {
  const clean = titles.map((t) => t.trim()).filter((t) => t.length >= 2).slice(0, 3);
  if (!clean.length) return [];

  const endpoint = `https://${lang}.wikipedia.org/w/api.php?` + new URLSearchParams({
    action: "query",
    format: "json",
    redirects: "1",
    titles: clean.join("|"),
    prop: "pageimages|info|extracts",
    piprop: "thumbnail",
    pithumbsize: "900",
    inprop: "url",
    exintro: "1",
    explaintext: "1",
    exsentences: "1",
    origin: "*",
  });

  const timeout = AbortSignal.timeout(4500);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  try {
    const res = await fetch(endpoint, {
      headers: { "User-Agent": WIKI_UA, Accept: "application/json" },
      signal: combined,
      cache: "no-store",
    });
    if (!res.ok) return [];
    const json = (await res.json()) as { query?: { pages?: Record<string, WikiPage> } };
    const pages = Object.values(json?.query?.pages ?? {});
    const out: StudyVisualImage[] = [];
    for (const p of pages) {
      const item = pageToVisual(p, lang);
      if (item) out.push(item);
    }
    return out;
  } catch {
    return [];
  }
}

async function searchWikipediaImages(
  lang: "en" | "id",
  query: string,
  expectedTokens: string[],
  signal?: AbortSignal
): Promise<StudyVisualImage[]> {
  const q = query.trim().slice(0, 90);
  if (q.length < 2) return [];
  const endpoint = `https://${lang}.wikipedia.org/w/api.php?` + new URLSearchParams({
    action: "query",
    format: "json",
    generator: "search",
    gsrsearch: q,
    gsrlimit: "5",
    prop: "pageimages|info|extracts",
    piprop: "thumbnail",
    pithumbsize: "900",
    inprop: "url",
    exintro: "1",
    explaintext: "1",
    exsentences: "1",
    origin: "*",
  });

  const timeout = AbortSignal.timeout(4500);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;

  try {
    const res = await fetch(endpoint, {
      headers: { "User-Agent": WIKI_UA, Accept: "application/json" },
      signal: combined,
      cache: "no-store",
    });
    if (!res.ok) return [];
    const json = (await res.json()) as { query?: { pages?: Record<string, WikiPage> } };
    const pages = Object.values(json?.query?.pages ?? {}).sort(
      (a, b) => (a.index ?? 99) - (b.index ?? 99)
    );

    const out: StudyVisualImage[] = [];
    for (const p of pages) {
      if (!isRelevantPage(p, expectedTokens)) continue;
      const item = pageToVisual(p, lang);
      if (item) out.push(item);
    }
    return out;
  } catch {
    return [];
  }
}

/** Verifikasi cepat bahwa URL gambar benar-benar merespons 200 dengan content-type image/*. */
async function verifyImageReachable(url: string, signal?: AbortSignal): Promise<boolean> {
  const timeout = AbortSignal.timeout(3000);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  try {
    const res = await fetch(url, {
      method: "HEAD",
      headers: { "User-Agent": WIKI_UA, Accept: "image/*" },
      signal: combined,
      redirect: "follow",
    });
    const ct = res.headers.get("content-type") ?? "";
    if (res.ok && ct.toLowerCase().startsWith("image/")) return true;
    if (res.status === 405 || res.status === 403) {
      const getRes = await fetch(url, {
        method: "GET",
        headers: { "User-Agent": WIKI_UA, Accept: "image/*", Range: "bytes=0-64" },
        signal: combined,
        redirect: "follow",
      });
      const getCt = getRes.headers.get("content-type") ?? "";
      void getRes.body?.cancel().catch(() => {});
      return (getRes.ok || getRes.status === 206) && getCt.toLowerCase().startsWith("image/");
    }
    return false;
  } catch {
    return false;
  }
}

interface VisualQueryPlan {
  visualHelpful: boolean;
  enTitles: string[];
  idTitles: string[];
  enQuery: string;
  idQuery: string;
}

async function resolveVisualQueries(
  prompt: string,
  title: string,
  signal?: AbortSignal
): Promise<VisualQueryPlan> {
  const fallback = cleanFallbackQuery(title || prompt);
  if (!fallback || (prompt.trim().length < 18 && TRIVIAL_CHAT_RE.test(prompt.trim()))) {
    return { visualHelpful: false, enTitles: [], idTitles: [], enQuery: "", idQuery: "" };
  }

  if (!hasAiKey()) {
    return { visualHelpful: true, enTitles: [], idTitles: [], enQuery: fallback, idQuery: fallback };
  }

  try {
    const parsed = await aiChatJson<{
      visualHelpful?: boolean;
      enTitles?: unknown;
      idTitles?: unknown;
      enQuery?: string;
      idQuery?: string;
    }>(
      {
        system:
          'Kamu membantu mencari gambar/diagram Wikipedia yang SANGAT RELEVAN untuk materi belajar siswa. Kembalikan HANYA JSON {"visualHelpful":true,"enTitles":["Judul Artikel Wikipedia Inggris 1","Judul 2"],"idTitles":["Judul Artikel Wikipedia Indonesia"],"enQuery":"2-4 kata Inggris","idQuery":"2-4 kata Indonesia"}. Contoh: untuk "hierarki silsilah kehidupan di alam semesta" -> {"visualHelpful":true,"enTitles":["Phylogenetic tree","Biological organisation"],"idTitles":["Pohon filogenetik"],"enQuery":"phylogenetic tree of life","idQuery":"pohon filogenetik kehidupan"}. Set visualHelpful:false HANYA untuk sapaan atau hitungan angka murni tanpa objek visual.',
        user: JSON.stringify({ prompt: prompt.slice(0, 400), title: title.slice(0, 120) }),
        json: true,
        maxTokens: 180,
        temperature: 0.1,
        speedMode: "fast",
        reasoning: false,
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(6500)]) : AbortSignal.timeout(6500),
      },
      (raw) => {
        const cleaned = raw.replace(/```(?:json)?/gi, "").trim();
        const s = cleaned.indexOf("{");
        const e = cleaned.lastIndexOf("}");
        if (s < 0 || e <= s) throw new Error("No JSON");
        return JSON.parse(cleaned.slice(s, e + 1));
      }
    );
    const toStrArr = (v: unknown) =>
      Array.isArray(v)
        ? v.filter((x): x is string => typeof x === "string" && x.trim().length >= 2).map((x) => x.trim().slice(0, 80)).slice(0, 2)
        : [];
    return {
      visualHelpful: parsed.visualHelpful !== false,
      enTitles: toStrArr(parsed.enTitles),
      idTitles: toStrArr(parsed.idTitles),
      enQuery: typeof parsed.enQuery === "string" ? parsed.enQuery.trim().slice(0, 80) : "",
      idQuery: typeof parsed.idQuery === "string" ? parsed.idQuery.trim().slice(0, 80) : "",
    };
  } catch {
    return { visualHelpful: true, enTitles: [], idTitles: [], enQuery: fallback, idQuery: fallback };
  }
}

/**
 * Ambil 1–2 gambar edukatif relevan & terverifikasi (anti-broken image) untuk
 * memperkaya penjelasan di Mode Belajar. Tidak pernah melempar error.
 */
export async function fetchStudyVisualImages(
  prompt: string,
  title: string,
  signal?: AbortSignal,
  maxImages = 2
): Promise<StudyVisualImage[]> {
  try {
    const plan = await resolveVisualQueries(prompt, title, signal);
    if (!plan.visualHelpful) return [];

    // 1. Direct article title lookups first (highest topical precision)
    const [enDirect, idDirect] = await Promise.all([
      lookupWikipediaTitles("en", plan.enTitles, signal),
      lookupWikipediaTitles("id", plan.idTitles, signal),
    ]);

    const candidates: StudyVisualImage[] = [...enDirect, ...idDirect];

    // 2. Supplement with relevance-filtered Wikipedia search if < maxImages
    if (candidates.length < maxImages) {
      const enTokens = extractTokens(`${plan.enTitles.join(" ")} ${plan.enQuery}`);
      const idTokens = extractTokens(`${plan.idTitles.join(" ")} ${plan.idQuery}`);
      const [enSearch, idSearch] = await Promise.all([
        plan.enQuery ? searchWikipediaImages("en", plan.enQuery, enTokens, signal) : Promise.resolve([]),
        plan.idQuery ? searchWikipediaImages("id", plan.idQuery, idTokens, signal) : Promise.resolve([]),
      ]);
      candidates.push(...enSearch, ...idSearch);
    }

    const deduped: StudyVisualImage[] = [];
    const seen = new Set<string>();
    for (const item of candidates) {
      if (seen.has(item.url)) continue;
      seen.add(item.url);
      deduped.push(item);
      if (deduped.length >= 4) break;
    }

    const verified: StudyVisualImage[] = [];
    for (const candidate of deduped) {
      if (signal?.aborted) break;
      const ok = await verifyImageReachable(candidate.url, signal);
      if (ok) {
        verified.push(candidate);
        if (verified.length >= maxImages) break;
      }
    }
    return verified;
  } catch {
    return [];
  }
}
