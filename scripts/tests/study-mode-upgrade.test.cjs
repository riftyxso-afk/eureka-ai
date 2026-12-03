const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

function loadTs(relPath, mocks = {}, extraGlobals = {}) {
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
    Buffer,
    ...extraGlobals,
  });
  return mod.exports;
}

test("prepareStudyAttachment handles images, PDFs, and videos with smart defaults", async () => {
  class MockFileReader {
    readAsDataURL(file) {
      this.result = `data:${file.type || "application/octet-stream"};base64,${Buffer.from("sample").toString("base64")}`;
      if (this.onload) this.onload();
    }
  }

  const chatAttachMod = loadTs("lib/assistant/prepareChatAttachment.ts", {
    "./prepareChatImage": {
      prepareChatImage: async (f) => ({ filename: f.name, mimeType: "image/jpeg", dataUrl: "data:image/jpeg;base64,AA==" }),
    },
  }, { FileReader: MockFileReader });

  const studyAttach = loadTs(
    "lib/assistant/prepareStudyAttachment.ts",
    {
      "./prepareChatImage": {
        prepareChatImage: async (f) => ({ filename: f.name, mimeType: "image/jpeg", dataUrl: "data:image/jpeg;base64,AA==" }),
      },
      "./prepareChatAttachment": chatAttachMod,
    },
    { FileReader: MockFileReader }
  );

  const img = await studyAttach.prepareStudyAttachment({ name: "soal.png", type: "image/png", size: 50_000 });
  assert.equal(img.kind, "image");

  const pdf = await studyAttach.prepareStudyAttachment({ name: "modul.pdf", type: "application/pdf", size: 500_000 });
  assert.equal(pdf.kind, "document");

  const vid = await studyAttach.prepareStudyAttachment({ name: "praktikum.mp4", type: "video/mp4", size: 2_000_000 });
  assert.equal(vid.kind, "video");
  assert.equal(vid.mimeType, "video/mp4");

  assert.match(studyAttach.defaultStudyPromptForAttachment(img, "solve"), /verifikasinya/i);
  assert.match(studyAttach.defaultStudyPromptForAttachment(pdf, "exam"), /ujian/i);
  assert.match(studyAttach.defaultStudyPromptForAttachment(vid, "understand"), /video/i);
});

test("study-chat-pending preserves attachment and studyFocus even when sessionStorage fails", () => {
  const failingStorage = {
    setItem() { throw new Error("QuotaExceededError"); },
    getItem() { return null; },
    removeItem() {},
  };
  const mod = loadTs("lib/study-chat-pending.ts", {}, { sessionStorage: failingStorage });
  mod.saveStudyPending({
    sessionId: "study-1",
    prompt: "Bedah soal kalkulus",
    studyFocus: "solve",
    attachment: { kind: "video", filename: "kuliah.mp4", mimeType: "video/mp4", dataUrl: "data:video/mp4;base64,AA==" },
  });
  const read = mod.readStudyPending("study-1");
  assert.equal(read.studyFocus, "solve");
  assert.equal(read.attachment.filename, "kuliah.mp4");
  mod.clearStudyPending();
  assert.equal(mod.readStudyPending("study-1"), null);
});

test("Study Mode backend & prompts enforce zero hallucination, multimodal attachments, web fallback, and UI disclaimer", () => {
  const guidelines = loadTs("lib/prompts/accuracyGuidelines.ts");
  const idRules = guidelines.accuracyGuidelines("Bahasa Indonesia");
  const enRules = guidelines.accuracyGuidelines("English");
  assert.match(idRules, /NOL MENGADA-ADA|ZERO HALLUCINATION/i);
  assert.match(idRules, /Jawaban akhir:/i);
  assert.match(enRules, /Zero fabrication/i);

  const studyRoute = fs.readFileSync("app/api/study-agent/route.ts", "utf8");
  assert.ok(studyRoute.includes("extractTextFromFile"), "Study agent must extract attached PDF/Office documents");
  assert.ok(studyRoute.includes("transcribeAudioVideo"), "Study agent must transcribe attached video/audio");
  assert.ok(studyRoute.includes("visionImage"), "Study agent must pass image attachments to vision models");
  assert.ok(studyRoute.includes("retrieveViaWebFallback"), "Study agent must fall back to searchWeb when Zapi is unavailable");
  assert.ok(studyRoute.includes("temperature: 0.15"), "Study agent must run at ultra-low temperature for academic precision");

  for (const uiFile of [
    "app/dashboard-v2/page.tsx",
    "components/dashboard/StudyMode.tsx",
    "components/dashboard/StudyConversation.tsx",
    "components/asisten/Composer.tsx",
  ]) {
    const src = fs.readFileSync(uiFile, "utf8");
    assert.ok(src.includes("<AiDisclaimer"), `${uiFile} must render <AiDisclaimer /> below prompt bar`);
  }

  // StudyConversation must run autopilot (no focus switcher tabs above chat composer)
  const studyConv = fs.readFileSync("components/dashboard/StudyConversation.tsx", "utf8");
  assert.ok(!studyConv.includes("study-focus-switcher"), "StudyConversation must not render manual focus switcher tabs");
  assert.ok(studyConv.includes("<StudyImageGallery"), "StudyConversation must render verified StudyImageGallery");

  // PromptBar send button must never set transparent text color on [data-armed]
  const pbCss = fs.readFileSync("components/asisten/reactbits/PromptBar.css", "utf8");
  assert.ok(!/\.prompt-bar__send\[data-armed\][^}]*color:\s*var\(--pb-bg\)/.test(pbCss), "Armed send button must not use --pb-bg (breaks when background=transparent)");
});

