"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ListChecks } from "lucide-react";
import { MAX_STUDY_QUIZ_QUESTIONS } from "@/lib/study-intent";

export default function StudyQuizSetup({ needsTopic, onClose, onSubmit }: {
  needsTopic: boolean;
  onClose: () => void;
  onSubmit: (count: number, topic: string) => void;
}) {
  const [count, setCount] = useState("3");
  const [topic, setTopic] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const headingId = useId();
  const quantity = Number(count);
  const valid = Number.isInteger(quantity) && quantity >= 1 && quantity <= MAX_STUDY_QUIZ_QUESTIONS;
  const canSubmit = valid && (!needsTopic || topic.trim().length > 0);

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    return () => { if (element?.open) element.close(); };
  }, []);

  return <dialog className="study-quiz-setup" ref={dialog} aria-labelledby={headingId}
    onCancel={event => { event.preventDefault(); onClose(); }}>
    <form onSubmit={event => {
      event.preventDefault();
      if (canSubmit) onSubmit(quantity, topic.trim());
    }}>
      <h2 id={headingId}><ListChecks size={20} aria-hidden="true" /> Buat kuis</h2>
      <label>
        Jumlah pertanyaan
        <input type="number" min={1} max={MAX_STUDY_QUIZ_QUESTIONS} step={1}
          value={count} onChange={event => setCount(event.target.value)} inputMode="numeric" required />
      </label>
      <div className="study-quiz-presets" role="group" aria-label="Pilihan jumlah soal">
        {[3, 5, MAX_STUDY_QUIZ_QUESTIONS].map(value => <button type="button" key={value}
          aria-pressed={count === String(value)} onClick={() => setCount(String(value))}>
          {value} soal
        </button>)}
      </div>
      {needsTopic && <label>
        Topik kuis
        <input value={topic} onChange={event => setTopic(event.target.value)} placeholder="Misalnya, gerhana Matahari" maxLength={180} required />
      </label>}
      <footer>
        <button type="button" onClick={onClose}>Batal</button>
        <button type="submit" disabled={!canSubmit}>Buat kuis</button>
      </footer>
    </form>
  </dialog>;
}
