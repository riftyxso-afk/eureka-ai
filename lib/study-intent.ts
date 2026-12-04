export type StudyActivity = "mindmap" | "quiz" | "flashcards" | "essay" | "plan" | "image" | "artifact";

export const MAX_STUDY_QUIZ_QUESTIONS = 10;

export function parseStudyPracticeCommand(prompt: string) {
  const match = /^\/(kuis|quiz|flashcard|flashcards|card|kartu)(?:\s+(?:(\d+)(?=\s|$)\s*)?([\s\S]*))?$/i.exec(prompt.trim());
  if (!match) return null;
  const activity = /^(kuis|quiz)$/i.test(match[1]) ? "quiz" : "flashcards";
  const limit = activity === "quiz" ? MAX_STUDY_QUIZ_QUESTIONS : 10;
  const count = Math.min(limit, Math.max(1, Number(match[2] ?? 3)));
  const topic = match[3]?.trim() ?? "";
  return { activity, count, topic };
}

const HIERARCHY_NOUN_RE =
  /mind\s*map|peta\s*konsep|hierarki|heirarki|silsilah|pohon\s*(?:kehidupan|keluarga|kekerabatan|filogeni|keputusan)|kekerabatan|garis\s+keturunan|dinasti|wangsa|filogeni|taksonomi|klasifikasi|bagan|struktur\s*(?:organisasi|sel|atom|pemerintahan|bumi|lapisan)|rantai\s*makanan|jaring[- ]jaring\s*makanan|family\s*tree|diagram\s*(?:pohon|alur|cabang|hierarki|silsilah)|skema\s*(?:alur|proses|klasifikasi)/i;

const DIRECT_ACTION_RE =
  /\b(buat\w*|bikin\w*|susun\w*|gambarkan|gambar\w*|petakan|tampilkan|berikan|beri|generate|create|draw|adakan|uji|urutkan|kelompokkan)\b/i;

const DENIED_RE = /\b(jangan|tanpa|tidak perlu|tidak usah|belum mau)\b/i;

export function isHierarchyRequest(prompt: string): boolean {
  const text = prompt.trim();
  if (!text || DENIED_RE.test(text)) return false;
  return HIERARCHY_NOUN_RE.test(text);
}

export function requestedStudyArtifact(prompt: string): boolean {
  const text = prompt.trim();
  if (/^(?:apa|mengapa|kenapa|bagaimana|gimana|cara)\b/i.test(text)) return false;
  const clauses = text.split(/[;.!?\n]+|\b(?:tapi|tetapi|namun)\b/i);
  return clauses.some(clause => {
    const request = clause.match(/\b(?:buat(?:kan|in)?|bikin(?:kan|in)?|susun(?:kan)?|jadikan|ubah|simpan(?:kan)?|tulis(?:kan)?|generate|create|save)\b[^.;!?\n]{0,140}?\bart[ei]fa[ck]t?\b/i);
    if (!request || request.index === undefined) return false;
    const action = clause.slice(0, request.index + request[0].length);
    if (/\b(?:jangan|tanpa|tidak|nggak|gak|belum|batal(?:kan)?)\b/i.test(action)) return false;
    return !/\b(?:tentang|mengenai|seputar|topik)\b/i.test(request[0]) || /\b(?:sebagai|jadi|menjadi|dalam bentuk)\s+art[ei]fa[ck]t?\b/i.test(request[0]);
  });
}

export function requestedStudyActivities(prompt: string, selected?: StudyActivity) {
  const command = parseStudyPracticeCommand(prompt);
  if (command) {
    return { mindmap: false, quiz: command.activity === "quiz" ? command.count : 0, essay: 0,
      flashcards: command.activity === "flashcards" ? command.count : 0, plan: false, image: false };
  }
  const text = prompt.toLowerCase();
  const direct = DIRECT_ACTION_RE.test(text);
  const denied = DENIED_RE.test(text);
  const wants = (noun: RegExp, kind: StudyActivity, maxLen = 160) =>
    selected === kind ||
    (!denied &&
      noun.test(text) &&
      (direct ||
        /^(?:tolong\s+)?(?:mind\s*map|peta\s*konsep|hierarki|heirarki|silsilah|taksonomi|bagan|klasifikasi|pohon\s+\w+|kuis|quiz|esai|essay|\d+\s*(?:soal)?)/i.test(
          text.trim()
        )) &&
      text.length < maxLen);

  const count = (pattern: RegExp, max: number) =>
    Math.min(max, Math.max(0, Number(text.match(pattern)?.[1] ?? 1)));

  const wantsHierarchyMap =
    selected === "mindmap" ||
    (!denied &&
      HIERARCHY_NOUN_RE.test(text) &&
      text.length < 400);

  return {
    mindmap: wantsHierarchyMap,
    quiz: wants(/\b(kuis|quiz|pilihan ganda|abc)\b/, "quiz")
      ? count(/(\d+)\s*(?:soal\s*)?(?:pilihan ganda|abc|kuis|quiz)/, MAX_STUDY_QUIZ_QUESTIONS)
      : 0,
    essay: wants(/\b(esai|essay|uraian)\b/, "essay")
      ? count(/(\d+)\s*(?:soal\s*)?(?:esai|essay|uraian)/, 5)
      : 0,
    flashcards: wants(/\b(flash\s*cards?|kartu (?:belajar|hafalan))\b/, "flashcards")
      ? count(/(\d+)\s*(?:buah\s*)?(?:flash\s*cards?|kartu (?:belajar|hafalan))/, 10)
      : 0,
    plan: wants(/rencana|jadwal|\d+\s*hari/, "plan"),
    image: wants(/gambar|ilustrasi/, "image"),
  };
}
