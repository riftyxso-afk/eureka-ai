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
});
