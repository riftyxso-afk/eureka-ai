import { studyDay, summarizeStreak } from "./streak";
import { supabase } from "./supabase/client";

export const year = 2026;
export type Wrapped = ReturnType<typeof summarize>;
type Activity = { created_at: string; xp: number; label: string | null };
type Note = { created_at: string; subject: string | null };

export function summarize(attendance: string[], events: Activity[], notes: Note[], messages: {created_at:string}[] = []) {
  const days = new Set(attendance);
  const topics = new Map<string, number>();
  const features = new Map<string, number>();
  if (messages.length) features.set("Chat Momo",messages.length);
  if (notes.length) features.set("Catatan",notes.length);
  for (const message of messages) days.add(studyDay(Date.parse(message.created_at)));
  let xp = 0;
  for (const note of notes) {
    days.add(studyDay(Date.parse(note.created_at)));
    const topic = note.subject?.trim();
    if (topic) topics.set(topic, (topics.get(topic) ?? 0) + 1);
  }
  for (const event of events) {
    days.add(studyDay(Date.parse(event.created_at)));
    xp += event.xp;
    const label = event.label ?? "";
    const feature = [/kuis|quiz/i, /flashcard|kartu/i, /diskusi|chat/i, /catatan/i, /kursus/i]
      .findIndex(pattern => pattern.test(label));
    const name = ["Kuis", "Flashcard", "Diskusi", "Catatan", "Kursus"][feature];
    if (name && name !== "Catatan") features.set(name, (features.get(name) ?? 0) + 1);
  }
  const annual = [...days].filter(day => day.startsWith(year + "-") && day <= studyDay());
  const months = Array.from({length: 12}, (_, i) => annual.filter(day => Number(day.slice(5,7)) === i + 1).length);
  const rank = (map: Map<string, number>) => [...map].sort((a,b) => b[1]-a[1] || a[0].localeCompare(b[0], "id")).slice(0,3);
  return { days: annual.length, streak: summarizeStreak(annual).longest, months, topics: rank(topics), features: rank(features), xp, notes: notes.length };
}

export async function loadWrapped(signal: AbortSignal) {
  const db = supabase;
  const user = (await db?.auth.getSession())?.data.session?.user;
  if (!db || !user) throw new Error("Masuk untuk membuka Wrapped.");
  const end = new Date(Math.min(Date.now(), Date.parse("2027-01-01T00:00:00+07:00"))).toISOString();
  async function rows<T>(table: string, fields: string): Promise<T[]> {
    const all: T[] = [];
    for (let start = 0;; start += 400) {
      const chat = table === "ai_chat_messages";
      const query = db!.from(table).select(fields).eq(chat ? "ai_chat_sessions.user_id" : "user_id",user!.id);
      if (chat) query.eq("role","user");
      const { data, error } = await query
        .gte("created_at","2025-12-31T17:00:00Z").lt("created_at",end)
        .order("created_at").order("id").range(start,start+399).abortSignal(signal);
      if (error) throw error;
      all.push(...data as unknown as T[]);
      if (data.length < 400) return all;
    }
  }
  const [progress, events, notes, messages] = await Promise.all([
    db.from("progress").select("active_days").eq("user_id",user.id).abortSignal(signal).maybeSingle(),
    rows<Activity>("activity_log","created_at,xp,label"), rows<Note>("notes","created_at,subject"),
    rows<{created_at:string}>("ai_chat_messages","created_at,ai_chat_sessions!inner(user_id)")
  ]);
  if (progress.error) throw progress.error;
  return summarize(progress.data?.active_days ?? [], events, notes, messages);
}