/**
 * Skema papan gambar vektor realtime (HTML5 Canvas) — tanpa generate foto raster.
 * Koordinat virtual baku: 800 × 460 px (diskalakan responsif + DPR di browser).
 */

export const BOARD_WIDTH = 800;
export const BOARD_HEIGHT = 460;

export type BoardColorToken =
  | "violet"
  | "sky"
  | "emerald"
  | "amber"
  | "rose"
  | "ink"
  | "muted";

export type DrawCommand =
  | {
      kind: "box";
      x: number;
      y: number;
      w: number;
      h: number;
      label?: string;
      sublabel?: string;
      color?: BoardColorToken;
      filled?: boolean;
    }
  | {
      kind: "circle";
      cx: number;
      cy: number;
      r: number;
      label?: string;
      color?: BoardColorToken;
      filled?: boolean;
    }
  | {
      kind: "ellipse";
      cx: number;
      cy: number;
      rx: number;
      ry: number;
      label?: string;
      color?: BoardColorToken;
      filled?: boolean;
    }
  | {
      kind: "arrow";
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      curve?: number;
      label?: string;
      color?: BoardColorToken;
      dashed?: boolean;
    }
  | {
      kind: "line";
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      color?: BoardColorToken;
      dashed?: boolean;
      width?: number;
    }
  | {
      kind: "polyline";
      points: [number, number][];
      closed?: boolean;
      filled?: boolean;
      smooth?: boolean;
      label?: string;
      color?: BoardColorToken;
    }
  | {
      kind: "text";
      x: number;
      y: number;
      text: string;
      size?: number;
      align?: "left" | "center" | "right";
      bold?: boolean;
      color?: BoardColorToken;
    }
  | {
      kind: "formula";
      x: number;
      y: number;
      text: string;
      color?: BoardColorToken;
    }
  | {
      kind: "step";
      x: number;
      y: number;
      number: number;
      text: string;
      color?: BoardColorToken;
    }
  | {
      kind: "bar";
      x: number;
      y: number;
      w: number;
      h: number;
      label?: string;
      value?: string;
      color?: BoardColorToken;
    };

export interface LiveBoardStep {
  /** Titik kemunculan 0..0.95 dalam alur penjelasan/audio. */
  at: number;
  caption?: string;
  commands: DrawCommand[];
}

export interface LiveBoardScene {
  title: string;
  subtitle?: string;
  steps: LiveBoardStep[];
}

const VALID_COLORS = new Set<BoardColorToken>([
  "violet",
  "sky",
  "emerald",
  "amber",
  "rose",
  "ink",
  "muted",
]);

