"use client";

import { useEffect, useRef, useState } from "react";
import { apiFetch } from "@/lib/apiClient";
import PracticeLoading from "@/components/practice/PracticeLoading";
import PracticeFeedback from "@/components/practice/PracticeFeedback";
import {
  Check,
  FileText,
  Lightbulb,
  Loader2,
  RefreshCw,
  Sparkles,
  X,
} from "lucide-react";
import { getUserId } from "@/lib/identity";

interface QuizQuestion {
  id: number;
  question: string;
  options: string[];
  answer: number;
  explanation: string;
}

/**
 * Kuis AI dari percakapan sesi chat (command /kuis).
 * Materi: seluruh isi sesi + catatan yang di-mention. Hasil ephemeral —
 * digenerate ulang tiap dibuka, tidak disimpan ke study-store.
 */
export default function ChatQuizModal({
  open,
  sessionId,
  onClose,
}: {
  open: boolean;
  sessionId: string;
  onClose: () => void;
}) {
  const request = useRef<AbortController | null>(null);
  const [count, setCount] = useState(5);
  const [questions, setQuestions] = useState<QuizQuestion[] | null>(null);
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [checked, setChecked] = useState<number[]>([]);
  const [lastChecked, setLastChecked] = useState<number | null>(null);
  const [generating, setGenerating] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const generate = async (c: number = count) => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setGenerating(true);
    setError(null);
    setSubmitted(false);
    setAnswers({});
    setChecked([]);
    setLastChecked(null);
    try {
      const res = await apiFetch("/api/assistant/quiz", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, userId: getUserId(), count: c }),
        signal: controller.signal,
      });
      const data = await res.json();
      if (controller.signal.aborted || request.current !== controller) return;
      if (!res.ok) {
        setError(data.error ?? "Gagal membuat kuis.");
        return;
      }
      if (!Array.isArray(data.questions) || !data.questions.length) {
        setError("Soal belum tersedia. Coba buat kuis lagi.");
        return;
      }
      setQuestions(data.questions);
    } catch {
      if (!controller.signal.aborted) setError("Gagal terhubung ke server.");
    } finally {
      if (request.current === controller) setGenerating(false);
    }
  };

  // Auto-generate langsung saat modal dibuka (command /kuis): popup muncul
  // dengan state loading, tanpa perlu klik tombol. "Ulangi" kembali ke layar
  // pemilihan jumlah soal untuk generate ulang.
  useEffect(() => {
    if (open) {
      setCount(5);
      setQuestions(null);
      setAnswers({});
      setChecked([]);
      setLastChecked(null);
      setSubmitted(false);
      setError(null);
      void generate(5);
    }
    return () => request.current?.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, sessionId]);

  const score = questions
    ? questions.filter((q) => answers[q.id] === q.answer).length
    : 0;
  const checkedScore = questions?.filter(q => checked.includes(q.id) && answers[q.id] === q.answer).length ?? 0;

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center overflow-y-auto bg-black/40 p-3 pb-[max(12px,env(safe-area-inset-bottom))] sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="card-clay m-auto w-full max-w-lg max-h-[82dvh] overflow-y-auto sm:max-h-[85dvh] p-4 sm:!p-6 rounded-clay !shadow-none"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 sm:mb-4 flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-base sm:text-lg font-extrabold text-clay-dark">
            <FileText size={18} className="text-clay-primary" /> Kuis dari Percakapan
          </h2>
          <button
            onClick={onClose}
            aria-label="Tutup"
            className="btn-clay-ghost !min-h-[44px] !px-2.5"
          >
            <X size={16} />
          </button>
        </div>

        {!questions && !generating && (
          <div className="space-y-4">
            <div>
              <label className="mb-1 block text-xs font-bold text-clay-muted">
                Jumlah soal
              </label>
              <div className="flex gap-2">
                {[5, 8, 10].map((n) => (
                  <button
                    key={n}
                    onClick={() => setCount(n)}
                    className={`btn-clay-ghost flex-1 !min-h-[44px] text-sm ${
                      count === n
                        ? "!border-clay-primary !bg-clay-primary !text-white !shadow-clay-sm"
                        : ""
                    }`}
                  >
                    {n} soal
                  </button>
                ))}
              </div>
            </div>
            <button
              onClick={() => generate()}
              disabled={generating}
              className="btn-clay-primary w-full !min-h-[46px] sm:!min-h-[48px] disabled:opacity-60"
            >
              {generating ? (
                <>
                  <Loader2 size={18} className="mr-2 animate-spin" />
                  Membuat soal...
                </>
              ) : (
                <>
                  <Sparkles size={18} className="mr-2" />
                  Buat Kuis dari Percakapan
                </>
              )}
            </button>
            {error && (
              <p className="rounded-clay-md border-2 border-red-200 bg-red-50 p-3 sm:p-4 text-xs sm:text-sm font-semibold text-red-600">
                {error}
              </p>
            )}
          </div>
        )}

        {generating && <PracticeLoading kind="quiz" count={count} />}

        {questions && !generating && (
          <div className="space-y-5">
            {submitted && <PracticeFeedback outcome="complete" correct={score} wrong={questions.length - score} />}
            <div className="flex items-center justify-between">
              <div className="text-sm font-extrabold text-clay-dark">
                {submitted
                  ? `Skor: ${score}/${questions.length}`
                  : `${questions.length} soal`}
              </div>
              <button
                onClick={() => {
                  // "Ulangi" → kembali ke layar pilih jumlah soal.
                  setQuestions(null);
                  setAnswers({});
                  setChecked([]);
                  setLastChecked(null);
                  setSubmitted(false);
                }}
                className="btn-clay-ghost !min-h-[34px] !px-3 text-xs"
              >
                <RefreshCw size={13} className="mr-1.5" />
                Ulangi
              </button>
            </div>

            {questions.map((q, qi) => {
              const chosen = answers[q.id];
              const reviewed = submitted || checked.includes(q.id);
              return (
                <div
                  key={q.id}
                  className="rounded-clay-md border-2 border-clay-shadow/40 bg-clay-cream/60 p-3 sm:p-4"
                >
                  <div className="mb-2 text-xs sm:text-sm font-extrabold text-clay-dark leading-relaxed">
                    {qi + 1}. {q.question}
                  </div>
                  <div className="space-y-1.5">
                    {q.options.map((opt, oi) => {
                      let cls = "border-clay-shadow/40 hover:border-clay-primary/50";
                      if (reviewed) {
                        if (oi === q.answer) cls = "border-green-400 bg-green-50";
                        else if (chosen === oi) cls = "border-red-300 bg-red-50";
                        else cls = "border-clay-shadow/40 opacity-70";
                      } else if (chosen === oi) {
                        cls = "border-clay-primary bg-clay-primary/10";
                      }
                      return (
                        <button
                          key={oi}
                          data-result={reviewed ? oi === q.answer ? "correct" : chosen === oi ? "wrong" : undefined : undefined}
                          disabled={reviewed}
                          onClick={() =>
                            setAnswers((prev) => ({ ...prev, [q.id]: oi }))
                          }
                          className={`practice-answer flex w-full items-center gap-2 rounded-xl border-2 bg-clay-cream px-3 py-2.5 sm:py-3 text-left text-xs sm:text-sm font-semibold text-clay-dark transition-colors disabled:cursor-default min-h-[44px] ${cls}`}
                        >
                          <span
                            className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-extrabold ${
                              oi === 0
                                ? "bg-violet-200 text-violet-800"
                                : oi === 1
                                  ? "bg-amber-200 text-amber-800"
                                  : oi === 2
                                    ? "bg-emerald-200 text-emerald-800"
                                    : "bg-sky-200 text-sky-800"
                            }`}
                          >
                            {reviewed && oi === q.answer ? (
                              <Check size={13} />
                            ) : (
                              String.fromCharCode(65 + oi)
                            )}
                          </span>
                          {opt}
                        </button>
                      );
                    })}
                  </div>
                  {!reviewed && <button type="button"
                    aria-label={`Periksa jawaban soal ${qi + 1}`}
                    disabled={chosen === undefined}
                    className="practice-check-answer"
                    onClick={() => {
                      if (chosen === undefined) return;
                      setChecked(current => [...new Set([...current, q.id])]);
                      setLastChecked(q.id);
                    }}>Periksa jawaban</button>}
                  {!submitted && lastChecked === q.id && <PracticeFeedback key={q.id}
                    outcome={chosen === q.answer ? "correct" : "wrong"}
                    correct={checkedScore} wrong={checked.length - checkedScore} />}
                  {reviewed && q.explanation && (
                    <p className="mt-2 flex items-start gap-2 rounded-xl bg-clay-beige px-3 py-2 text-xs font-medium text-clay-dark leading-relaxed">
                      <Lightbulb size={14} className="mt-0.5 shrink-0 text-clay-secondary" />
                      <span>{q.explanation}</span>
                    </p>
                  )}
                </div>
              );
            })}

            {!submitted && (
              <button
                onClick={() => {
                  if (Object.keys(answers).length < questions.length) return;
                  setSubmitted(true);
                }}
                className="btn-clay-primary w-full !min-h-[46px] sm:!min-h-[48px]"
              >
                Kumpulkan Jawaban
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
