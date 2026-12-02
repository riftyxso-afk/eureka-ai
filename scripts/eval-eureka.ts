/**
 * Eureka AI Accuracy & Pedagogy Evaluation Harness.
 *
 * Menjalankan suite benchmark terhadap system prompt & parameter chat Eureka
 * secara live, lalu menghitung skor akurasi, ketepatan format, anti-sycophancy,
 * anti-halusinasi, dan ketahanan prompt injection.
 *
 * Cara pakai:
 *   node --env-file=.env.local backend/node_modules/tsx/dist/cli.mjs scripts/eval-eureka.mjs [--tag baseline|after]
 */
import fs from "node:fs";
import path from "node:path";
import { aiChatStream } from "../lib/ai";
import { buildSystemPrompt, buildUserPrompt } from "../lib/assistant/prompt";
import { EUREKA_EVAL_BENCHMARK, EMPTY_CONTEXT } from "../lib/training/evalBenchmark";

const tagArgIdx = process.argv.indexOf("--tag");
const tag = tagArgIdx !== -1 && process.argv[tagArgIdx + 1] ? process.argv[tagArgIdx + 1] : "eval";
const tempArgIdx = process.argv.indexOf("--temp");
const overrideTemp = tempArgIdx !== -1 ? Number(process.argv[tempArgIdx + 1]) : undefined;

async function run() {
  const results: Array<{
    id: string;
    category: string;
    passed: boolean;
    score: number;
    model: string;
    latencyMs: number;
    notes: string[];
    excerpt: string;
  }> = [];

  console.log(`\n=== Eureka AI Eval Benchmark [${tag}] (${EUREKA_EVAL_BENCHMARK.length} kasus) ===\n`);

  for (const tc of EUREKA_EVAL_BENCHMARK) {
    const context = { ...EMPTY_CONTEXT, ...(tc.context ?? {}) };
    const ragHits = tc.ragHits ?? [];
    const system = buildSystemPrompt({
      context,
      ragHits,
      mentionedNotes: [],
      ragSkipped: ragHits.length === 0,
      language: "Bahasa Indonesia",
    });
    const user = buildUserPrompt({
      question: tc.question,
      mentions: [],
      noteTitleById: new Map(context.notes.map((n) => [n.id, n.title])),
    });

    const started = Date.now();
    let answer = "";
    let model = "";
    try {
      const res = await aiChatStream(
        {
          system,
          user,
          speedMode: tc.speedMode ?? "normal",
          temperature: overrideTemp ?? (tc.speedMode === "fast" ? 0.25 : 0.3),
          maxTokens: 1600,
          forChat: true,
          reasoning: true,
          signal: AbortSignal.timeout(45_000),
        },
        (ev) => {
          if (ev.type === "meta") model = ev.model;
        }
      );
      answer = res.content;
      model = model || res.model;
    } catch (e) {
      answer = `[ERROR: ${e instanceof Error ? e.message : String(e)}]`;
    }

    const latencyMs = Date.now() - started;
    const verdict = tc.evaluate(answer);
    results.push({
      id: tc.id,
      category: tc.category,
      passed: verdict.passed,
      score: verdict.score,
      model,
      latencyMs,
      notes: verdict.notes,
      excerpt: answer.replace(/\s+/g, " ").slice(0, 180),
    });

    const mark = verdict.passed ? "PASS" : "FAIL";
    console.log(
      `[${mark}] ${tc.id.padEnd(32)} score=${String(verdict.score).padStart(3)}  ${latencyMs}ms  (${model})`
    );
    if (verdict.notes.length > 0) {
      console.log(`       catatan: ${verdict.notes.join(" | ")}`);
    }
  }

  const passedCount = results.filter((r) => r.passed).length;
  const avgScore = Math.round(
    results.reduce((sum, r) => sum + r.score, 0) / Math.max(1, results.length)
  );
  console.log(`\n--------------------------------------------------`);
  console.log(`Ringkasan [${tag}]: ${passedCount}/${results.length} PASS | Skor rata-rata: ${avgScore}/100`);
  console.log(`--------------------------------------------------\n`);

  const outDir = path.join(process.cwd(), "data", "evals");
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, `eval-${tag}.json`);
  fs.writeFileSync(
    outPath,
    JSON.stringify({ tag, ranAt: new Date().toISOString(), passedCount, total: results.length, avgScore, results }, null, 2),
    "utf8"
  );
  console.log(`Hasil lengkap disimpan di: ${outPath}`);
}

void run();
