"use client";

import { useEffect, useRef, useState } from "react";
import { Download, PenTool, RotateCcw } from "lucide-react";
import {
  BOARD_HEIGHT,
  BOARD_WIDTH,
  type BoardColorToken,
  type DrawCommand,
  type LiveBoardScene,
} from "@/lib/canvas/liveBoardSchema";
import "./ai-live-canvas.css";

interface AiLiveCanvasProps {
  scene: LiveBoardScene | null;
  incremental?: boolean;
  /**
   * Jika diberikan (0..1), gambar disinkronkan langsung ke progres audio/narasi.
   * Jika tidak diberikan, papan otomatis menggambar realtime stroke-by-stroke (cocok untuk Voice Call).
   */
  progress?: number;
  /** Sedang menyiapkan sketsa baru dari AI. */
  loading?: boolean;
  /** Durasi animasi otomatis saat progress tidak diberikan (ms). */
  autoDurationMs?: number;
  /** Mode kompak untuk dialog panggilan suara. */
  compact?: boolean;
  /** Label status khusus saat loading. */
  loadingLabel?: string;
}

interface PaletteColor {
  stroke: string;
  fill: string;
  text: string;
}

function getPalette(dark: boolean): Record<BoardColorToken, PaletteColor> {
  if (dark) {
    return {
      violet: { stroke: "#c4b5fd", fill: "rgba(139, 92, 246, 0.22)", text: "#ede9fe" },
      sky: { stroke: "#7dd3fc", fill: "rgba(56, 189, 248, 0.20)", text: "#e0f2fe" },
      emerald: { stroke: "#6ee7b7", fill: "rgba(16, 185, 129, 0.20)", text: "#d1fae5" },
      amber: { stroke: "#fcd34d", fill: "rgba(245, 158, 11, 0.22)", text: "#fef3c7" },
      rose: { stroke: "#fda4af", fill: "rgba(244, 63, 94, 0.22)", text: "#ffe4e6" },
      ink: { stroke: "#f1f5f9", fill: "rgba(241, 245, 249, 0.12)", text: "#f8fafc" },
      muted: { stroke: "#94a3b8", fill: "rgba(148, 163, 184, 0.12)", text: "#cbd5e1" },
    };
  }
  return {
    violet: { stroke: "#6d28d9", fill: "rgba(139, 92, 246, 0.12)", text: "#3b0764" },
    sky: { stroke: "#0284c7", fill: "rgba(14, 165, 233, 0.12)", text: "#0c4a6e" },
    emerald: { stroke: "#059669", fill: "rgba(16, 185, 129, 0.12)", text: "#064e3b" },
    amber: { stroke: "#d97706", fill: "rgba(245, 158, 11, 0.16)", text: "#78350f" },
    rose: { stroke: "#e11d48", fill: "rgba(244, 63, 94, 0.12)", text: "#881337" },
    ink: { stroke: "#1e293b", fill: "rgba(30, 41, 59, 0.07)", text: "#0f172a" },
    muted: { stroke: "#64748b", fill: "rgba(100, 116, 139, 0.08)", text: "#475569" },
  };
}

function easeOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return 1 - (1 - c) ** 3;
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 3
): string[] {
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = word;
      if (lines.length >= maxLines) break;
    } else {
      line = test;
    }
  }
  if (line && lines.length < maxLines) lines.push(line);
  if (lines.length === maxLines && words.length > lines.join(" ").split(" ").length) {
    const last = lines[maxLines - 1];
    lines[maxLines - 1] = last.length > 3 ? `${last.slice(0, -1)}…` : `${last}…`;
  }
  return lines;
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r = 12
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function quadraticPoint(
  x1: number,
  y1: number,
  cx: number,
  cy: number,
  x2: number,
  y2: number,
  t: number
): [number, number] {
  const u = 1 - t;
  return [
    u * u * x1 + 2 * u * t * cx + t * t * x2,
    u * u * y1 + 2 * u * t * cy + t * t * y2,
  ];
}

