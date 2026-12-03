import { cleanSearchQuery } from "../firecrawl";

type SearchMessage = { role: string; content: string };

// Kata perintah/follow-up generik yang BUKAN merupakan subjek/topik baru.
const GENERIC_REQUEST =
  /\b(?:apa|itu|ini|nya|yang|yg|dan|di|ke|dari|untuk|dengan|lebih|lagi|saja|aja|dong|ya|yah|nih|deh|coba|tolong|bantu|mohon|kasih|kasi|buatkan|buat|bikin|berikan|beri|tambah|tambahkan|tampilkan|lihat|cari|carikan|telusuri|temukan|search|find|browse|contoh|kartu|hafalan|flashcards?|kuis|quiz|ringkasan|rangkuman|singkat|lanjutkan|lanjut|jelas|jelaskan|detail|lengkap|mendalam|rumus|sumber|sumbernya|referensi|tadi|tersebut|terkait|terbaru|tentangnya|mencatatnya|penulisnya|asalnya|sejarahnya|lain|lainnya|berbeda|beda|baru|banyak|video|videos|videonya|youtube|yt|link|links|linknya|tautan|url|web|website|situs|artikel|artikelnya|paper|jurnal|berita|materi|penjelasan|pembahasan|rekomendasi|how|what|is|the|this|that|it|of|a|an|explain|more|another|other|different|again|examples?|summarize)\b/gi;

const FOLLOW_UP_MORE_RE =
  /\b(?:cari(?:kan)?\s+(?:lagi|ulang|yang\s+lain|lain(?:nya)?|lebih\s+banyak|tambahan)|(?:video|youtube|yt|link|tautan|sumber|referensi|artikel|paper|jurnal)\s+(?:lagi|lain(?:nya)?|tambahan|berbeda|baru|lebih\s+banyak)|(?:tambah|kasih|beri(?:kan)?)\s+(?:lagi|lain(?:nya)?|video|link|sumber)|(?:find|search)\s+(?:more|again|another|other))\b/i;

const RELEVANCE_STOP = new Set([
  "dan", "yang", "dari", "untuk", "pada", "dalam", "dengan", "atau", "adalah", "tentang", "ini", "itu",
  "the", "and", "for", "with", "from", "that", "this", "into", "about", "what", "how",
  "youtube", "video", "videos", "penjelasan", "pembahasan", "materi", "belajar", "lengkap",
  "singkat", "artikel", "sumber", "referensi", "berita", "indonesia", "terkini", "latest", "jurnal", "ilmiah",
]);

