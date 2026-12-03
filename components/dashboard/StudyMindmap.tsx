"use client";

import { usePinchZoom } from "@/lib/usePinchZoom";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowUpRight, ChevronDown, Download, Maximize2, Minus, Plus, Search } from "lucide-react";
import type { StudyMapNode } from "@/lib/study-mindmap";
import { layoutStudyMap, MAP_NODE_HEIGHT, MAP_NODE_WIDTH } from "@/lib/study-map-layout";
import "./study-map.css";

const EXPORT_BRANCH_STYLES: { fill: string; stroke: string; text: string }[] = [
  { fill: "#fef9c3", stroke: "#ca8a04", text: "#713f12" }, // amber/yellow
  { fill: "#dcfce7", stroke: "#16a34a", text: "#14532d" }, // emerald/green
  { fill: "#e0f2fe", stroke: "#0284c7", text: "#0c4a6e" }, // sky/blue
  { fill: "#fce7f3", stroke: "#db2777", text: "#831843" }, // rose/pink
  { fill: "#ede9fe", stroke: "#7c3aed", text: "#4c1d95" }, // violet
];

function wrapCanvasText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number): string[] {
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = w;
      if (lines.length >= maxLines) break;
    } else {
      line = test;
    }
  }
  if (line && lines.length < maxLines) lines.push(line);
  return lines;
}