function drawCommand(
  ctx: CanvasRenderingContext2D,
  cmd: DrawCommand,
  rawT: number,
  palette: Record<BoardColorToken, PaletteColor>,
  dark: boolean
): [number, number] | null {
  const t = easeOutCubic(rawT);
  if (t <= 0.001) return null;

  const col = palette[cmd.color ?? "violet"];
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  let pen: [number, number] | null = null;

  switch (cmd.kind) {
    case "box": {
      const perimeter = 2 * (cmd.w + cmd.h);
      if (cmd.filled !== false) {
        ctx.save();
        ctx.globalAlpha = Math.min(1, t * 1.4);
        drawRoundedRectPath(ctx, cmd.x, cmd.y, cmd.w, cmd.h, 12);
        ctx.fillStyle = col.fill;
        ctx.fill();
        ctx.restore();
      }
      drawRoundedRectPath(ctx, cmd.x, cmd.y, cmd.w, cmd.h, 12);
      ctx.strokeStyle = col.stroke;
      ctx.lineWidth = 2.4;
      if (t < 0.995) {
        ctx.setLineDash([perimeter * t, perimeter]);
      }
      ctx.stroke();
      ctx.setLineDash([]);

      if (t < 0.98) {
        const dist = perimeter * t;
        if (dist <= cmd.w) pen = [cmd.x + dist, cmd.y];
        else if (dist <= cmd.w + cmd.h) pen = [cmd.x + cmd.w, cmd.y + (dist - cmd.w)];
        else if (dist <= 2 * cmd.w + cmd.h)
          pen = [cmd.x + cmd.w - (dist - cmd.w - cmd.h), cmd.y + cmd.h];
        else pen = [cmd.x, cmd.y + cmd.h - (dist - 2 * cmd.w - cmd.h)];
      }

      if (t > 0.35 && (cmd.label || cmd.sublabel)) {
        ctx.save();
        ctx.globalAlpha = Math.min(1, (t - 0.35) / 0.45);
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        const padX = 12;
        const maxW = Math.max(24, cmd.w - padX * 2);
        const cx = cmd.x + cmd.w / 2;

        ctx.font = "700 14px system-ui, -apple-system, sans-serif";
        const titleLines = cmd.label ? wrapLines(ctx, cmd.label, maxW, 2) : [];
        ctx.font = "500 12px system-ui, -apple-system, sans-serif";
        const subLines = cmd.sublabel ? wrapLines(ctx, cmd.sublabel, maxW, 2) : [];

        const totalH = titleLines.length * 18 + (subLines.length ? subLines.length * 15 + 4 : 0);
        let yCursor = cmd.y + (cmd.h - totalH) / 2 + 9;

        ctx.fillStyle = col.text;
        ctx.font = "700 14px system-ui, -apple-system, sans-serif";
        for (const l of titleLines) {
          ctx.fillText(l, cx, yCursor);
          yCursor += 18;
        }
        if (subLines.length) {
          yCursor += 2;
          ctx.fillStyle = palette.muted.text;
          ctx.font = "500 12px system-ui, -apple-system, sans-serif";
          for (const l of subLines) {
            ctx.fillText(l, cx, yCursor);
            yCursor += 15;
          }
        }
        ctx.restore();
      }
      break;
    }

    case "circle": {
      const startAngle = -Math.PI / 2;
      const endAngle = startAngle + Math.PI * 2 * t;
      if (cmd.filled !== false) {
        ctx.save();
        ctx.globalAlpha = Math.min(1, t * 1.3);
        ctx.beginPath();
        ctx.arc(cmd.cx, cmd.cy, cmd.r, 0, Math.PI * 2);
        ctx.fillStyle = col.fill;
        ctx.fill();
        ctx.restore();
      }
      ctx.beginPath();
      ctx.arc(cmd.cx, cmd.cy, cmd.r, startAngle, endAngle);
      ctx.strokeStyle = col.stroke;
      ctx.lineWidth = 2.5;
      ctx.stroke();

      if (t < 0.98) {
        pen = [
          cmd.cx + Math.cos(endAngle) * cmd.r,
          cmd.cy + Math.sin(endAngle) * cmd.r,
        ];
      }

      if (t > 0.4 && cmd.label) {
        ctx.save();
        ctx.globalAlpha = Math.min(1, (t - 0.4) / 0.4);
        ctx.fillStyle = col.text;
        ctx.font = "700 13px system-ui, -apple-system, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        const lines = wrapLines(ctx, cmd.label, cmd.r * 1.65, 2);
        const startY = cmd.cy - ((lines.length - 1) * 16) / 2;
        lines.forEach((l, idx) => ctx.fillText(l, cmd.cx, startY + idx * 16));
        ctx.restore();
      }
      break;
    }

    case "ellipse": {
      const startAngle = -Math.PI / 2;
      const endAngle = startAngle + Math.PI * 2 * t;
      if (cmd.filled !== false) {
        ctx.save();
        ctx.globalAlpha = Math.min(1, t * 1.3);
        ctx.beginPath();
        ctx.ellipse(cmd.cx, cmd.cy, cmd.rx, cmd.ry, 0, 0, Math.PI * 2);
        ctx.fillStyle = col.fill;
        ctx.fill();
        ctx.restore();
      }
      ctx.beginPath();
      ctx.ellipse(cmd.cx, cmd.cy, cmd.rx, cmd.ry, 0, startAngle, endAngle);
      ctx.strokeStyle = col.stroke;
      ctx.lineWidth = 2.4;
      ctx.stroke();

      if (t < 0.98) {
        pen = [
          cmd.cx + Math.cos(endAngle) * cmd.rx,
          cmd.cy + Math.sin(endAngle) * cmd.ry,
        ];
      }

      if (t > 0.4 && cmd.label) {
        ctx.save();
        ctx.globalAlpha = Math.min(1, (t - 0.4) / 0.4);
        ctx.fillStyle = col.text;
        ctx.font = "700 13px system-ui, -apple-system, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        const lines = wrapLines(ctx, cmd.label, cmd.rx * 1.65, 2);
        const startY = cmd.cy - ((lines.length - 1) * 16) / 2;
        lines.forEach((l, idx) => ctx.fillText(l, cmd.cx, startY + idx * 16));
        ctx.restore();
      }
      break;
    }

    case "arrow": {
      const mx = (cmd.x1 + cmd.x2) / 2;
      const my = (cmd.y1 + cmd.y2) / 2;
      const dx = cmd.x2 - cmd.x1;
      const dy = cmd.y2 - cmd.y1;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      const curve = cmd.curve ?? 0;
      const cx = mx + nx * curve;
      const cy = my + ny * curve;

      const steps = 28;
      const count = Math.max(1, Math.round(steps * t));
      ctx.beginPath();
      ctx.moveTo(cmd.x1, cmd.y1);
      let tipX = cmd.x1;
      let tipY = cmd.y1;
      let prevX = cmd.x1;
      let prevY = cmd.y1;
      for (let i = 1; i <= count; i++) {
        const u = (i / steps) * (t / (count / steps));
        const clampedU = Math.min(t, u);
        prevX = tipX;
        prevY = tipY;
        [tipX, tipY] = quadraticPoint(cmd.x1, cmd.y1, cx, cy, cmd.x2, cmd.y2, clampedU);
        ctx.lineTo(tipX, tipY);
      }
      ctx.strokeStyle = col.stroke;
      ctx.lineWidth = 2.4;
      if (cmd.dashed) ctx.setLineDash([7, 5]);
      ctx.stroke();
      ctx.setLineDash([]);

      if (t < 0.98) pen = [tipX, tipY];

      // Kepala panah muncul mulus di ujung garis
      if (t > 0.65) {
        const angle = Math.atan2(tipY - prevY, tipX - prevX);
        const head = 10 * Math.min(1, (t - 0.65) / 0.35);
        ctx.beginPath();
        ctx.moveTo(tipX, tipY);
        ctx.lineTo(tipX - head * Math.cos(angle - 0.45), tipY - head * Math.sin(angle - 0.45));
        ctx.moveTo(tipX, tipY);
        ctx.lineTo(tipX - head * Math.cos(angle + 0.45), tipY - head * Math.sin(angle + 0.45));
        ctx.strokeStyle = col.stroke;
        ctx.lineWidth = 2.4;
        ctx.stroke();
      }

      if (cmd.label && t > 0.5) {
        const [lx, ly] = quadraticPoint(cmd.x1, cmd.y1, cx, cy, cmd.x2, cmd.y2, 0.5);
        ctx.save();
        ctx.globalAlpha = Math.min(1, (t - 0.5) / 0.4);
        ctx.font = "600 12px system-ui, -apple-system, sans-serif";
        const tw = ctx.measureText(cmd.label).width;
        drawRoundedRectPath(ctx, lx - tw / 2 - 7, ly - 11, tw + 14, 22, 7);
        ctx.fillStyle = dark ? "#1d1d26" : "#ffffff";
        ctx.fill();
        ctx.strokeStyle = dark ? "rgba(255,255,255,0.14)" : "rgba(15,23,42,0.12)";
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = col.text;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(cmd.label, lx, ly);
        ctx.restore();
      }
      break;
    }

    case "line": {
      const ex = cmd.x1 + (cmd.x2 - cmd.x1) * t;
      const ey = cmd.y1 + (cmd.y2 - cmd.y1) * t;
      ctx.beginPath();
      ctx.moveTo(cmd.x1, cmd.y1);
      ctx.lineTo(ex, ey);
      ctx.strokeStyle = col.stroke;
      ctx.lineWidth = cmd.width ?? 2;
      if (cmd.dashed) ctx.setLineDash([6, 5]);
      ctx.stroke();
      ctx.setLineDash([]);
      if (t < 0.98) pen = [ex, ey];
      break;
    }

    case "polyline": {
      const pts = cmd.closed ? [...cmd.points, cmd.points[0]] : cmd.points;
      const segLens: number[] = [];
      let totalLen = 0;
      for (let i = 1; i < pts.length; i++) {
        const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
        segLens.push(d);
        totalLen += d;
      }
      if (totalLen <= 0) break;

      if (cmd.filled && cmd.closed && t > 0.5) {
        ctx.save();
        ctx.globalAlpha = Math.min(1, (t - 0.5) / 0.5);
        ctx.beginPath();
        ctx.moveTo(pts[0][0], pts[0][1]);
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
        ctx.closePath();
        ctx.fillStyle = col.fill;
        ctx.fill();
        ctx.restore();
      }

      let remaining = totalLen * t;
      let tip: [number, number] = pts[0];
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) {
        const seg = segLens[i - 1];
        if (remaining >= seg) {
          ctx.lineTo(pts[i][0], pts[i][1]);
          tip = pts[i];
          remaining -= seg;
        } else if (remaining > 0) {
          const ratio = remaining / seg;
          tip = [
            pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * ratio,
            pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * ratio,
          ];
          ctx.lineTo(tip[0], tip[1]);
          remaining = 0;
          break;
        }
      }
      ctx.strokeStyle = col.stroke;
      ctx.lineWidth = 2.6;
      ctx.stroke();

      if (t < 0.98) pen = tip;

      if (cmd.label && t > 0.65) {
        const last = cmd.points[cmd.points.length - 1];
        ctx.save();
        ctx.globalAlpha = Math.min(1, (t - 0.65) / 0.35);
        ctx.fillStyle = col.text;
        ctx.font = "600 12.5px system-ui, -apple-system, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(cmd.label, last[0], Math.max(76, last[1] - 12));
        ctx.restore();
      }
      break;
    }

    case "text": {
      ctx.save();
      ctx.globalAlpha = t;
      ctx.fillStyle = col.text;
      ctx.font = `${cmd.bold ? "700" : "500"} ${cmd.size ?? 15}px system-ui, -apple-system, sans-serif`;
      ctx.textAlign = cmd.align ?? "left";
      ctx.textBaseline = "middle";
      const chars = Math.max(1, Math.round(cmd.text.length * t));
      const shown = cmd.text.slice(0, chars);
      ctx.fillText(shown, cmd.x, cmd.y);
      if (t < 0.98) {
        const w = ctx.measureText(shown).width;
        const penX =
          cmd.align === "center"
            ? cmd.x + w / 2
            : cmd.align === "right"
              ? cmd.x
              : cmd.x + w;
        pen = [penX, cmd.y];
      }
      ctx.restore();
      break;
    }

    case "formula": {
      ctx.save();
      ctx.globalAlpha = Math.min(1, t * 1.25);
      ctx.font = "700 16px ui-monospace, SFMono-Regular, Menlo, monospace";
      const shown = cmd.text.slice(0, Math.max(1, Math.round(cmd.text.length * t)));
      const fullW = Math.min(BOARD_WIDTH - 64, ctx.measureText(cmd.text).width + 36);
      const bx = Math.max(24, Math.min(BOARD_WIDTH - fullW - 24, cmd.x - fullW / 2));
      const by = cmd.y - 20;
      drawRoundedRectPath(ctx, bx, by, fullW, 40, 10);
      ctx.fillStyle = col.fill;
      ctx.fill();
      ctx.strokeStyle = col.stroke;
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.fillStyle = col.text;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(shown, bx + fullW / 2, cmd.y, fullW - 20);
      if (t < 0.98) {
        const curW = ctx.measureText(shown).width;
        pen = [bx + fullW / 2 + curW / 2, cmd.y];
      }
      ctx.restore();
      break;
    }

    case "step": {
      ctx.save();
      ctx.globalAlpha = Math.min(1, t * 1.3);
      ctx.beginPath();
      ctx.arc(cmd.x, cmd.y, 13, 0, Math.PI * 2 * Math.min(1, t * 1.4));
      ctx.fillStyle = col.stroke;
      ctx.fill();
      ctx.fillStyle = dark ? "#0f172a" : "#ffffff";
      ctx.font = "800 12px system-ui, -apple-system, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(cmd.number), cmd.x, cmd.y + 0.5);

      ctx.fillStyle = palette.ink.text;
      ctx.font = "600 14px system-ui, -apple-system, sans-serif";
      ctx.textAlign = "left";
      const chars = Math.max(1, Math.round(cmd.text.length * t));
      const shown = cmd.text.slice(0, chars);
      ctx.fillText(shown, cmd.x + 22, cmd.y, BOARD_WIDTH - cmd.x - 42);
      if (t < 0.98) {
        pen = [cmd.x + 22 + ctx.measureText(shown).width, cmd.y];
      }
      ctx.restore();
      break;
    }

    case "bar": {
      const curH = cmd.h * t;
      const topY = cmd.y + (cmd.h - curH);
      drawRoundedRectPath(ctx, cmd.x, topY, cmd.w, Math.max(6, curH), 8);
      ctx.fillStyle = col.fill;
      ctx.fill();
      ctx.strokeStyle = col.stroke;
      ctx.lineWidth = 2.2;
      ctx.stroke();

      if (t < 0.98) pen = [cmd.x + cmd.w / 2, topY];

      if (cmd.value && t > 0.5) {
        ctx.save();
        ctx.globalAlpha = Math.min(1, (t - 0.5) / 0.4);
        ctx.fillStyle = col.text;
        ctx.font = "800 13px system-ui, -apple-system, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(cmd.value, cmd.x + cmd.w / 2, Math.max(70, topY - 10));
        ctx.restore();
      }
      if (cmd.label) {
        ctx.save();
        ctx.globalAlpha = Math.min(1, t * 1.4);
        ctx.fillStyle = palette.muted.text;
        ctx.font = "600 12px system-ui, -apple-system, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(cmd.label, cmd.x + cmd.w / 2, cmd.y + cmd.h + 16);
        ctx.restore();
      }
      break;
    }
  }

  ctx.restore();
  return pen;
}

