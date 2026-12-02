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
      return require(id);
    },
    process,
    console,
    Buffer,
    Uint8Array,
    ArrayBuffer,
    DataView,
    AbortSignal,
    fetch: global.fetch,
    Set,
    Map,
  });
  return mod.exports;
}

test("resolveGeminiStoryVoice maps female and male podcast voices accurately", () => {
  const voices = loadTs("lib/storyVoices.ts");
  const f = voices.resolveGeminiStoryVoice({ gender: "female" });
  const m = voices.resolveGeminiStoryVoice({ gender: "male" });
  const orus = voices.resolveGeminiStoryVoice({ voiceId: "gemini-male-orus" });
  const aoede = voices.resolveGeminiStoryVoice({ voiceId: "gemini-female-aoede" });

  assert.equal(f.gender, "female");
  assert.equal(f.voiceName, "Sulafat");
  assert.equal(m.gender, "male");
  assert.equal(m.voiceName, "Charon");
  assert.equal(orus.voiceName, "Orus");
  assert.equal(aoede.voiceName, "Aoede");
});

test("splitNarrationChunks and buildEstimatedCues preserve content and monotonic timing", () => {
  const voices = loadTs("lib/storyVoices.ts");
  const audioMod = loadTs("lib/podcastAudio.ts");
  const geminiTts = loadTs("lib/audio/geminiTts.ts", {
    "@/lib/storyVoices": voices,
    "@/lib/podcastAudio": audioMod,
  });

  const sample = [
    "Halo, aku Bima. Hari ini kita bahas fotosintesis dengan santai.",
    "Intinya tumbuhan memakai cahaya matahari untuk mengubah air dan karbon dioksida menjadi glukosa.",
    "Hasil sampingannya adalah oksigen yang kita hirup setiap hari.",
  ].join(" ");

  const chunks = geminiTts.splitNarrationChunks(sample, 100);
  assert.ok(chunks.length >= 2, "Expected long narration to split into multiple chunks");
  assert.ok(chunks.every((c) => c.length <= 100), "Every chunk must respect maxChars");

  const cues = geminiTts.buildEstimatedCues(sample, 18.5);
  assert.equal(cues.length, 4);
  assert.equal(cues[0].start, 0);
  assert.equal(cues[cues.length - 1].end, 18.5);
  for (let i = 1; i < cues.length; i++) {
    assert.ok(cues[i].start >= cues[i - 1].start, "Cue starts must be monotonic");
  }
});

test("ai-highlights selectHighlights matches chapter 0 (Ringkasan) and strips inline markdown markers", () => {
  const aiHighlights = loadTs("lib/ai-highlights.ts", {
    "./ai": { aiChatJson: async () => [], hasAiKey: () => false },
    "./highlights-store": { addHighlight: async () => null, removeAiHighlights: async () => 0 },
  });

  const chosen = aiHighlights.selectHighlights(
    [
      { chapterId: 0, text: "Fotosintesis mengubah energi cahaya menjadi kimia", color: "yellow" },
      { chapterId: 0, text: "klorofil di daun", color: "pink" },
    ],
    [
      {
        id: 0,
        title: "Ringkasan",
        content: "**Fotosintesis** mengubah energi cahaya menjadi kimia melalui *klorofil* di daun.",
      },
    ],
    5
  );

  assert.equal(chosen.length, 2);
  assert.equal(chosen[0].chapterId, 0);
  assert.equal(chosen[0].text, "Fotosintesis mengubah energi cahaya menjadi kimia");
});