export default function StudyMindmap({ nodes, busy = false, disabled = false, onExplore }: {
  nodes: StudyMapNode[]; busy?: boolean; disabled?: boolean; onExplore: (prompt: string) => void;
}) {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [brokenImages, setBrokenImages] = useState<Set<string>>(new Set());
  const [zoom, setZoom] = useState(1);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  usePinchZoom(viewport, zoom, setZoom, true, expanded);
  const touched = useRef(false);
  const drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  const layout = useMemo(() => layoutStudyMap(nodes, collapsed, zoom), [nodes, collapsed, zoom]);
  const root = nodes.find(node => node.parentId === null);
  const active = nodes.find(node => node.id === selected);
  const matches = query.trim() ? nodes.filter(node => `${node.label} ${node.detail}`.toLocaleLowerCase("id").includes(query.trim().toLocaleLowerCase("id"))) : [];

  useEffect(() => {
    const element = dialog.current;
    if (expanded && element && !element.open) element.showModal();
    if (!expanded && element?.open) element.close();
  }, [expanded]);

  useEffect(() => {
    const element = viewport.current;
    if (element && !touched.current) element.scrollLeft = Math.max(0, (layout.width - element.clientWidth) / 2);
  }, [layout.width, expanded]);

  function focusNode(node: StudyMapNode) {
    const next = new Set(collapsed);
    let parent = node.parentId;
    while (parent) { next.delete(parent); parent = nodes.find(item => item.id === parent)?.parentId ?? null; }
    setCollapsed(next); setSelected(node.id); touched.current = true;
    const position = layoutStudyMap(nodes, next, zoom).positions.find(item => item.node.id === node.id);
    requestAnimationFrame(() => {
      if (position && viewport.current) viewport.current.scrollTo({ left: Math.max(0, position.x + MAP_NODE_WIDTH / 2 - viewport.current.clientWidth / 2), top: Math.max(0, position.y - 40), behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
    });
  }

  function fit() {
    const element = viewport.current;
    if (!element) return;
    touched.current = false;
    const full = layoutStudyMap(nodes, collapsed, 1);
    const next = full.width <= element.clientWidth ? 1 : Math.max(0.5, Number((element.clientWidth / full.width).toFixed(2)));
    setZoom(next);
    element.scrollTo({ left: Math.max(0, (layoutStudyMap(nodes, collapsed, next).width - element.clientWidth) / 2), top: 0 });
  }

  async function exportPng() {
    if (!root) return;
    const full = layoutStudyMap(nodes, collapsed, 1);
    const dpr = 2;
    const pad = 24;
    const w = full.width + pad * 2;
    const h = full.height + pad * 2;
    const canvas = document.createElement("canvas");
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    // Best-effort preload node images for circular avatar drawing
    const loadedImgs = new Map<string, HTMLImageElement>();
    await Promise.all(
      full.positions.map(async ({ node }) => {
        if (!node.image || brokenImages.has(node.image)) return;
        try {
          const img = await new Promise<HTMLImageElement>((resolve, reject) => {
            const el = new Image();
            el.crossOrigin = "anonymous";
            el.referrerPolicy = "no-referrer";
            el.onload = () => resolve(el);
            el.onerror = reject;
            el.src = node.image!;
          });
          loadedImgs.set(node.id, img);
        } catch {
          // Lewati bila CORS tidak mengizinkan — kotak tetap rapi
        }
      })
    );

    ctx.scale(dpr, dpr);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);
    ctx.translate(pad, pad);

    // Draw orthogonal tree edges
    ctx.strokeStyle = "#94a3b8";
    ctx.lineWidth = 1.8;
    ctx.lineJoin = "round";
    for (const edge of full.edges) {
      const p = new Path2D(edge.path);
      ctx.stroke(p);
    }

    // Draw boxes
    for (const item of full.positions) {
      const isRoot = item.depth === 0;
      const style = isRoot
        ? { fill: "#f3e8ff", stroke: "#7c3aed", text: "#3b0764" }
        : EXPORT_BRANCH_STYLES[Math.max(0, item.branch) % EXPORT_BRANCH_STYLES.length];
      ctx.fillStyle = style.fill;
      ctx.strokeStyle = style.stroke;
      ctx.lineWidth = isRoot ? 2.2 : 1.6;

      const r = 12;
      const { x, y } = item;
      ctx.beginPath();
      ctx.roundRect(x, y, MAP_NODE_WIDTH, MAP_NODE_HEIGHT, r);
      ctx.fill();
      ctx.stroke();

      const avatar = loadedImgs.get(item.node.id);
      if (avatar) {
        const avSize = 46;
        const avX = x + 11;
        const avY = y + (MAP_NODE_HEIGHT - avSize) / 2;
        ctx.save();
        ctx.beginPath();
        ctx.arc(avX + avSize / 2, avY + avSize / 2, avSize / 2, 0, Math.PI * 2);
        ctx.fillStyle = "#ffffff";
        ctx.fill();
        ctx.clip();
        const scale = Math.max(avSize / avatar.naturalWidth, avSize / avatar.naturalHeight);
        const dw = avatar.naturalWidth * scale;
        const dh = avatar.naturalHeight * scale;
        ctx.drawImage(avatar, avX + (avSize - dw) / 2, avY + (avSize - dh) / 2, dw, dh);
        ctx.restore();
        ctx.beginPath();
        ctx.arc(avX + avSize / 2, avY + avSize / 2, avSize / 2, 0, Math.PI * 2);
        ctx.strokeStyle = style.stroke;
        ctx.lineWidth = 1.5;
        ctx.stroke();

        ctx.fillStyle = style.text;
        ctx.font = `${isRoot ? "800" : "700"} 12px system-ui, -apple-system, sans-serif`;
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        const textX = avX + avSize + 10;
        const maxW = MAP_NODE_WIDTH - avSize - 28;
        const lines = wrapCanvasText(ctx, item.node.label, maxW, 3);
        const lineH = 15;
        const startY = y + MAP_NODE_HEIGHT / 2 - ((lines.length - 1) * lineH) / 2;
        lines.forEach((line, idx) => ctx.fillText(line, textX, startY + idx * lineH));
      } else {
        ctx.fillStyle = style.text;
        ctx.font = `${isRoot ? "800" : "700"} 12.5px system-ui, -apple-system, sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        const lines = wrapCanvasText(ctx, item.node.label, MAP_NODE_WIDTH - 20, 3);
        const lineH = 16;
        const startY = y + MAP_NODE_HEIGHT / 2 - ((lines.length - 1) * lineH) / 2;
        lines.forEach((line, idx) => ctx.fillText(line, x + MAP_NODE_WIDTH / 2, startY + idx * lineH));
      }
    }

    const link = document.createElement("a");
    link.href = canvas.toDataURL("image/png");
    link.download = `${root.label.replace(/[<>:"/\\|?*]+/g, "").slice(0, 60) || "peta-konsep"}.png`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  const map = <section className="study-map" data-streaming={busy} aria-label="Bagan hierarki dan peta konsep interaktif" aria-busy={busy}>
    <header>
      <div className="study-map-title">
        <strong>{root ? root.label : "Bagan Hierarki & Peta Konsep"}</strong>
        <span role="status">{busy ? `Menyusun cabang · ${nodes.length} simpul` : `${nodes.length} cabang`}</span>
      </div>
      <div className="study-map-head-actions">
        {root && !busy && (
          <button type="button" className="study-map-expand" onClick={() => void exportPng()} title="Unduh bagan sebagai PNG">
            <Download size={15} aria-hidden="true" />Unduh PNG
          </button>
        )}
        <button type="button" className="study-map-expand" onClick={() => { touched.current = false; setExpanded(value => !value); }}>
          <Maximize2 size={15} aria-hidden="true" />{expanded ? "Tutup layar penuh" : "Layar penuh"}
        </button>
      </div>
    </header>
    <label className="study-map-search"><Search size={15} aria-hidden="true" /><input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Cari cabang atau konsep…" aria-label="Cari konsep pada bagan" /></label>
    {!!query.trim() && <div className="study-map-matches">{matches.length ? matches.map(node => <button type="button" key={node.id} onClick={() => focusNode(node)}>{node.label}</button>) : <span>Tidak ada cabang yang cocok.</span>}</div>}
    <div onTouchStart={() => { touched.current = true; }} ref={viewport} className="study-map-viewport" tabIndex={0} aria-label="Kanvas bagan hierarki. Geser untuk melihat cabang lainnya." onPointerDown={event => {
      touched.current = true;
      if (event.pointerType !== "mouse" || event.button !== 0 || (event.target as HTMLElement).closest("button")) return;
      drag.current = { x: event.clientX, y: event.clientY, left: event.currentTarget.scrollLeft, top: event.currentTarget.scrollTop };
      event.currentTarget.setPointerCapture(event.pointerId);
    }} onPointerMove={event => {
      if (!drag.current) return;
      event.currentTarget.scrollLeft = drag.current.left - (event.clientX - drag.current.x);
      event.currentTarget.scrollTop = drag.current.top - (event.clientY - drag.current.y);
    }} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }} onLostPointerCapture={() => { drag.current = null; }} onWheel={() => { touched.current = true; }}>
      {root ? <div className="study-map-size" style={{ width: layout.width, height: layout.height }}><div className="study-map-canvas">
        <svg width={layout.width} height={layout.height} aria-hidden="true">
          {layout.edges.map(edge => <path key={edge.id} d={edge.path} data-branch={edge.branch} />)}
        </svg>
        {layout.positions.map(({ node, x, y, depth, branch }) => {
          const hasChildren = nodes.some(child => child.parentId === node.id);
          const hasImg = Boolean(node.image && !brokenImages.has(node.image));
          return <div
            key={node.id}
            className={`study-map-node${hasImg ? " has-image" : ""}`}
            data-root={depth === 0}
            data-depth={depth}
            data-branch={branch}
            data-selected={selected === node.id}
            data-match={matches.some(match => match.id === node.id)}
            style={{ transform: `translate(${x}px, ${y}px)` }}
          >
            <button type="button" onClick={() => setSelected(node.id)} aria-pressed={selected === node.id}>
              {hasImg && (
                <span className="study-map-avatar" aria-hidden="true">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={node.image}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    onError={() =>
                      setBrokenImages((prev) => {
                        const next = new Set(prev);
                        next.add(node.image!);
                        return next;
                      })
                    }
                  />
                </span>
              )}
              <span className="study-map-node-copy">
                <strong>{node.label}</strong>
                {node.detail && <small>{node.detail}</small>}
              </span>
            </button>
            {hasChildren && <button type="button" className="study-map-toggle" aria-label={`${collapsed.has(node.id) ? "Buka" : "Tutup"} cabang ${node.label}`} aria-expanded={!collapsed.has(node.id)} onClick={() => setCollapsed(previous => { const next = new Set(previous); if (next.has(node.id)) next.delete(node.id); else next.add(node.id); return next; })}><ChevronDown size={14} /></button>}
          </div>;
        })}
      </div></div> : <p role="status">Menyusun hierarki & cabang utama…</p>}
    </div>
    <div className="study-map-toolbar"><span>Geser kanvas · klik kotak untuk melihat penjelasan cabang</span><div>
      <button type="button" aria-label="Rapatkan cabang" disabled={zoom <= .5} onClick={() => setZoom(value => Math.max(.5, value - .15))}><Minus size={17} /></button>
      <output aria-label="Perbesaran peta">{Math.round(zoom * 100)}%</output>
      <button type="button" aria-label="Renggangkan cabang" disabled={zoom >= 2.5} onClick={() => setZoom(value => Math.min(2.5, value + .15))}><Plus size={17} /></button>
      <button type="button" aria-label="Pusatkan peta" onClick={fit}><Maximize2 size={16} /></button>
    </div></div>
    {active && <div className="study-map-detail">
      <div className="study-map-detail-head">
        {active.image && !brokenImages.has(active.image) && (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img
            src={active.image}
            alt={active.label}
            className="study-map-detail-thumb"
            referrerPolicy="no-referrer"
            onError={() =>
              setBrokenImages((prev) => {
                const next = new Set(prev);
                next.add(active.image!);
                return next;
              })
            }
          />
        )}
        <div>
          <strong>{active.label}</strong>
          <p>{active.detail}</p>
        </div>
      </div>
      <button type="button" disabled={disabled || busy} onClick={() => { setExpanded(false); onExplore(`Jelaskan konsep “${active.label}” dalam bagan “${root?.label}” dengan contoh konkret, lalu bantu aku menguji pemahamanku.`); }}>Bahas cabang ini<ArrowUpRight size={16} /></button>
    </div>}
  </section>;

  return <>
    {!expanded && map}
    <dialog ref={dialog} className="study-map-fullscreen" aria-label="Bagan hierarki layar penuh" onClose={() => { touched.current = false; setExpanded(false); }}>
      {expanded && map}
    </dialog>
  </>;
}