function renderSceneToCanvas(
  canvas: HTMLCanvasElement,
  scene: LiveBoardScene,
  progress: number,
  dark: boolean,
  incremental: boolean
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const targetW = Math.round(BOARD_WIDTH * dpr);
  const targetH = Math.round(BOARD_HEIGHT * dpr);
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  // Latar papan tulis bersih (kertas lembut di light, papan gelap di dark)
  ctx.fillStyle = dark ? "#1d1e25" : "#faf9fd";
  ctx.fillRect(0, 0, BOARD_WIDTH, BOARD_HEIGHT);

  // Dot-grid halus khas papan belajar
  ctx.fillStyle = dark ? "rgba(255,255,255,0.06)" : "rgba(109,40,217,0.08)";
  for (let gx = 24; gx < BOARD_WIDTH; gx += 28) {
    for (let gy = 80; gy < BOARD_HEIGHT; gy += 28) {
      ctx.fillRect(gx, gy, 1.5, 1.5);
    }
  }

  const palette = getPalette(dark);

  // Header judul papan
  ctx.fillStyle = palette.ink.text;
  ctx.font = "700 20px system-ui, -apple-system, sans-serif";
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillText(scene.title, 24, 16, BOARD_WIDTH - 48);

  if (scene.subtitle) {
    ctx.fillStyle = palette.muted.text;
    ctx.font = "500 12.5px system-ui, -apple-system, sans-serif";
    ctx.fillText(scene.subtitle, 24, 39, BOARD_WIDTH - 48);
  }

  // Garis pemisah tipis bawah judul
  ctx.strokeStyle = dark ? "rgba(255,255,255,0.08)" : "rgba(15,23,42,0.08)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(24, 58);
  ctx.lineTo(BOARD_WIDTH - 24, 58);
  ctx.stroke();

  let activePen: [number, number] | null = null;
  const steps = scene.steps;

  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    const nextAt = i < steps.length - 1 ? steps[i + 1].at : 0.98;
    const windowLen = incremental ? .15 : Math.max(0.12, Math.min(0.24, nextAt - step.at));
    if (progress < step.at) continue;

    const stepT = Math.min(1, (progress - step.at) / windowLen);
    const cmds = step.commands;
    for (let c = 0; c < cmds.length; c++) {
      const segStart = c / cmds.length;
      const segEnd = (c + 1) / cmds.length;
      const cmdT = Math.max(0, Math.min(1, (stepT - segStart) / Math.max(0.05, segEnd - segStart)));
      const pen = drawCommand(ctx, cmds[c], cmdT, palette, dark);
      if (pen) activePen = pen;
    }
  }

  // Ujung pena aktif menyala saat menggambar realtime
  if (activePen && progress < (incremental ? steps.length * .15 - .001 : .995)) {
    const [px, py] = activePen;
    ctx.save();
    ctx.beginPath();
    ctx.arc(px, py, 9, 0, Math.PI * 2);
    ctx.fillStyle = dark ? "rgba(196, 181, 253, 0.28)" : "rgba(109, 40, 217, 0.20)";
    ctx.fill();
    ctx.beginPath();
    ctx.arc(px, py, 4, 0, Math.PI * 2);
    ctx.fillStyle = dark ? "#c4b5fd" : "#6d28d9";
    ctx.fill();
    ctx.restore();
  }
}