function stripGenericWords(text: string): string {
  return cleanSearchQuery(text)
    .replace(GENERIC_REQUEST, " ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** True hanya bila teks benar-benar menyebut topik/entitas spesifik (bukan sekadar "cari lagi" / "video yt lain"). */
export function hasExplicitSubject(text: string): boolean {
  const remaining = stripGenericWords(text);
  return remaining.length >= 3;
}

/** True bila pengguna meminta mencari tambahan/variasi sumber dari topik yang sedang dibahas. */
export function isMoreSearchFollowUp(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  if (FOLLOW_UP_MORE_RE.test(trimmed)) return true;
  return !hasExplicitSubject(trimmed) && /\b(?:cari|carikan|lagi|lain|lainnya|tambahan|video|yt|youtube|link|sumber|more|again)\b/i.test(trimmed);
}

/**
 * Ambil topik aktif dari percakapan:
 * - Jika pertanyaan sekarang sudah menyebut subjek eksplisit, pakai subjek itu.
 * - Jika pertanyaan sekarang hanyalah follow-up pendek ("cari lagi", "cari video yt lain", "link lain"),
 *   telusuri pesan user sebelumnya (atau fallbackTitle sesi) yang memiliki subjek nyata.
 */
export function extractConversationTopic(
  question: string,
  history: readonly SearchMessage[],
  fallbackTitle?: string
): string {
  const currentSubject = stripGenericWords(question);
  if (currentSubject.length >= 3) {
    return currentSubject.slice(0, 120);
  }

  for (const message of [...history].reverse()) {
    if (message.role !== "user" || message.content.trim() === question.trim()) continue;
    const subject = stripGenericWords(message.content);
    if (subject.length >= 3) {
      return subject.slice(0, 120);
    }
  }

  if (fallbackTitle && hasExplicitSubject(fallbackTitle)) {
    return stripGenericWords(fallbackTitle).slice(0, 120);
  }

  // Fallback terakhir: cek pesan asisten terakhir bila judul sesi tidak tersedia
  for (const message of [...history].reverse()) {
    if (message.role !== "assistant") continue;
    const firstHeading = message.content.match(/^#{1,3}\s+([^\n]{4,80})/m)?.[1];
    if (firstHeading && hasExplicitSubject(firstHeading)) {
      return stripGenericWords(firstHeading).slice(0, 120);
    }
  }

  return cleanSearchQuery(question);
}

/** Prioritize the current question. Only inherit context for subjectless follow-ups. */
export function buildWebSearchQuery(
  question: string,
  history: readonly SearchMessage[],
  fallbackTitle?: string
): string {
  const current = cleanSearchQuery(question);
  if (hasExplicitSubject(question)) return current;

  const topic = extractConversationTopic(question, history, fallbackTitle);
  if (topic) {
    // Jangan campur kata generik "cari lagi" / "lain" ke dalam query akhir!
    const qualifier = /\b(?:video|youtube|yt)\b/i.test(question)
      ? "video penjelasan"
      : /\b(?:paper|jurnal|penelitian)\b/i.test(question)
        ? "jurnal penelitian"
        : /\b(?:berita|terbaru|terkini)\b/i.test(question)
          ? "berita terkini"
          : "";
    return cleanSearchQuery(qualifier ? `${topic} ${qualifier}` : topic).slice(0, 150);
  }

  return current;
}

function significantTokens(text: string): string[] {
  return [
    ...new Set(
      text
        .toLowerCase()
        .replace(/site:[^\s]+/gi, " ")
        .split(/[^\p{L}\p{N}]+/u)
        .filter((t) => t.length >= 3 && !RELEVANCE_STOP.has(t))
    ),
  ];
}

/**
 * Pastikan query alat pencarian (dari LLM planner maupun fallback) tidak pernah
 * melenceng dari topik aktif saat pengguna mengirim follow-up tanpa subjek.
 */
export function groundSearchQuery(
  rawQuery: string,
  activeTopic: string,
  userPrompt: string
): string {
  const cleanedRaw = rawQuery.replace(/\s+/g, " ").trim();
  const topic = activeTopic.trim();
  if (!topic) return cleanedRaw;

  // Pertahankan operator site:domain bila sengaja dipakai untuk penelusuran situs yang sama
  const siteMatch = cleanedRaw.match(/\bsite:[^\s]+/i)?.[0] ?? "";
  const withoutSite = cleanedRaw.replace(/\bsite:[^\s]+/gi, " ").trim();

  // Jika query mentah tidak punya subjek nyata (mis. "cari lagi", "video lain")
  if (!hasExplicitSubject(withoutSite)) {
    return [siteMatch, topic].filter(Boolean).join(" ").trim().slice(0, 180);
  }

  // Jika prompt user adalah follow-up tanpa subjek, query WAJIB mengandung minimal 1 token topik aktif
  if (!hasExplicitSubject(userPrompt)) {
    const topicTokens = significantTokens(topic);
    const queryLower = withoutSite.toLowerCase();
    const sharesTopic = topicTokens.some((tok) => queryLower.includes(tok));
    if (!sharesTopic) {
      return [siteMatch, topic].filter(Boolean).join(" ").trim().slice(0, 180);
    }
  }

  return cleanedRaw.slice(0, 180);
}

/**
 * Skor & saring hasil pencarian web / video YouTube agar hanya hasil yang benar-benar
 * relevan dengan query + topik aktif yang lolos. Saat `preferFresh` aktif ("cari lagi"),
 * URL yang sudah pernah ditampilkan didorong ke belakang atau dibuang bila ada hasil baru.
 */
export function scoreAndFilterRelevance<
  T extends { title: string; url: string; excerpt?: string; description?: string }
>(
  items: T[],
  query: string,
  activeTopic = "",
  previouslyShownUrls?: ReadonlySet<string>,
  preferFresh = false
): T[] {
  if (!items.length) return [];
  const topicTokens = significantTokens(activeTopic || query);
  const queryTokens = significantTokens(query);
  const tokens = [...new Set([...topicTokens, ...queryTokens])];

  const normalizeUrlKey = (u: string) => u.split("#")[0].replace(/\/$/, "").toLowerCase();

  const scored = items.map((item) => {
    const titleLower = (item.title || "").toLowerCase();
    const bodyLower = `${item.excerpt || ""} ${item.description || ""}`.toLowerCase();
    const urlLower = (item.url || "").toLowerCase();

    let score = 0;
    let topicHits = 0;
    for (const tok of tokens) {
      const inTitle = titleLower.includes(tok);
      const inUrl = urlLower.includes(tok);
      const inBody = bodyLower.includes(tok);
      if (inTitle) score += 3;
      if (inUrl) score += 1.5;
      if (inBody) score += 1;
      if ((inTitle || inUrl || inBody) && topicTokens.includes(tok)) {
        topicHits++;
      }
    }
    const alreadyShown = Boolean(previouslyShownUrls?.has(normalizeUrlKey(item.url)));
    return { item, score, topicHits, alreadyShown };
  });

  // Buang hasil yang sama sekali tidak menyentuh topik (noise/off-topic)
  let filtered =
    tokens.length > 0
      ? scored.filter((entry) => entry.score > 0 && (topicTokens.length === 0 || entry.topicHits > 0))
      : scored;

  // Jika filter terlalu ketat karena sinonim/terjemahan, fallback ke skor > 0
  if (!filtered.length && tokens.length > 0) {
    filtered = scored.filter((entry) => entry.score > 0);
  }

  // Saat pengguna minta "cari lagi", utamakan hasil yang BELUM pernah ditampilkan
  if (preferFresh && previouslyShownUrls?.size) {
    const freshOnly = filtered.filter((entry) => !entry.alreadyShown);
    if (freshOnly.length > 0) {
      filtered = freshOnly;
    }
  }

  filtered.sort((a, b) => {
    if (preferFresh && a.alreadyShown !== b.alreadyShown) {
      return a.alreadyShown ? 1 : -1;
    }
    return b.score - a.score;
  });

  return filtered.map((entry) => entry.item);
}
