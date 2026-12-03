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
    require: (id) => (id in mocks ? mocks[id] : require(id)),
    process,
    console,
    URL,
    Set,
    Map,
  });
  return mod.exports;
}

const firecrawl = loadTs("lib/firecrawl.ts", {
  "./tavily": { isTavilyConfigured: () => false, tavilySearch: async () => [] },
});
const webQuery = loadTs("lib/assistant/webSearchQuery.ts", {
  "../firecrawl": firecrawl,
});
const autoSearch = loadTs("lib/assistant/autoWebSearch.ts");

test("Follow-ups like 'cari lagi', 'cari video yt lagi', and 'link lain' inherit Mahabharata topic instead of searching literal generic words", () => {
  const history = [
    { role: "user", content: "tolong bahas silsilah keluarga Pandu di Mahabharata" },
    { role: "assistant", content: "## Silsilah Pandu dalam Mahabharata\nPandu adalah ayah dari lima Pandawa." },
  ];

  for (const followUp of ["cari lagi", "cari video yt lagi", "cari link lain", "video lainnya dong"]) {
    assert.equal(webQuery.hasExplicitSubject(followUp), false, `"${followUp}" should NOT be treated as a new subject`);
    assert.equal(webQuery.isMoreSearchFollowUp(followUp), true, `"${followUp}" should be recognized as more-search follow-up`);
    assert.equal(autoSearch.shouldAutoSearch(followUp, history), true, `"${followUp}" must trigger auto search`);

    const topic = webQuery.extractConversationTopic(followUp, history);
    assert.match(topic, /mahabharata/i, `Topic for "${followUp}" must stay on Mahabharata, got: ${topic}`);

    const built = webQuery.buildWebSearchQuery(followUp, history);
    assert.match(built, /mahabharata/i, `Search query for "${followUp}" must stay on Mahabharata, got: ${built}`);
    assert.ok(!/\bcari lagi\b/i.test(built), `Search query must not contain literal 'cari lagi': ${built}`);
  }
});

test("groundSearchQuery prevents planner topic drift on subjectless follow-ups and preserves site: operators", () => {
  const drifted = webQuery.groundSearchQuery("resep masakan nusantara", "silsilah pandu mahabharata", "cari lagi");
  assert.equal(drifted, "silsilah pandu mahabharata");

  const ytGrounded = webQuery.groundSearchQuery("site:youtube.com/watch cari lagi", "mahabharata pandawa", "cari video lagi");
  assert.equal(ytGrounded, "site:youtube.com/watch mahabharata pandawa");

  // New explicit subject from user IS respected
  const newTopic = webQuery.groundSearchQuery("fotosintesis kloroplas", "fotosintesis kloroplas", "sekarang bahas fotosintesis kloroplas");
  assert.equal(newTopic, "fotosintesis kloroplas");

  // cleanSearchQuery must preserve site:youtube.com/watch
  assert.equal(firecrawl.cleanSearchQuery("site:youtube.com/watch mahabharata pandawa"), "site:youtube.com/watch mahabharata pandawa");
});

test("scoreAndFilterRelevance drops off-topic noise and returns fresh URLs on 'cari lagi'", () => {
  const shown = new Set(["https://www.youtube.com/watch?v=old11111111"]);
  const candidates = [
    { title: "Lagu Cari Lagi - Official Music Video", url: "https://www.youtube.com/watch?v=noise000001", excerpt: "Musik pop terbaru" },
    { title: "Kisah Mahabharata Lengkap Bagian 1", url: "https://www.youtube.com/watch?v=old11111111", excerpt: "Cerita Pandawa dan Kurawa" },
    { title: "Silsilah Pandawa & Kurawa dalam Mahabharata", url: "https://www.youtube.com/watch?v=new22222222", excerpt: "Penjelasan mendalam kisah Mahabharata" },
    { title: "Resep Nasi Goreng Kampung", url: "https://example.com/nasi-goreng", excerpt: "Cara memasak nasi goreng" },
  ];

  const ranked = webQuery.scoreAndFilterRelevance(
    candidates,
    "mahabharata penjelasan lengkap",
    "silsilah pandu mahabharata",
    shown,
    true
  );

  assert.equal(ranked.length, 1, "Off-topic results and previously shown duplicate should be filtered out when fresh relevant results exist");
  assert.equal(ranked[0].url, "https://www.youtube.com/watch?v=new22222222");
});
