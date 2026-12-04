"use client";

import { useId, useState, type Dispatch, type SetStateAction } from "react";
import { ArrowLeft, ArrowRight, Check, RotateCcw } from "lucide-react";
import MarkdownView from "@/components/asisten/MarkdownView";
import PracticeFeedback from "@/components/practice/PracticeFeedback";
import "./study-practice.css";

type Flashcard = { id: number; front: string; back: string };
type Rating = "again" | "known";

export type FlashcardDeck = {
  cards: Flashcard[];
  pending: number[];
  ratings: Record<number, Rating>;
  index: number;
};

export function createFlashcardDeck(cards: Flashcard[]): FlashcardDeck {
  return { cards, pending: cards.map(card => card.id), ratings: {}, index: 0 };
}

export function shuffleFlashcardDeck(deck: FlashcardDeck): FlashcardDeck {
  const pending = [...deck.pending];
  const random = crypto.getRandomValues(new Uint32Array(pending.length));
  for (let i = pending.length - 1; i > 0; i--) {
    const j = random[i] % (i + 1);
    [pending[i], pending[j]] = [pending[j], pending[i]];
  }
  return { ...deck, pending, index: 0 };
}

export default function FlashcardReview({ deck, setDeck, onGenerate }: {
  deck: FlashcardDeck;
  setDeck: Dispatch<SetStateAction<FlashcardDeck>>;
  onGenerate?: () => void;
}) {
  const [flipped, setFlipped] = useState(false);
  const [animateFlip, setAnimateFlip] = useState(true);
  const [feedback, setFeedback] = useState<{ outcome: "correct" | "wrong"; sequence: number } | null>(null);
  const id = useId();
  const card = deck.cards.find(item => item.id === deck.pending[deck.index]);
  const known = deck.cards.filter(item => deck.ratings[item.id] === "known").length;
  const hard = deck.cards.filter(item => deck.ratings[item.id] === "again").length;

  function rate(rating: Rating) {
    if (!card || !flipped) return;
    setFeedback(current => ({ outcome: rating === "known" ? "correct" : "wrong", sequence: (current?.sequence ?? 0) + 1 }));
    setDeck(current => {
      const pending = current.pending.filter(cardId => cardId !== card.id);
      return {
        ...current, pending, ratings: { ...current.ratings, [card.id]: rating },
        index: Math.min(current.index, Math.max(0, pending.length - 1)),
      };
    });
    setFlipped(false);
  }

  function move(offset: number) {
    setDeck(current => ({ ...current, index: Math.max(0, Math.min(current.pending.length - 1, current.index + offset)) }));
    setFlipped(false);
  }

  function repeat(onlyHard: boolean) {
    setFeedback(null);
    setDeck(current => ({
      ...current,
      pending: current.cards.filter(item => !onlyHard || current.ratings[item.id] === "again").map(item => item.id),
      index: 0,
      ratings: onlyHard ? current.ratings : {},
    }));
    setFlipped(false);
  }

  if (!deck.pending.length && deck.cards.length) return (
    <div className="sp-results">
      <PracticeFeedback outcome="complete" correct={known} wrong={hard} selfRated />
      <small>SESI LATIHAN SELESAI</small>
      <h2>{hard ? "Kamu sudah tahu bagian yang perlu diulang." : "Semakin banyak yang kamu ingat."}</h2>
      <div className="rf-result-stats">
        <div><strong>{known}</strong><span>Sudah paham</span></div>
        <div><strong>{hard}</strong><span>Perlu diulang</span></div>
      </div>
      <div className="sp-result-actions">
        {hard > 0 && <button type="button" className="dv2-button" onClick={() => repeat(true)}>
          <RotateCcw size={16} aria-hidden="true" /> Ulangi {hard} kartu sulit
        </button>}
        <button type="button" className={hard ? "sp-text-button" : "dv2-button"} onClick={() => repeat(false)}>
          Ulangi semua kartu
        </button>
        {onGenerate && <button type="button" className="sp-text-button" onClick={onGenerate}>Buat kartu baru dengan AI</button>}
      </div>
    </div>
  );

  if (!card) return null;
  return <div className="rf-practice">
    {feedback && <PracticeFeedback key={feedback.sequence} outcome={feedback.outcome} correct={known} wrong={hard} selfRated />}
    <div className="sp-progress">
      <span>{deck.pending.length} kartu tersisa</span>
      <progress value={deck.cards.length - deck.pending.length} max={deck.cards.length} aria-label="Progres latihan kartu" />
    </div>
    <div className="rf-stage">
      <div className="rf-stage-heading">
        <span>KARTU {deck.index + 1} / {deck.pending.length}</span>
        <span>{known} dipahami · {hard} perlu diulang</span>
      </div>
      <button type="button" className="rf-flip"
        aria-label={flipped ? "Balik kembali ke pertanyaan" : "Balik kartu untuk melihat jawaban"}
        aria-describedby={`${id}-${flipped ? "back" : "front"}`}
        aria-pressed={flipped}
        onClick={event => { setAnimateFlip(event.detail !== 0); setFlipped(value => !value); }}
      >
        <span key={card.id} className={`rf-card-inner${flipped ? " is-flipped" : ""}${animateFlip ? "" : " is-instant"}`}>
          <span className="rf-face rf-front" aria-hidden={flipped}>
            <small>COBA INGAT KEMBALI</small>
            <strong id={`${id}-front`}><MarkdownView content={card.front} inline /></strong>
            <span>Ketuk untuk melihat jawaban <RotateCcw size={13} aria-hidden="true" /></span>
          </span>
          <span className="rf-face rf-back" aria-hidden={!flipped}>
            <small>JAWABAN</small>
            <strong id={`${id}-back`}><MarkdownView content={card.back} inline /></strong>
            <span>Seberapa yakin kamu sudah memahaminya?</span>
          </span>
        </span>
      </button>
      <div className="rf-navigation">
        <button type="button" className="sp-text-button" disabled={deck.index === 0} onClick={() => move(-1)}>
          <ArrowLeft size={15} aria-hidden="true" /> Sebelumnya
        </button>
        <span>{flipped ? "Nilai pemahamanmu di bawah" : "Pikirkan jawabanmu lebih dulu"}</span>
        <button type="button" className="sp-text-button" disabled={deck.index === deck.pending.length - 1} onClick={() => move(1)}>
          Berikutnya <ArrowRight size={15} aria-hidden="true" />
        </button>
      </div>
      <div className="rf-rating">
        <button type="button" disabled={!flipped} onClick={() => rate("again")}>
          <RotateCcw size={17} aria-hidden="true" /><span>Masih belajar<small>Ulangi lagi nanti</small></span>
        </button>
        <button type="button" disabled={!flipped} onClick={() => rate("known")}>
          <Check size={18} aria-hidden="true" /><span>Sudah paham<small>Lanjut ke kartu lain</small></span>
        </button>
      </div>
    </div>
  </div>;
}
