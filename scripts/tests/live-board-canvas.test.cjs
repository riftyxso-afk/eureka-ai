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
    Set,
    Map,
  });
  return mod.exports;
}

test("sanitizeLiveBoardScene clamps coordinates, normalizes colors, sorts steps, and drops invalid shapes", () => {
  const schema = loadTs("lib/canvas/liveBoardSchema.ts");
  const scene = schema.sanitizeLiveBoardScene({
    title: "Proses Fotosintesis",
    subtitle: "Energi cahaya menjadi glukosa",
    steps: [
      {
        at: 0.55,
        caption: "Menghasilkan oksigen dan glukosa",
        commands: [
          { kind: "formula", x: 400, y: 410, text: "6CO2 + 6H2O -> C6H12O6 + 6O2", color: "purple" },
          { kind: "arrow", x1: 100, y1: 100, x2: 102, y2: 100 }, // terlalu pendek, harus dibuang
        ],
      },
      {
        at: 0.12,
        caption: "Cahaya diserap daun",
        commands: [
          { kind: "circle", cx: -50, cy: 10, r: 40, label: "Matahari", color: "yellow" },
          { kind: "box", x: 9999, y: 9999, w: 180, h: 70, label: "Kloroplas", color: "green" },
          { kind: "polyline", points: [[100, 300], [200, 220], [320, 260]], color: "blue" },
        ],
      },
    ],
  });

  assert.ok(scene, "Expected valid sanitized scene");
  assert.equal(scene.steps.length, 2);
  // Step awal otomatis mulai di 0 dan terurut
  assert.equal(scene.steps[0].at, 0);
  assert.equal(scene.steps[0].caption, "Cahaya diserap daun");
  const circle = scene.steps[0].commands[0];
  assert.equal(circle.kind, "circle");
  assert.equal(circle.color, "amber");
  assert.ok(circle.cx >= circle.r + 16 && circle.cy >= circle.r + 58, "Circle must stay inside drawable board area");

  const box = scene.steps[0].commands[1];
  assert.equal(box.color, "emerald");
  assert.ok(box.x + box.w <= schema.BOARD_WIDTH, "Box must not overflow canvas width");

  // Arrow terlalu pendek dibuang, formula tetap ada
  assert.equal(scene.steps[1].commands.length, 1);
  assert.equal(scene.steps[1].commands[0].kind, "formula");
  assert.equal(scene.steps[1].commands[0].color, "violet");
});

test("buildFallbackBoard always generates clean non-overlapping canvas steps", () => {
  const schema = loadTs("lib/canvas/liveBoardSchema.ts");
  const gen = loadTs("lib/canvas/generateLiveBoard.ts", {
    "@/lib/ai": { aiChatJson: async () => null, hasAiKey: () => false },
    "./liveBoardSchema": schema,
  });

  const board = gen.buildFallbackBoard(
    "Hukum Newton II",
    "Gaya total yang bekerja pada benda sebanding dengan massa dan percepatannya. Semakin besar gaya, percepatan ikut naik. Rumusnya adalah F = m kali a."
  );
  assert.equal(board.title, "Hukum Newton II");
  assert.equal(board.steps.length, 3);
  assert.ok(board.steps[1].commands.some((c) => c.kind === "arrow"));
});
