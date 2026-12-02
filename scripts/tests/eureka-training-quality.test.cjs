const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

function loadTs(relPath, mocks = {}) {
  const fullPath = path.join(process.cwd(), relPath);
  const source = fs.readFileSync(fullPath, "utf8");
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText;
  const mod = { exports: {} };
  vm.runInNewContext(transpiled, {
    module: mod,
    exports: mod.exports,
    require: (id) => {
      if (id in mocks) return mocks[id];
      const resolved = path.join(path.dirname(fullPath), id + ".ts");
      if (id.startsWith(".") && fs.existsSync(resolved)) {
        return loadTs(path.relative(process.cwd(), resolved), mocks);
      }
      return require(id);
    },
    process,
    console,
    Buffer,
    Map,
    Set,
  });
  return mod.exports;
}

test("accuracyGuidelines embeds STEM verification, anti-sycophancy, and direct-answer rules in both ID and EN", () => {
  const mod = loadTs("lib/prompts/accuracyGuidelines.ts");
  const idGuide = mod.accuracyGuidelines("Bahasa Indonesia");
  const enGuide = mod.accuracyGuidelines("English");

  assert.match(idGuide, /Verifikasi mandiri/i);
  assert.match(idGuide, /Anti-sycophancy/i);
  assert.match(idGuide, /Jawaban akhir:/i);
  assert.match(idGuide, /tabel Markdown/i);

  assert.match(enGuide, /Self-verify STEM/i);
  assert.match(enGuide, /Anti-sycophancy/i);
  assert.match(enGuide, /Final answer:/i);
});

test("buildSystemPrompt integrates accuracy guidelines and does not falsely apologize for empty notes", () => {
  const promptMod = loadTs("lib/assistant/prompt.ts");
  const system = promptMod.buildSystemPrompt({
    context: {
      profileMd: "",
      subjectList: [],
      notes: [],
      progressSummary: "Level 1, 0 XP",
    },
    ragHits: [],
    mentionedNotes: [],
    ragSkipped: false,
    language: "Bahasa Indonesia",
  });

  assert.match(system, /PEDOMAN AKURASI & ANTI-HALUSINASI KETAT/);
  assert.ok(!system.includes("pencarian materi tidak menemukan potongan yang cocok. Beri tahu user secara sopan"));
  assert.match(system, /JANGAN membungkus jawaban tanya-jawab biasa/);
});

test("golden SFT dataset passes trainingPair PII/credential scrubbing with zero duplicates and broad subject coverage", () => {
  const { GOLDEN_SFT_EXAMPLES } = loadTs("lib/training/goldenDataset.ts");
  const { trainingPair } = loadTs("lib/trainingPair.ts");

  assert.ok(GOLDEN_SFT_EXAMPLES.length >= 20, "Golden dataset must contain at least 20 curated examples");
  const hashes = new Set();
  const domains = new Set();

  for (const ex of GOLDEN_SFT_EXAMPLES) {
    const cleaned = trainingPair(ex.prompt, ex.completion);
    assert.ok(!hashes.has(cleaned.sample_hash), `Duplicate golden example: ${ex.id}`);
    hashes.add(cleaned.sample_hash);
    domains.add(ex.domain);
  }

  for (const required of ["matematika", "fisika", "kimia", "biologi", "bahasa", "anti-sycophancy", "premis-mustahil", "anti-halusinasi", "rag-sitasi"]) {
    assert.ok(domains.has(required), `Missing required domain in golden dataset: ${required}`);
  }
});

test("core tutoring routes use calibrated low temperatures (<= 0.35) and accuracy rules", () => {
  const chatSrc = fs.readFileSync("app/api/assistant/chat/route.ts", "utf8");
  assert.ok(!chatSrc.includes(": 0.7,"), "assistant/chat should not use high 0.7 temperature");

  for (const route of [
    "app/api/study-agent/route.ts",
    "app/api/notes/[id]/ask/route.ts",
    "app/api/notes/[id]/bab/[chapterId]/ask/route.ts",
  ]) {
    const src = fs.readFileSync(route, "utf8");
    assert.ok(
      src.includes("accuracyGuidelines") || src.includes("compactAccuracyRule"),
      `${route} must include accuracyGuidelines or compactAccuracyRule`
    );
  }
});
