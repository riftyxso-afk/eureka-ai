import { getUserId } from "@/lib/identity";
import { captureProductEvent } from "@/lib/productAnalytics";

const startsAt = Date.parse("2026-12-18T00:00:00+07:00");
const endsAt = Date.parse("2026-12-27T00:00:00+07:00");
export const christmasPreview = process.env.NODE_ENV === "development" && process.env.NEXT_PUBLIC_EUREKA_CHRISTMAS_PREVIEW === "1";
export const christmasChanged = "eureka:christmas-2026";
export const christmasActive = (now: number) => christmasPreview ||
  (process.env.NEXT_PUBLIC_EUREKA_CHRISTMAS_ENABLED !== "0" && now >= startsAt && now < endsAt);

type Mission = { hidden?: boolean; dismissed?: boolean; pendingJob?: string; noteId?: string; title?: string; quizDay?: string; returned?: boolean; completed?: boolean };
function missionStorageKey() {
  const userId = getUserId();
  return christmasChanged + ":" + (christmasPreview && userId.startsWith("user-") ? "local-preview" : userId);
}
const empty = "{}";
const fallback = new Map<string, string>();

export function christmasSnapshot() {
  if (typeof window === "undefined") return empty;
  const key = missionStorageKey();
  try { return localStorage.getItem(key) ?? fallback.get(key) ?? empty; }
  catch { return fallback.get(key) ?? empty; }
}

export function readChristmas(raw = christmasSnapshot()): Mission {
  try { return JSON.parse(raw) as Mission || {}; } catch { return {}; }
}

export function updateChristmas(update: Partial<Mission>) {
  const key = missionStorageKey();
  const value = JSON.stringify({ ...readChristmas(), ...update });
  fallback.set(key, value);
  try { localStorage.setItem(key, value); } catch { /* Session fallback. */ }
  window.dispatchEvent(new Event(christmasChanged));
}

export function selectChristmasNote(noteId: string, title?: string) {
  if (!christmasActive(Date.now()) || readChristmas().noteId) return;
  updateChristmas({ noteId, title, pendingJob: undefined });
  if (!christmasPreview) captureProductEvent({ name: "christmas_mission", properties: { step: "started" } });
}

export function completeChristmasNote(jobId: string, noteId: string, title?: string) {
  if (readChristmas().pendingJob === jobId) selectChristmasNote(noteId, title);
}

export function recordChristmasReturn() {
  if (!christmasActive(Date.now())) return;
  const mission = readChristmas();
  if (!mission.quizDay || mission.returned || mission.quizDay === christmasDay()) return;
  updateChristmas({ returned: true });
  if (!christmasPreview) captureProductEvent({ name: "christmas_mission", properties: { step: "returned" } });
}

export function christmasDay(time = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit" }).format(time);
}

export function recordChristmasPractice(noteId: string, practice: "quiz" | "cards") {
  if (!christmasActive(Date.now())) return;
  const mission = readChristmas();
  if (mission.noteId !== noteId || mission.completed) return;
  if (practice === "quiz" && !mission.quizDay) updateChristmas({ quizDay: christmasDay() });
  if (practice === "cards" && mission.quizDay && (christmasPreview || mission.quizDay !== christmasDay())) {
    recordChristmasReturn();
    updateChristmas({ completed: true });
    if (!christmasPreview) captureProductEvent({ name: "christmas_mission", properties: { step: "completed" } });
  }
}