test("Hierarchy/silsilah prompts auto-trigger interactive tree mindmap with orthogonal layout up to depth 5", () => {
  const intent = loadTs("lib/study-intent.ts");
  assert.equal(intent.isHierarchyRequest("buatkan heirarki silsilah kehidupan di alam semesta"), true);
  assert.equal(intent.requestedStudyActivities("buatkan heirarki silsilah kehidupan di alam semesta").mindmap, true);
  assert.equal(intent.requestedStudyActivities("susun taksonomi makhluk hidup").mindmap, true);
  assert.equal(intent.requestedStudyActivities("jangan buat mindmap tentang sel").mindmap, false);

  const mindmap = loadTs("lib/study-mindmap.ts");
  let nodes = [];
  const chain = [
    { id: "root", parentId: null, label: "Alam Semesta", detail: "Hierarki kosmik & kehidupan" },
    { id: "biosfer", parentId: "root", label: "Biosfer Bumi", detail: "Satu-satunya biosfer terverifikasi" },
    { id: "luca", parentId: "biosfer", label: "LUCA", detail: "Nenek moyang bersama terakhir" },
    { id: "eukarya", parentId: "luca", label: "Eukarya", detail: "Sel eukariotik berinti" },
    { id: "metazoa", parentId: "eukarya", label: "Metazoa (Hewan)", detail: "Organisme multiseluler heterotrof" },
    { id: "vertebrata", parentId: "metazoa", label: "Vertebrata", detail: "Hewan bertulang belakang" },
  ];
  for (const n of chain) nodes = mindmap.appendStudyMapNode(nodes, n);
  assert.equal(nodes.length, 6, "Must accept 5-level deep hierarchy trees");

  const layoutMod = loadTs("lib/study-map-layout.ts", { "./study-mindmap": mindmap });
  const layout = layoutMod.layoutStudyMap(nodes, new Set(), 1);
  assert.equal(layout.positions.length, 6);
  assert.equal(layout.edges.length, 5);
  // Horizontal left-to-right progression & smooth S-curve cubic Bézier connectors
  assert.ok(layout.positions[1].x > layout.positions[0].x, "Children must flow horizontally to the right of parent");
  assert.ok(layout.positions[0].w > 0 && layout.positions[0].h > 0, "Nodes must carry dynamic width and height");
  assert.match(layout.edges[0].path, /^M .+ C .+, .+, /, "Tree edges must use smooth horizontal cubic Bezier curves");
});

test("sanitizeAiMarkdown converts raw HTML tags inside table cells and prose while preserving code blocks", () => {
  const fmt = loadTs("lib/assistant/answerFormatting.ts");
  const dirtyTable = [
    "| 8 | Anak-anak Pandu | Putra-putri | <ul><li>Yudhishthira (anak Kunti)</li><li>Bhima (anak Kunti)</li></ul> |",
    "Ini <b>penting</b> dan lihat contoh `<ul>` di inline code.",
    "```html",
    "<ul><li>Tetap utuh di code block</li></ul>",
    "```",
  ].join("\n");

  const cleaned = fmt.sanitizeAiMarkdown(dirtyTable);
  const lines = cleaned.split("\n");
  assert.ok(!lines[0].includes("<ul>") && !lines[0].includes("<li>"), `Table cell still has raw ul/li: ${lines[0]}`);
  assert.ok(lines[0].includes("• Yudhishthira (anak Kunti)<br>• Bhima (anak Kunti)"));
  assert.ok(lines[1].includes("**penting**") && lines[1].includes("`<ul>`"));
  assert.equal(lines[3], "<ul><li>Tetap utuh di code block</li></ul>");

  const mdView = fs.readFileSync("components/asisten/MarkdownView.tsx", "utf8");
  assert.ok(mdView.includes("sanitizeAiMarkdown"), "MarkdownView must run sanitizeAiMarkdown");
  assert.ok(mdView.includes("answer-plain-block"), "MarkdownView must render multiline/ASCII code blocks as <pre className='answer-plain-block'>");
});