export default function AiLiveCanvas({
  scene,
  incremental = false,
  progress,
  loading = false,
  autoDurationMs = 5600,
  compact = false,
  loadingLabel = "AI sedang menggambar penjelasan di papan…",
}: AiLiveCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [dark, setDark] = useState(false);
  const [autoProgress, setAutoProgress] = useState(0);
  const [replayNonce, setReplayNonce] = useState(0);
  const [showAll, setShowAll] = useState(false);

  const isSynced = typeof progress === "number";
  const [liveProgress, setLiveProgress] = useState(0);
  const livePosition = useRef(0);
  const liveTarget = incremental ? (scene?.steps.length ?? 0) * .15 : 0;

  useEffect(() => {
    if (!incremental) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      livePosition.current = liveTarget;
      setLiveProgress(liveTarget);
      return;
    }
    let frame = 0;
    const start = performance.now();
    const from = livePosition.current;
    const tick = (now: number) => {
      const fraction = Math.min(1, (now - start) / 650);
      const next = from + (liveTarget - from) * fraction;
      livePosition.current = next;
      setLiveProgress(next);
      if (fraction < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [incremental, liveTarget]);

  useEffect(() => {
    const updateTheme = () =>
      setDark(document.documentElement.classList.contains("dark"));
    updateTheme();
    const obs = new MutationObserver(updateTheme);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => obs.disconnect();
  }, []);

  // Reset mode "lihat semua" tiap sketsa berganti
  useEffect(() => {
    setShowAll(false);
  }, [scene]);

  // Mode animasi otomatis (untuk Voice Call / replay manual)
  useEffect(() => {
    if (!scene || ((isSynced || incremental) && replayNonce === 0)) return;
    if (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setAutoProgress(1);
      return;
    }

    let raf = 0;
    const startedAt = performance.now();
    setAutoProgress(0.01);

    const tick = (now: number) => {
      const next = Math.min(1, (now - startedAt) / autoDurationMs);
      setAutoProgress(next);
      if (next < 1) {
        raf = requestAnimationFrame(tick);
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [scene, isSynced, incremental, autoDurationMs, replayNonce]);

  const effectiveProgress = showAll
    ? 1
    : incremental && replayNonce === 0
      ? liveProgress
    : isSynced && replayNonce === 0
      ? Math.max(0.02, Math.min(1, progress))
      : autoProgress;

  // Render ke canvas setiap kali scene, progress, atau tema berubah
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !scene) return;
    renderSceneToCanvas(canvas, scene, effectiveProgress, dark, incremental);
  }, [scene, effectiveProgress, dark, incremental]);

  const activeStep = scene ? scene.steps.filter(step => effectiveProgress >= step.at).length - 1 : -1;
  const activeCaption = scene?.steps[activeStep]?.caption || scene?.subtitle;
  const isPlaying = Boolean(scene && !showAll && effectiveProgress < (incremental && replayNonce === 0 ? liveTarget : 1));

  const downloadPng = () => {
    const canvas = canvasRef.current;
    if (!canvas || !scene) return;
    // Pastikan hasil unduhan adalah gambar utuh 100%
    renderSceneToCanvas(canvas, scene, 1, dark, incremental);
    const link = document.createElement("a");
    link.href = canvas.toDataURL("image/png");
    link.download = `${scene.title.replace(/[<>:"/\\|?*]+/g, "").slice(0, 60) || "papan-ai"}.png`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    // Kembalikan tampilan sesuai progres aktif
    renderSceneToCanvas(canvas, scene, effectiveProgress, dark, incremental);
  };

  if (!scene && !loading) return null;

  return (
    <div className={`alc-wrap${compact ? " is-compact" : ""}`} data-loading={!scene && loading} aria-label="Papan gambar AI realtime">
      <div className="alc-bar">
        <span className="alc-badge" role={!scene && loading ? "status" : undefined}>
          <PenTool size={13} aria-hidden="true" />
          {scene ? "Papan gambar" : loadingLabel}
        </span>
        {scene && (
          <div className="alc-actions">
            <button
              type="button"
              className="alc-btn alc-view"
              disabled={!isSynced && !isPlaying}
              onClick={() => {
                setReplayNonce(0);
                setShowAll(isSynced ? !showAll : true);
              }}
            >
              {isSynced && showAll ? "Ikuti audio" : "Lihat utuh"}
            </button>
            <button
              type="button"
              className="alc-btn"
              title="Putar ulang animasi gambar"
              aria-label="Putar ulang animasi gambar"
              onClick={() => {
                setShowAll(false);
                setReplayNonce((n) => n + 1);
              }}
            >
              <RotateCcw size={13} />
            </button>
            <button
              type="button"
              className="alc-btn"
              title="Simpan gambar papan (PNG)"
              aria-label="Simpan gambar papan"
              onClick={downloadPng}
            >
              <Download size={13} />
            </button>
          </div>
        )}
      </div>

      <div className="alc-stage">
        {scene ? (
          <canvas
            ref={canvasRef}
            width={BOARD_WIDTH}
            height={BOARD_HEIGHT}
            className="alc-canvas"
            role="img"
            aria-label={scene.title}
          />
        ) : null}
      </div>
      {scene && <div className="alc-footer">
        <div className="alc-steps" aria-hidden="true">
          {scene.steps.map((_, index) => (
            <span key={index} data-active={index <= activeStep} />
          ))}
        </div>
        <p className="alc-caption">
          <span className="alc-step-count">Tahap {Math.max(1, activeStep + 1)}/{scene.steps.length}</span>
          {activeCaption && <span>{activeCaption}</span>}
        </p>
      </div>}
    </div>
  );
}
