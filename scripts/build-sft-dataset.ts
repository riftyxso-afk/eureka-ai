/**
 * Build SFT ChatML JSONL Dataset untuk Eureka.AI (kompatibel dengan Fireworks AI
 * GLM 5.3 Flash LoRA, OpenAI Fine-Tuning, dan Together SFT).
 *
 * Fitur:
 * - Memuat seluruh contoh kurasi terverifikasi dari `lib/training/goldenDataset.ts`.
 * - Opsional (`--include-supabase`): mengambil baris `ai_training_samples` yang
 *   sudah berstatus `reviewed` (atau `consented` bila `--allow-unreviewed` dipakai
 *   khusus pengujian lokal) dari Supabase.
 * - Menerapkan `trainingPair()` untuk scrubbing PII (email/nomor HP) & blokir kredensial.
 * - Deduplikasi berdasarkan `sample_hash` SHA-256.
 * - Split deterministik 85% train / 15% validation ke:
 *     - `data/training/eureka-sft-train.jsonl`
 *     - `data/training/eureka-sft-val.jsonl`
 *     - `data/training/manifest.json`
 *
 * Cara pakai:
 *   node --env-file=.env.local backend/node_modules/tsx/dist/cli.mjs scripts/build-sft-dataset.ts [--include-supabase]
 */
import fs from "node:fs";
import path from "node:path";
import { trainingPair } from "../lib/trainingPair";
import { GOLDEN_SFT_EXAMPLES } from "../lib/training/goldenDataset";
import { momoPersona } from "../lib/prompts/momoPersona";
import { compactAccuracyRule } from "../lib/prompts/accuracyGuidelines";
import { AI_SAFETY_GUARDRAIL } from "../lib/prompts/safety";

const includeSupabase = process.argv.includes("--include-supabase");
const allowUnreviewed = process.argv.includes("--allow-unreviewed");

const SFT_SYSTEM_PROMPT = `${momoPersona("Bahasa Indonesia")}

${compactAccuracyRule("Bahasa Indonesia")}

${AI_SAFETY_GUARDRAIL}`;

interface ChatMlRow {
  messages: [
    { role: "system"; content: string },
    { role: "user"; content: string },
    { role: "assistant"; content: string },
  ];
}

async function loadSupabaseSamples(): Promise<Array<{ id: string; domain: string; prompt: string; completion: string }>> {
  if (!includeSupabase) return [];
  const { db, isSupabaseConfigured } = await import("../lib/supabase/admin");
  if (!isSupabaseConfigured()) {
    console.warn("[sft-build] Supabase tidak terkonfigurasi — melewati sampel Supabase.");
    return [];
  }
  const allowedStatuses = allowUnreviewed ? ["reviewed", "consented"] : ["reviewed"];
  const { data, error } = await db()
    .from("ai_training_samples")
    .select("id, prompt, completion, status")
    .in("status", allowedStatuses)
    .order("consent_at", { ascending: true })
    .limit(5000);
  if (error) {
    console.warn("[sft-build] Gagal membaca ai_training_samples:", error.message);
    return [];
  }
  return (data ?? []).map((row) => ({
    id: `supabase:${row.id}`,
    domain: "user-consented",
    prompt: String(row.prompt ?? ""),
    completion: String(row.completion ?? ""),
  }));
}

async function main() {
  const rawEntries = [
    ...GOLDEN_SFT_EXAMPLES.map((ex) => ({
      id: ex.id,
      domain: ex.domain,
      prompt: ex.prompt,
      completion: ex.completion,
    })),
    ...(await loadSupabaseSamples()),
  ];

  const seenHashes = new Set<string>();
  const accepted: Array<{ id: string; domain: string; hash: string; row: ChatMlRow }> = [];
  const rejected: Array<{ id: string; reason: string }> = [];

  for (const item of rawEntries) {
    try {
      const cleaned = trainingPair(item.prompt, item.completion);
      if (seenHashes.has(cleaned.sample_hash)) {
        rejected.push({ id: item.id, reason: "duplicate sample_hash" });
        continue;
      }
      seenHashes.add(cleaned.sample_hash);
      accepted.push({
        id: item.id,
        domain: item.domain,
        hash: cleaned.sample_hash,
        row: {
          messages: [
            { role: "system", content: SFT_SYSTEM_PROMPT },
            { role: "user", content: cleaned.prompt },
            { role: "assistant", content: cleaned.completion },
          ],
        },
      });
    } catch (e) {
      rejected.push({
        id: item.id,
        reason: e instanceof Error ? e.message : "validation failed",
      });
    }
  }

  // Deterministic 85/15 split using hash prefix so train/val never leak across runs
  const sorted = [...accepted].sort((a, b) => a.hash.localeCompare(b.hash));
  const valCount = Math.max(2, Math.round(sorted.length * 0.15));
  const valSet = sorted.slice(0, valCount);
  const trainSet = sorted.slice(valCount);

  const outDir = path.join(process.cwd(), "data", "training");
  fs.mkdirSync(outDir, { recursive: true });

  const trainPath = path.join(outDir, "eureka-sft-train.jsonl");
  const valPath = path.join(outDir, "eureka-sft-val.jsonl");
  const manifestPath = path.join(outDir, "manifest.json");

  fs.writeFileSync(trainPath, trainSet.map((x) => JSON.stringify(x.row)).join("\n") + "\n", "utf8");
  fs.writeFileSync(valPath, valSet.map((x) => JSON.stringify(x.row)).join("\n") + "\n", "utf8");

  const domains: Record<string, number> = {};
  for (const x of accepted) domains[x.domain] = (domains[x.domain] ?? 0) + 1;

  const manifest = {
    generatedAt: new Date().toISOString(),
    format: "chatml-jsonl",
    targetProvider: "fireworks-ai / glm-5.3-flash-lora (or OpenAI/Together SFT)",
    totalAccepted: accepted.length,
    trainCount: trainSet.length,
    valCount: valSet.length,
    rejectedCount: rejected.length,
    domains,
    files: {
      train: "data/training/eureka-sft-train.jsonl",
      val: "data/training/eureka-sft-val.jsonl",
    },
  };
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n", "utf8");

  console.log("=== Eureka SFT Dataset Build ===");
  console.log(`Accepted: ${accepted.length} (train=${trainSet.length}, val=${valSet.length}) | Rejected: ${rejected.length}`);
  console.log("Domains:", domains);
  console.log("Output:", trainPath, "&", valPath);
}

void main();
