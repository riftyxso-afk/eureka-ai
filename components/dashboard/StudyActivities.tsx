"use client";

import { Layers, Shuffle } from "lucide-react";
import { useId, useState } from "react";
import { SakugaButton, SakugaCheckbox } from "@/components/ui/sakuga";
import MarkdownView from "@/components/asisten/MarkdownView";
import FlashcardReview, { createFlashcardDeck, shuffleFlashcardDeck } from "./FlashcardReview";
import type { StudyInteraction } from "@/lib/study-interaction";

type Question = NonNullable<StudyInteraction["question"]>;
type ActivityProps = { onSend: (prompt: string) => void; disabled: boolean };

function Quiz({ question, onSend, disabled }: ActivityProps & { question: Question }) {
  const id = useId();
  const [choice, setChoice] = useState<number | null>(null);
  return <section className="study-chat-quiz" aria-labelledby={id}>
    <h3 id={id}><MarkdownView content={question.prompt} inline /></h3>
    {question.options.map((option, index) => <button
      key={index}
      type="button"
      disabled={choice !== null}
      aria-pressed={choice === index}
      onClick={() => setChoice(index)}
      data-result={choice === index ? (index === question.correct ? "correct" : "incorrect") : undefined}
    >
      <span className="study-choice-letter">{String.fromCharCode(65 + index)}</span>
      <MarkdownView content={option} className="study-choice-answer" inline />
    </button>)}
    {choice !== null && <div className="study-chat-feedback" role="status">
      <strong>{choice === question.correct ? "Tepat!" : "Belum tepat. Kita bahas alasannya."}</strong>
      <MarkdownView content={question.explanation} />
      <button type="button" disabled={disabled} onClick={() => onSend(
        `Aku memilih ${question.options[choice]} untuk soal ${question.prompt}. Bantu jelaskan alasannya.`,
      )}>Bahas jawaban</button>
      <SakugaButton onClick={() => setChoice(null)}>Coba lagi</SakugaButton>
    </div>}
  </section>;
}

function Essay({ question, disabled, onSend }: ActivityProps & { question: NonNullable<StudyInteraction["essays"]>[number] }) {
  const [answer, setAnswer] = useState("");
  return <section className="study-chat-quiz study-essay">
    <h3><MarkdownView content={question.prompt} inline /></h3>
    <label>Jawabanmu<textarea
      value={answer}
      onChange={event => setAnswer(event.target.value)}
      maxLength={3500}
      rows={4}
      placeholder="Tulis penjelasan dengan bahasamu sendiri…"
    /></label>
    <p>{answer.length}/3500 karakter</p>
    <SakugaButton disabled={disabled || !answer.trim()} onClick={() => onSend(
      `Tinjau jawaban esai saya, jelaskan bagian yang tepat, koreksi, dan satu saran perbaikan. Soal: ${question.prompt}\nKriteria: ${question.rubric.join("; ")}\nJawaban: ${answer}`,
    )}>Minta umpan balik</SakugaButton>
  </section>;
}

function Flashcards({ cards }: { cards: NonNullable<StudyInteraction["flashcards"]> }) {
  const id = useId();
  const [deck, setDeck] = useState(() => createFlashcardDeck(cards.map((card, index) => ({ ...card, id: index + 1 }))));
  const [reviewKey, setReviewKey] = useState(0);

  return <section className="study-chat-flashcards" aria-labelledby={id}>
    <header className="study-flashcard-toolbar">
      <h3 id={id}><Layers size={16} aria-hidden="true" /> Flashcard</h3>
      {!!deck.pending.length && <button type="button" className="sp-text-button" onClick={() => {
        setDeck(current => shuffleFlashcardDeck(current));
        setReviewKey(value => value + 1);
      }}><Shuffle size={15} aria-hidden="true" /> Acak urutan</button>}
    </header>
    <FlashcardReview key={reviewKey} deck={deck} setDeck={setDeck} />
  </section>;
}

export default function StudyActivities({ data, disabled, onSend, storageKey }: ActivityProps & {
  data: StudyInteraction;
  storageKey: string;
}) {
  const [completed, setCompleted] = useState<string[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || "[]");
      return Array.isArray(saved) ? saved.filter((item): item is string => typeof item === "string") : [];
    } catch {
      return [];
    }
  });
  if (!data.requested) return null;
  const questions = data.questions || (data.question ? [data.question] : []);
  return <div className="study-chat-activities">
    {!!data.steps.length && <details className="study-chat-plan">
      <summary>Rencana belajarmu · {completed.length}/{data.steps.length}</summary>
      {data.steps.map(step => <SakugaCheckbox key={step} disabled={disabled} checked={completed.includes(step)} onChange={() => {
          const next = completed.includes(step) ? completed.filter(item => item !== step) : [...completed, step];
          setCompleted(next);
          try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* The checklist works for this visit. */ }
        }}>
        <MarkdownView content={step} inline />
      </SakugaCheckbox>)}
    </details>}
    {questions.map((question, index) => <Quiz key={index} question={question} disabled={disabled} onSend={onSend} />)}
    {data.essays?.map((question, index) => <Essay key={index} question={question} disabled={disabled} onSend={onSend} />)}
    {!!data.flashcards?.length && <Flashcards cards={data.flashcards} />}
  </div>;
}