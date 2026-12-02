const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");

function loadTsx(relPath, mocks = {}) {
  const fullPath = path.join(process.cwd(), relPath);
  const source = fs.readFileSync(fullPath, "utf8");
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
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
    URL,
    Set,
    Map,
  });
  return mod.exports;
}

test("V1 renderInlineText highlights across **bold** and *italic* without exposing raw markdown asterisks", () => {
  const { renderInlineText } = loadTsx("lib/parseNoteContent.tsx");
  const node = renderInlineText(
    "Proses **Fotosintesis** menghasilkan *oksigen* dan glukosa.",
    [{ id: "hl-1", text: "Fotosintesis menghasilkan oksigen", color: "yellow", animate: true }]
  );
  const html = renderToStaticMarkup(React.createElement("p", null, node));
  assert.ok(!html.includes("**"), `Raw bold markdown leaked: ${html}`);
  assert.ok(!html.includes("*oksigen*"), `Raw italic markdown leaked: ${html}`);
  assert.match(html, /<strong><mark[^>]*class="hl-yellow hl-ai-adding"[^>]*>Fotosintesis<\/mark><\/strong>/);
  assert.match(html, /<mark[^>]*class="hl-yellow hl-ai-adding"[^>]*> menghasilkan <\/mark>/);
  assert.match(html, /<em[^>]*><mark[^>]*class="hl-yellow hl-ai-adding"[^>]*>oksigen<\/mark><\/em>/);
});

test("V1 splitHighlightMatches resolves overlapping highlights with shortest-wins and whitespace normalization", () => {
  const { splitHighlightMatches } = loadTsx("lib/parseNoteContent.tsx");
  const segs = splitHighlightMatches("Hukum Newton kedua menyatakan F = m * a.", [
    { text: "Hukum Newton kedua menyatakan", color: "yellow" },
    { text: "Newton   kedua", color: "pink" },
  ]);
  const pink = segs.find((s) => s.color === "pink");
  assert.ok(pink, "Expected nested pink highlight to win over outer yellow");
  assert.equal(pink.text, "Newton kedua");
});

test("V2 noteHighlights anchors unique contiguous quotes, rejects ambiguous/multi-paragraph selections, and detects overlaps/orphans", () => {
  const nh = loadTsx("components/dashboard/noteHighlights.ts", {
    "@tiptap/core": { Extension: { create: (cfg) => cfg } },
    "@tiptap/pm/state": { Plugin: class {}, PluginKey: class {} },
    "@tiptap/pm/view": { Decoration: { inline: () => ({}) }, DecorationSet: { empty: {}, create: () => ({}) } },
  });

  // Minimal ProseMirror-like doc with two paragraphs, first having bold + plain text
  const p1Text = "Fotosintesis menghasilkan oksigen dan energi.";
  const p2Text = "Kata berulang dan berulang lagi.";
  const fakeDoc = {
    descendants(cb) {
      cb(
        {
          isTextblock: true,
          forEach(fn) {
            fn({ isText: true, text: "Fotosintesis" }, 0);
            fn({ isText: true, text: " menghasilkan oksigen dan energi." }, 12);
          },
        },
        0
      );
      cb(
        {
          isTextblock: true,
          forEach(fn) {
            fn({ isText: true, text: p2Text }, 0);
          },
        },
        p1Text.length + 2
      );
    },
    textBetween(from, to) {
      const full = " " + p1Text + "\n\n" + p2Text;
      return full.slice(from, to);
    },
  };

  // Unique selection across bold boundary: "Fotosintesis menghasilkan" -> positions 1..26
  const ok = nh.checkHighlightSelection(fakeDoc, 1, 26);
  assert.equal(ok.ok, true);
  assert.equal(ok.quote, "Fotosintesis menghasilkan");

  // Ambiguous duplicate word "berulang" -> refused honestly
  const p2Base = p1Text.length + 3;
  const dup = nh.checkHighlightSelection(fakeDoc, p2Base + 5, p2Base + 13);
  assert.equal(dup.ok, false);
  assert.match(dup.reason, /lebih dari sekali/i);

  // Overlapping highlight lookup & orphan classification
  const entries = [
    { id: "h1", noteId: "n1", chapterId: 1, text: "Fotosintesis menghasilkan", color: "yellow", userId: "u1", createdAt: "" },
    { id: "h2", noteId: "n1", chapterId: 1, text: "teks yang sudah dihapus", color: "pink", userId: "u1", createdAt: "" },
  ];
  const overlaps = nh.findOverlappingHighlights(fakeDoc, 5, 10, entries);
  assert.deepEqual(overlaps.map((e) => e.id), ["h1"]);

  const classified = nh.classifyHighlights(fakeDoc, entries);
  assert.equal(classified.anchoredIds.has("h1"), true);
  assert.equal(classified.orphanIds.has("h2"), true);
});

test("V1 HighlightToolbar avoids direct React DOM mutation and CSS uses safe sweep animation without ::after overlay", () => {
  const toolbarSrc = fs.readFileSync("components/note/HighlightToolbar.tsx", "utf8");
  assert.ok(!toolbarSrc.includes("extractContents"), "HighlightToolbar must not mutate React DOM with extractContents");
  assert.ok(!toolbarSrc.includes("insertNode"), "HighlightToolbar must not mutate React DOM with insertNode");
  assert.ok(!toolbarSrc.includes("replaceWith"), "HighlightToolbar must not mutate React DOM with replaceWith");
  assert.ok(toolbarSrc.includes("onMouseDown"), "HighlightToolbar must prevent selection collapse on button press");

  const cssSrc = fs.readFileSync("app/globals.css", "utf8");
  assert.ok(!cssSrc.includes(".hl-ai-adding::after"), "Must not use ::after overlay that covers text");
  assert.ok(cssSrc.includes("box-decoration-break: clone"), "Highlights must wrap cleanly across multiple lines");
  assert.ok(cssSrc.includes(".note-stabilo-yellow") && cssSrc.includes(".dark .note-stabilo-yellow"), "V2 stabilo light & dark styles must exist");
});