function clamp(n: unknown, min: number, max: number, fallback: number): number {
  const num = Number(n);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

function cleanColor(value: unknown, fallback: BoardColorToken = "violet"): BoardColorToken {
  if (typeof value === "string") {
    const k = value.trim().toLowerCase();
    if (VALID_COLORS.has(k as BoardColorToken)) return k as BoardColorToken;
    if (k === "purple" || k === "indigo") return "violet";
    if (k === "blue" || k === "cyan") return "sky";
    if (k === "green" || k === "teal") return "emerald";
    if (k === "yellow" || k === "orange" || k === "gold") return "amber";
    if (k === "red" || k === "pink") return "rose";
    if (k === "gray" || k === "grey") return "muted";
    if (k === "black" || k === "white") return "ink";
  }
  return fallback;
}

function cleanStr(value: unknown, maxLen: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const s = value.replace(/\s+/g, " ").trim().slice(0, maxLen);
  return s || undefined;
}

function sanitizeCommand(raw: unknown): DrawCommand | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const kind = typeof obj.kind === "string" ? obj.kind.trim().toLowerCase() : "";

  switch (kind) {
    case "box": {
      const x = clamp(obj.x, 16, BOARD_WIDTH - 60, 60);
      const y = clamp(obj.y, 58, BOARD_HEIGHT - 44, 100);
      const w = clamp(obj.w, 48, BOARD_WIDTH - x - 16, 150);
      const h = clamp(obj.h, 36, BOARD_HEIGHT - y - 16, 68);
      return {
        kind: "box",
        x,
        y,
        w,
        h,
        label: cleanStr(obj.label, 80),
        sublabel: cleanStr(obj.sublabel, 80),
        color: cleanColor(obj.color, "violet"),
        filled: obj.filled !== false,
      };
    }
    case "circle": {
      const r = clamp(obj.r, 14, 130, 38);
      const cx = clamp(obj.cx, r + 16, BOARD_WIDTH - r - 16, 200);
      const cy = clamp(obj.cy, r + 58, BOARD_HEIGHT - r - 16, 220);
      return {
        kind: "circle",
        cx,
        cy,
        r,
        label: cleanStr(obj.label, 60),
        color: cleanColor(obj.color, "sky"),
        filled: obj.filled !== false,
      };
    }
    case "ellipse": {
      const rx = clamp(obj.rx, 18, 220, 64);
      const ry = clamp(obj.ry, 14, 140, 38);
      const cx = clamp(obj.cx, rx + 16, BOARD_WIDTH - rx - 16, 400);
      const cy = clamp(obj.cy, ry + 58, BOARD_HEIGHT - ry - 16, 230);
      return {
        kind: "ellipse",
        cx,
        cy,
        rx,
        ry,
        label: cleanStr(obj.label, 60),
        color: cleanColor(obj.color, "emerald"),
        filled: obj.filled !== false,
      };
    }
    case "arrow": {
      const x1 = clamp(obj.x1, 16, BOARD_WIDTH - 16, 120);
      const y1 = clamp(obj.y1, 56, BOARD_HEIGHT - 16, 200);
      const x2 = clamp(obj.x2, 16, BOARD_WIDTH - 16, 320);
      const y2 = clamp(obj.y2, 56, BOARD_HEIGHT - 16, 200);
      if (Math.hypot(x2 - x1, y2 - y1) < 12) return null;
      return {
        kind: "arrow",
        x1,
        y1,
        x2,
        y2,
        curve: clamp(obj.curve, -120, 120, 0),
        label: cleanStr(obj.label, 48),
        color: cleanColor(obj.color, "ink"),
        dashed: obj.dashed === true,
      };
    }
    case "line": {
      const x1 = clamp(obj.x1, 16, BOARD_WIDTH - 16, 80);
      const y1 = clamp(obj.y1, 56, BOARD_HEIGHT - 16, 380);
      const x2 = clamp(obj.x2, 16, BOARD_WIDTH - 16, 720);
      const y2 = clamp(obj.y2, 56, BOARD_HEIGHT - 16, 380);
      if (Math.hypot(x2 - x1, y2 - y1) < 6) return null;
      return {
        kind: "line",
        x1,
        y1,
        x2,
        y2,
        color: cleanColor(obj.color, "muted"),
        dashed: obj.dashed === true,
        width: clamp(obj.width, 1, 6, 2),
      };
    }
    case "polyline": {
      if (!Array.isArray(obj.points) || obj.points.length < 2) return null;
      const points: [number, number][] = [];
      for (const pt of obj.points.slice(0, 32)) {
        if (!Array.isArray(pt) || pt.length < 2) continue;
        points.push([
          clamp(pt[0], 16, BOARD_WIDTH - 16, 100),
          clamp(pt[1], 56, BOARD_HEIGHT - 16, 200),
        ]);
      }
      if (points.length < 2) return null;
      return {
        kind: "polyline",
        points,
        closed: obj.closed === true,
        filled: obj.filled === true,
        smooth: obj.smooth !== false,
        label: cleanStr(obj.label, 60),
        color: cleanColor(obj.color, "emerald"),
      };
    }
    case "text": {
      const text = cleanStr(obj.text, 120);
      if (!text) return null;
      const align =
        obj.align === "center" || obj.align === "right" ? obj.align : "left";
      return {
        kind: "text",
        x: clamp(obj.x, 20, BOARD_WIDTH - 20, 40),
        y: clamp(obj.y, 64, BOARD_HEIGHT - 16, 120),
        text,
        size: clamp(obj.size, 12, 26, 15),
        align,
        bold: obj.bold === true,
        color: cleanColor(obj.color, "ink"),
      };
    }
    case "formula": {
      const text = cleanStr(obj.text, 100);
      if (!text) return null;
      return {
        kind: "formula",
        x: clamp(obj.x, 80, BOARD_WIDTH - 80, 400),
        y: clamp(obj.y, 72, BOARD_HEIGHT - 24, 390),
        text,
        color: cleanColor(obj.color, "violet"),
      };
    }
    case "step": {
      const text = cleanStr(obj.text, 100);
      if (!text) return null;
      return {
        kind: "step",
        x: clamp(obj.x, 30, BOARD_WIDTH - 140, 56),
        y: clamp(obj.y, 66, BOARD_HEIGHT - 24, 120),
        number: Math.round(clamp(obj.number, 1, 9, 1)),
        text,
        color: cleanColor(obj.color, "violet"),
      };
    }
    case "bar": {
      const x = clamp(obj.x, 24, BOARD_WIDTH - 48, 80);
      const y = clamp(obj.y, 66, BOARD_HEIGHT - 36, 200);
      const w = clamp(obj.w, 24, BOARD_WIDTH - x - 20, 70);
      const h = clamp(obj.h, 20, BOARD_HEIGHT - y - 24, 140);
      return {
        kind: "bar",
        x,
        y,
        w,
        h,
        label: cleanStr(obj.label, 40),
        value: cleanStr(obj.value, 24),
        color: cleanColor(obj.color, "sky"),
      };
    }
    default:
      return null;
  }
}

export function sanitizeLiveBoardScene(
  raw: unknown,
  fallbackTitle = "Visualisasi Konsep"
): LiveBoardScene | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const rawSteps = Array.isArray(obj.steps) ? obj.steps : [];
  const steps: LiveBoardStep[] = [];

  for (let i = 0; i < rawSteps.length && steps.length < 10; i++) {
    const item = rawSteps[i] as Record<string, unknown> | null;
    if (!item || typeof item !== "object") continue;
    const rawCmds = Array.isArray(item.commands) ? item.commands : [];
    const commands = rawCmds
      .slice(0, 10)
      .map(sanitizeCommand)
      .filter((c): c is DrawCommand => c !== null);
    if (!commands.length) continue;
    const defaultAt = rawSteps.length > 1 ? (i / rawSteps.length) * 0.86 : 0;
    steps.push({
      at: Number(clamp(item.at, 0, 0.94, defaultAt).toFixed(3)),
      caption: cleanStr(item.caption, 110),
      commands,
    });
  }

  if (!steps.length) return null;
  steps.sort((a, b) => a.at - b.at);
  // Pastikan langkah pertama langsung mulai menggambar di awal penjelasan
  if (steps[0].at > 0.08) steps[0].at = 0;

  return {
    title: cleanStr(obj.title, 72) ?? fallbackTitle.slice(0, 72),
    subtitle: cleanStr(obj.subtitle, 96),
    steps,
  };
}
