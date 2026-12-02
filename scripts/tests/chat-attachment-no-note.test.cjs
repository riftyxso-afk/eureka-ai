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

test("prepareChatAttachment accepts PDF documents for chat without converting to Note and rejects oversized/audio files", async () => {
  class MockFileReader {
    readAsDataURL(file) {
      this.result = `data:${file.type || "application/pdf"};base64,${Buffer.from("hello pdf").toString("base64")}`;
      if (this.onload) this.onload();
    }
  }

  const mod = loadTs(
    "lib/assistant/prepareChatAttachment.ts",
    {
      "./prepareChatImage": {
        prepareChatImage: async (f) => ({ filename: f.name, mimeType: "image/jpeg", dataUrl: "data:image/jpeg;base64,AA==" }),
      },
    },
    { FileReader: MockFileReader }
  );

  const pdf = await mod.prepareChatAttachment({
    name: "materi-fisika.pdf",
    type: "application/pdf",
    size: 120_000,
  });
  assert.equal(pdf.filename, "materi-fisika.pdf");
  assert.equal(pdf.mimeType, "application/pdf");
  assert.ok(pdf.dataUrl.startsWith("data:application/pdf;base64,"));

  await assert.rejects(
    () => mod.prepareChatAttachment({ name: "rekaman.mp3", type: "audio/mpeg", size: 1000 }),
    /mode Note/i
  );

  await assert.rejects(
    () => mod.prepareChatAttachment({ name: "besar.pdf", type: "application/pdf", size: 4 * 1024 * 1024 }),
    /maksimal 3 MB/i
  );
});

test("pendingPrompt falls back cleanly to in-memory handoff when sessionStorage throws QuotaExceededError", () => {
  const failingStorage = {
    setItem() {
      throw new Error("QuotaExceededError");
    },
    getItem() {
      return null;
    },
    removeItem() {},
  };

  const pendingMod = loadTs("lib/assistant/pendingPrompt.ts", {}, { sessionStorage: failingStorage });
  pendingMod.savePendingPrompt({
    prompt: "Tolong ringkas dan jelaskan isi dokumen ini.",
    sessionId: "sess-123",
    attachment: {
      filename: "bab1.pdf",
      mimeType: "application/pdf",
      dataUrl: "data:application/pdf;base64,JVBERi0xLjQ=",
    },
  });

  const read = pendingMod.readPendingPrompt("sess-123");
  assert.ok(read, "Expected in-memory pending prompt to survive sessionStorage quota error");
  assert.equal(read.attachment.filename, "bab1.pdf");
  assert.equal(pendingMod.readPendingPrompt("other-session"), null);

  pendingMod.clearPendingPrompt();
  assert.equal(pendingMod.readPendingPrompt("sess-123"), null);
});

test("Dashboard V2 attach keeps Chat mode on PDF upload and Chat page does not hijack attachment prompts to Note", () => {
  const dashSrc = fs.readFileSync("app/dashboard-v2/page.tsx", "utf8");
  const attachFn = dashSrc.slice(dashSrc.indexOf("async function attach("), dashSrc.indexOf("function chooseNotePrompt("));
  assert.ok(attachFn.includes('if (mode === "ask")'), "attach() must explicitly branch on mode === 'ask'");
  assert.ok(!attachFn.includes('setMode("note")'), "attach() must NEVER force-switch mode to 'note'");

  const chatPageSrc = fs.readFileSync("app/chat/[id]/page.tsx", "utf8");
  assert.ok(
    chatPageSrc.includes("!input.connector && !input.attachment && detectNoteIntent(input.question).isNoteRequest"),
    "Chat page must not intercept messages with file attachments as note creation requests"
  );
});
