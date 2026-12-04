"use client";
import { recordChristmasPractice } from "@/lib/christmas-mission";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, Shuffle } from "lucide-react";
import { apiFetch } from "@/lib/apiClient";
import { getUserId } from "@/lib/identity";
import type { Flashcard } from "@/lib/study-store";
import type { Note } from "@/lib/types";
import PracticeLoading from "@/components/practice/PracticeLoading";
import FlashcardReview, { createFlashcardDeck, shuffleFlashcardDeck, type FlashcardDeck } from "./FlashcardReview";

const EMPTY = createFlashcardDeck([]);
function cardsFrom(value: unknown): Flashcard[] { return Array.isArray(value) ? value.filter(c => c && typeof c.front === "string" && c.front.trim() && typeof c.back === "string" && c.back.trim()).slice(0, 30).map((c, i) => ({ ...c, id: i + 1 })) : []; }
export default function RoomFlashcards({ note }: { note: Note }) {
  const [deck, setDeck] = useState<FlashcardDeck>(EMPTY);
  const [reviewKey, setReviewKey] = useState(0);
  const [busy, setBusy] = useState(false); const [ready, setReady] = useState(false); const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null); const lock = useRef(false);
  const key = `eureka:v2:flashcards:${getUserId()}:${note.id}`;
  const revision = useMemo(() => JSON.stringify([note.title, note.chapters]), [note]);
  useEffect(() => {
    try {
      const cached = JSON.parse(sessionStorage.getItem(key) || "null"); const cards = cardsFrom(cached?.deck?.cards);
      if (cached?.revision === revision && cards.length && cards.length === cached.deck.cards.length) {
        const ids = cards.map(c => c.id); const pending = Array.isArray(cached.deck.pending) ? [...new Set<number>(cached.deck.pending.filter((id: number) => ids.includes(id)))] : ids;
        const ratings: FlashcardDeck["ratings"] = {};
        cards.forEach(c => { const rating = cached.deck.ratings?.[c.id]; if (rating === "again" || rating === "known") ratings[c.id] = rating; });
        const missing = ids.filter(id => !pending.includes(id) && !ratings[id]);
        setDeck({ cards, pending: [...pending, ...missing], ratings, index: Math.max(0, Math.min(Math.max(0, pending.length - 1), Math.floor(Number(cached.deck.index)) || 0)) });
      }
    } catch {}
    setReady(true); return () => request.current?.abort();
  }, [key, revision]);
  useEffect(() => { if (ready && deck.cards.length) { try { sessionStorage.setItem(key, JSON.stringify({ revision, deck })); } catch {} } }, [deck, key, ready, revision]);
  async function generate(fresh = false) {
    if (lock.current) return; lock.current = true; setBusy(true); setError("");
    const controller = new AbortController(); request.current = controller;
    try {
      const response = await apiFetch(`/api/notes/${note.id}/flashcards`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reuse: !fresh }), signal: AbortSignal.any([controller.signal, AbortSignal.timeout(150000)]) });
      const data = await response.json(); if (!response.ok) throw new Error(data.error || "Kartu belum bisa dibuat.");
      const cards = cardsFrom(data.cards); if (!cards.length) throw new Error("Kartu belum tersedia. Coba lagi.");
      if (!controller.signal.aborted) { setDeck(createFlashcardDeck(cards)); setReviewKey(value => value + 1); }
    } catch (failure) { if (!controller.signal.aborted) setError(failure instanceof Error && failure.name === "TimeoutError" ? "AI membutuhkan waktu lebih lama. Coba lagi sebentar." : failure instanceof TypeError ? "Koneksi terputus. Periksa koneksi, lalu coba lagi." : failure instanceof Error ? failure.message : "Kartu belum bisa disiapkan."); }
    finally { lock.current = false; setBusy(false); }
  }
  const finished = deck.cards.length > 0 && deck.pending.length === 0;
  useEffect(() => {
    if (finished) recordChristmasPractice(note.id, "cards");
  }, [finished, note.id]);
  function shuffle() {
    setDeck(current => shuffleFlashcardDeck(current));
    setReviewKey(value => value + 1);
  }

  return <section className="sp-page sp-flashcards"><div className="rm-feature-heading"><div><h1>Flashcard</h1><p>Ingat kembali, buka jawabannya, lalu nilai pemahamanmu.</p></div>{deck.cards.length > 0 && !finished && !busy && <button className="sp-text-button" onClick={shuffle}><Shuffle size={15} />Acak urutan</button>}</div><div className="sp-note-context"><span className="rm-nav-illustration" style={{ backgroundPosition: "0% 0%" }} aria-hidden="true" /><span><small>DARI CATATANMU</small><strong>{note.title}</strong></span></div>{error && <p className="rm-error" role="alert">{error}</p>}
    {busy ? <div className="sp-generation" aria-busy="true"><PracticeLoading kind="flashcards" /><button className="sp-text-button" onClick={() => { request.current?.abort(); setBusy(false); }}>Hentikan pembuatan</button></div> : !deck.cards.length ? <div className="sp-setup"><span className="rm-nav-illustration sp-large-illustration" style={{ backgroundPosition: "50% 50%" }} aria-hidden="true" /><h2>Belajar sedikit, ingat lebih lama.</h2><p>Pikirkan jawaban sebelum membalik kartu. Tandai yang sudah kamu pahami dan ulangi bagian yang masih sulit.</p><div className="rf-setup-steps"><span>1. Coba ingat</span><span>2. Balik kartu</span><span>3. Nilai sendiri</span></div><button className="dv2-button" disabled={!ready} onClick={() => void generate()}>Mulai latihan <ArrowRight size={16} /></button><button className="sp-text-button" disabled={!ready} onClick={() => void generate(true)}>Buat kartu baru dengan AI</button></div> : <FlashcardReview key={reviewKey} deck={deck} setDeck={setDeck} onGenerate={() => void generate(true)} />}
    <p className="sp-device-hint">Penilaianmu tersimpan pada sesi browser ini. Ini latihan mandiri, bukan nilai ujian.</p>
  </section>;
}
