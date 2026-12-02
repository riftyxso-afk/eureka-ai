const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

function loadPremium({ isPremium = false, noteCount = 0, usageCount = 0 } = {}) {
  const source = fs.readFileSync(path.join(process.cwd(), "lib/premium.ts"), "utf8");
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText;

  const mod = { exports: {} };
  const fakeDb = () => ({
    from: (table) => ({
      select: (_cols, opts) => {
        if (opts && opts.head) {
          return {
            eq() { return this; },
            gte: async () => ({
              count: table === "notes" ? noteCount : usageCount,
              error: null,
            }),
          };
        }
        return {
          eq() { return this; },
          maybeSingle: async () => ({
            data: {
              is_premium: isPremium,
              premium_tier: isPremium ? "normal" : null,
              premium_until: isPremium ? new Date(Date.now() + 86400_000).toISOString() : null,
              created_at: "2025-01-01T00:00:00.000Z",
            },
            error: null,
          }),
        };
      },
    }),
  });

  vm.runInNewContext(transpiled, {
    module: mod,
    exports: mod.exports,
    require: (id) => {
      if (id === "./supabase/admin") return { db: fakeDb };
      if (id === "./free-pro-period") return { getFreeProUntil: () => null, getWelcomeProUntil: () => null };
      return require(id);
    },
    process: { env: { NODE_ENV: "production" } },
    Date,
    console,
  });

  return mod.exports;
}

test("Free plan allows core quotas (chat, note-generate, quiz, flashcards, bab-regenerate) until cap, then returns 402", async () => {
  const underCap = loadPremium({ isPremium: false, noteCount: 4, usageCount: 2 });
  assert.equal((await underCap.enforcePremium("u1", "assistant-chat", false)).ok, true);
  assert.equal((await underCap.enforcePremium("u1", "note-generate", false)).ok, true);
  assert.equal((await underCap.enforcePremium("u1", "assistant-quiz", false)).ok, true);
  assert.equal((await underCap.enforcePremium("u1", "assistant-flashcards", false)).ok, true);
  assert.equal((await underCap.enforcePremium("u1", "bab-regenerate", false)).ok, true);

  const atCap = loadPremium({ isPremium: false, noteCount: 5, usageCount: 25 });
  for (const feat of ["assistant-chat", "note-generate", "assistant-quiz", "assistant-flashcards", "bab-regenerate"]) {
    const res = await atCap.enforcePremium("u1", feat, false);
    assert.equal(res.ok, false, `Expected ${feat} to block when free quota is exhausted`);
    assert.equal(res.status, 402);
    assert.equal(res.upgradeUrl, "/dashboard-v2/pricing");
  }
});

test("Pro-only features (assistant-image, solve-then-guide) require Pro immediately while Pro bypasses all caps", async () => {
  const free = loadPremium({ isPremium: false, noteCount: 0, usageCount: 0 });
  for (const proFeat of ["assistant-image", "solve-then-guide"]) {
    const res = await free.enforcePremium("u1", proFeat, false);
    assert.equal(res.ok, false);
    assert.equal(res.status, 402);
  }

  const pro = loadPremium({ isPremium: true, noteCount: 999, usageCount: 999 });
  for (const feat of ["assistant-chat", "note-generate", "assistant-image", "assistant-quiz", "assistant-flashcards", "bab-regenerate", "solve-then-guide"]) {
    assert.equal((await pro.enforcePremium("u1", feat)).ok, true);
  }
});

test("Core student routes & layouts stay accessible to Free users while advanced features remain Pro-gated", () => {
  const freeRoutes = [
    "app/api/assistant/sessions/route.ts",
    "app/api/assistant/sessions/[sessionId]/route.ts",
    "app/api/notes/route.ts",
    "app/api/notes/[id]/route.ts",
    "app/api/notes/[id]/quiz/route.ts",
    "app/api/notes/[id]/flashcards/route.ts",
    "app/api/notes/[id]/mindmap/route.ts",
    "app/api/tasks/route.ts",
    "app/api/exams/route.ts",
    "app/api/subjects/route.ts",
    "app/api/missions/guide/route.ts",
    "app/api/missions/learn/route.ts",
    "app/api/audio/transcribe/route.ts",
    "lib/courses/access.ts",
  ];
  for (const file of freeRoutes) {
    const src = fs.readFileSync(file, "utf8");
    assert.ok(!src.includes("requirePro("), `${file} should be open to Free users via requireAuth`);
  }

  const proRoutes = [
    "app/api/agents/loop/route.ts",
    "app/api/study-agent/route.ts",
    "app/api/call/route.ts",
    "app/api/call/session/route.ts",
    "app/api/library/route.ts",
    "app/api/notes/[id]/podcast/route.ts",
    "app/api/notes/[id]/story/route.ts",
    "app/api/connectors/authorize/route.ts",
    "app/api/courses/route.ts",
  ];
  for (const file of proRoutes) {
    const src = fs.readFileSync(file, "utf8");
    assert.ok(src.includes("requirePro("), `${file} must remain gated behind requirePro`);
  }

  // Dashboard V2 home and core layouts must not block Free users with full-page ProGate
  for (const openUi of [
    "app/dashboard-v2/page.tsx",
    "app/dashboard-v2/tanya-momo/layout.tsx",
    "app/dashboard-v2/catatan/page.tsx",
    "app/dashboard-v2/note/layout.tsx",
    "app/dashboard-v2/jadwal/layout.tsx",
    "app/dashboard-v2/mata-pelajaran/layout.tsx",
    "app/dashboard-v2/misi/layout.tsx",
    "app/dashboard-v2/kursus/layout.tsx",
    "app/chat/layout.tsx",
  ]) {
    const src = fs.readFileSync(openUi, "utf8");
    assert.ok(!src.includes("<ProGate"), `${openUi} must not lock Free users behind <ProGate>`);
    assert.ok(!src.includes("<ProLockedCard"), `${openUi} must not lock Free users behind <ProLockedCard>`);
  }

  // Perpustakaan & Arah Belajar stay Pro-gated
  assert.ok(fs.readFileSync("app/dashboard-v2/perpustakaan/page.tsx", "utf8").includes("<ProGate"));
  assert.ok(fs.readFileSync("app/dashboard-v2/arah-belajar/page.tsx", "utf8").includes("<ProGate"));
});
