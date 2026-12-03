"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  ChevronsUpDown,
  Download,
  Maximize2,
  Minimize2,
  Minus,
  Plus,
  Search,
  X,
} from "lucide-react";
import { usePinchZoom } from "@/lib/usePinchZoom";
import type { StudyMapNode } from "@/lib/study-mindmap";
import { layoutStudyMap, MAP_TOGGLE_GAP } from "@/lib/study-map-layout";
import "./study-map.css";

function defaultCollapsedIds(nodes: StudyMapNode[]): Set<string> {
  const root = nodes.find((n) => n.parentId === null);
  if (!root) return new Set();
  const hasChildren = new Set<string>();
  for (const n of nodes) {
    if (n.parentId) hasChildren.add(n.parentId);
  }
  // Tampilkan Root + cabang tingkat 1 terlebih dulu (seperti NotebookLM),
  // cabang yang lebih dalam dimulai terlipat dengan tombol ">".
  const folded = new Set<string>();
  for (const n of nodes) {
    if (n.id !== root.id && hasChildren.has(n.id)) {
      folded.add(n.id);
    }
  }
  return folded;
}

const PNG_DEPTH_PALETTE = [
  { bg: "#444666", border: "#5d6087", text: "#eef0ff", edge: "#9b9af2" },
  { bg: "#39414e", border: "#4d5768", text: "#eef2f7", edge: "#8ba3be" },
  { bg: "#2c3e3b", border: "#3d5652", text: "#e7f4ef", edge: "#7eb89f" },
  { bg: "#2f5039", border: "#416c4e", text: "#eaf7ee", edge: "#78ba8d" },
];

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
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

export default function StudyMindmap({
  nodes,
  busy = false,
  disabled = false,
  onExplore,
}: {
  nodes: StudyMapNode[];
  busy?: boolean;
  disabled?: boolean;
  onExplore: (prompt: string) => void;
}) {
  const root = useMemo(() => nodes.find((node) => node.parentId === null) ?? null, [nodes]);
  const [collapsed, setCollapsed] = useState<Set<string>>(() =>
    busy ? new Set() : defaultCollapsedIds(nodes)
  );
  const userToggled = useRef(false);
  const lastRootId = useRef<string | null>(root?.id ?? null);

  // Reset lipatan default saat mindmap baru masuk (dan saat streaming selesai jika user belum klik)
  useEffect(() => {
    if ((root?.id ?? null) !== lastRootId.current) {
      lastRootId.current = root?.id ?? null;
      userToggled.current = false;
      setCollapsed(busy ? new Set() : defaultCollapsedIds(nodes));
    } else if (!busy && !userToggled.current && nodes.length > 0) {
      setCollapsed(defaultCollapsedIds(nodes));
    }
  }, [root?.id, busy, nodes]);

  const [brokenImages, setBrokenImages] = useState<Set<string>>(() => new Set());
  const [selected, setSelected] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState(false);

  // Kamera interaktif (pan + zoom halus)
  const [camera, setCamera] = useState({ x: 0, y: 0, scale: 1 });
  const [dragging, setDragging] = useState(false);
  const viewport = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const drag = useRef<{ x: number; y: number; originX: number; originY: number } | null>(null);
  const manualCamera = useRef(false);

  const layout = useMemo(() => layoutStudyMap(nodes, collapsed, 1), [nodes, collapsed]);
  const active = nodes.find((node) => node.id === selected) ?? null;

  const matches = useMemo(() => {
    const q = query.trim().toLocaleLowerCase("id");
    if (!q) return [];
    return nodes.filter((node) =>
      `${node.label} ${node.detail}`.toLocaleLowerCase("id").includes(q)
    );
  }, [nodes, query]);

  const collapsibleIds = useMemo(() => {
    const hasChild = new Set<string>();
    for (const n of nodes) {
      if (n.parentId) hasChild.add(n.parentId);
    }
    return [...hasChild].filter((id) => id !== root?.id);
  }, [nodes, root?.id]);

  const allExpanded =
    collapsibleIds.length > 0 && collapsibleIds.every((id) => !collapsed.has(id));

  const fitView = useCallback(
    (targetLayout = layout, maxScale = 1) => {
      const el = viewport.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const scale = Math.max(
        0.35,
        Math.min(
          maxScale,
          (rect.width - 48) / Math.max(1, targetLayout.width),
          (rect.height - 48) / Math.max(1, targetLayout.height)
        )
      );
      setCamera({
        scale,
        x: Math.round((rect.width - targetLayout.width * scale) / 2),
        y: Math.round((rect.height - targetLayout.height * scale) / 2),
      });
    },
    [layout]
  );

  const handlePinchScale = useCallback((nextScale: number) => {
    manualCamera.current = true;
    setCamera((prev) => {
      const el = viewport.current;
      const clamped = Math.max(0.35, Math.min(2.2, nextScale));
      if (!el) return { ...prev, scale: clamped };
      const rect = el.getBoundingClientRect();
      const cx = rect.width / 2;
      const cy = rect.height / 2;
      return {
        scale: clamped,
        x: cx - ((cx - prev.x) * clamped) / prev.scale,
        y: cy - ((cy - prev.y) * clamped) / prev.scale,
      };
    });
  }, []);

  usePinchZoom(viewport, camera.scale, handlePinchScale, true, expanded);

  // Sinkron dialog fullscreen
  useEffect(() => {
    const element = dialog.current;
    if (expanded && element && !element.open) element.showModal();
    if (!expanded && element?.open) element.close();
  }, [expanded]);

  // Auto-fit saat pertama kali tampil atau saat berganti mode fullscreen
  useEffect(() => {
    manualCamera.current = false;
    const frame = requestAnimationFrame(() => fitView(layout, 1));
    return () => cancelAnimationFrame(frame);
  }, [expanded, root?.id, fitView, layout.positions.length === 0]);

  useEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const obs = new ResizeObserver(() => {
      if (!manualCamera.current) fitView(layout, 1);
    });
    obs.observe(el);
    return () => obs.disconnect();
  }, [fitView, layout]);

  const zoomBy = (factor: number) => {
    manualCamera.current = true;
    const el = viewport.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.width / 2;
    const cy = rect.height / 2;
    setCamera((prev) => {
      const scale = Math.max(0.35, Math.min(2.2, Number((prev.scale * factor).toFixed(3))));
      return {
        scale,
        x: cx - ((cx - prev.x) * scale) / prev.scale,
        y: cy - ((cy - prev.y) * scale) / prev.scale,
      };
    });
  };

  function panToPoint(worldX: number, worldY: number, scale = camera.scale) {
    const el = viewport.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    setCamera({
      scale,
      x: Math.round(rect.width / 2 - worldX * scale),
      y: Math.round(rect.height / 2 - worldY * scale),
    });
  }

  function toggleBranch(nodeId: string) {
    userToggled.current = true;
    const next = new Set(collapsed);
    const expanding = next.has(nodeId);
    if (expanding) next.delete(nodeId);
    else next.add(nodeId);
    setCollapsed(next);

    const nextLayout = layoutStudyMap(nodes, next, 1);
    const el = viewport.current;
    if (!el) return;

    if (expanding) {
      // Fokus halus ke area anak yang baru terbuka (seperti di video NotebookLM)
      const kids = nextLayout.positions.filter((p) => p.node.parentId === nodeId);
      const parentPos = nextLayout.positions.find((p) => p.node.id === nodeId);
      if (kids.length && parentPos) {
        const minX = parentPos.x;
        const maxX = Math.max(...kids.map((k) => k.x + k.w));
        const minY = Math.min(...kids.map((k) => k.y));
        const maxY = Math.max(...kids.map((k) => k.y + k.h));
        const midX = (minX + maxX) / 2;
        const midY = (minY + maxY) / 2;
        manualCamera.current = true;
        panToPoint(midX, midY, Math.max(0.7, Math.min(1, camera.scale)));
      }
    } else if (!manualCamera.current) {
      requestAnimationFrame(() => fitView(nextLayout, 1));
    }
  }

  function toggleExpandAll() {
    userToggled.current = true;
    const next = allExpanded ? defaultCollapsedIds(nodes) : new Set<string>();
    setCollapsed(next);
    manualCamera.current = false;
    const nextLayout = layoutStudyMap(nodes, next, 1);
    requestAnimationFrame(() => fitView(nextLayout, 1));
  }

  function focusNode(node: StudyMapNode) {
    userToggled.current = true;
    const next = new Set(collapsed);
    let parent = node.parentId;
    while (parent) {
      next.delete(parent);
      parent = nodes.find((item) => item.id === parent)?.parentId ?? null;
    }
    setCollapsed(next);
    setSelected(node.id);
    manualCamera.current = true;
    const nextLayout = layoutStudyMap(nodes, next, 1);
    const pos = nextLayout.positions.find((item) => item.node.id === node.id);
    if (pos) {
      requestAnimationFrame(() => panToPoint(pos.x + pos.w / 2, pos.y + pos.h / 2, 1));
    }
  }

  async function exportPng() {
    if (!root) return;
    const full = layoutStudyMap(nodes, collapsed, 1);
    const dpr = 2;
    const pad = 32;
    const w = full.width + pad * 2;
    const h = full.height + pad * 2;
    const canvas = document.createElement("canvas");
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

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
          // Lewati bila CORS tidak mengizinkan
        }
      })
    );

    ctx.scale(dpr, dpr);
    ctx.fillStyle = "#1b1f27";
    ctx.fillRect(0, 0, w, h);
    ctx.translate(pad, pad);

    // Kurva S-curve halus
    ctx.lineWidth = 1.8;
    ctx.lineCap = "round";
    for (const edge of full.edges) {
      const pal = PNG_DEPTH_PALETTE[Math.min(edge.depth, PNG_DEPTH_PALETTE.length - 1)];
      ctx.strokeStyle = pal.edge;
      ctx.stroke(new Path2D(edge.path));
    }

    // Kartu simpul
    for (const item of full.positions) {
      const pal = PNG_DEPTH_PALETTE[Math.min(item.depth, PNG_DEPTH_PALETTE.length - 1)];
      ctx.fillStyle = pal.bg;
      ctx.strokeStyle = pal.border;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.roundRect(item.x, item.y, item.w, item.h, 10);
      ctx.fill();
      ctx.stroke();

      const avatar = loadedImgs.get(item.node.id);
      if (avatar) {
        const av = 28;
        const ax = item.x + 10;
        const ay = item.y + (item.h - av) / 2;
        ctx.save();
        ctx.beginPath();
        ctx.arc(ax + av / 2, ay + av / 2, av / 2, 0, Math.PI * 2);
        ctx.fillStyle = "#ffffff";
        ctx.fill();
        ctx.clip();
        const scale = Math.max(av / avatar.naturalWidth, av / avatar.naturalHeight);
        ctx.drawImage(
          avatar,
          ax + (av - avatar.naturalWidth * scale) / 2,
          ay + (av - avatar.naturalHeight * scale) / 2,
          avatar.naturalWidth * scale,
          avatar.naturalHeight * scale
        );
        ctx.restore();
      }

      const textX = avatar ? item.x + 46 : item.x + 16;
      const maxTextW = item.w - (avatar ? 58 : 32);
      ctx.fillStyle = pal.text;
      ctx.font = `${item.depth === 0 ? "600" : "500"} 13.5px system-ui, -apple-system, sans-serif`;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      const lines = wrapCanvasText(ctx, item.node.label, maxTextW, 2);
      const lineH = 18;
      const sy = item.y + item.h / 2 - ((lines.length - 1) * lineH) / 2;
      lines.forEach((l, idx) => ctx.fillText(l, textX, sy + idx * lineH));

      if (item.hasChildren) {
        const cx = item.x + item.w + MAP_TOGGLE_GAP / 2 + 2;
        const cy = item.y + item.h / 2;
        ctx.beginPath();
        ctx.arc(cx, cy, 10, 0, Math.PI * 2);
        ctx.fillStyle = pal.bg;
        ctx.fill();
        ctx.strokeStyle = pal.border;
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }

    const link = document.createElement("a");
    link.href = canvas.toDataURL("image/png");
    link.download = `${root.label.replace(/[<>:"/\\|?*]+/g, "").slice(0, 60) || "mindmap"}.png`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  const map = (
    <section
      className="study-map"
      data-streaming={busy}
      aria-label="Mind map interaktif"
      aria-busy={busy}
    >
      <header className="study-map-header">
        <div className="study-map-title">
          <strong>{root ? `${root.label} Mind Map` : "Mind Map"}</strong>
          <span className="study-map-pill" role="status">
            {busy ? `Menyusun · ${nodes.length} cabang` : `${nodes.length} konsep`}
          </span>
        </div>
        <div className="study-map-head-actions">
          <button
            type="button"
            className="study-map-icon-btn"
            aria-label="Cari cabang mind map"
            aria-pressed={searchOpen}
            title="Cari konsep"
            onClick={() => {
              setSearchOpen((v) => !v);
              if (searchOpen) setQuery("");
            }}
          >
            <Search size={16} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="study-map-icon-btn"
            aria-label={expanded ? "Keluar layar penuh" : "Layar penuh"}
            title={expanded ? "Keluar layar penuh" : "Layar penuh"}
            onClick={() => setExpanded((value) => !value)}
          >
            {expanded ? <Minimize2 size={16} aria-hidden="true" /> : <Maximize2 size={16} aria-hidden="true" />}
          </button>
          {expanded && (
            <button
              type="button"
              className="study-map-icon-btn"
              aria-label="Tutup mind map layar penuh"
              title="Tutup"
              onClick={() => setExpanded(false)}
            >
              <X size={17} aria-hidden="true" />
            </button>
          )}
        </div>
      </header>

      <div
        ref={viewport}
        className={`study-map-viewport${dragging ? " is-dragging" : ""}`}
        tabIndex={0}
        aria-label="Kanvas mind map. Seret untuk menggeser, gulir untuk memperbesar."
        onDoubleClick={() => {
          manualCamera.current = false;
          fitView(layout, 1);
        }}
        onWheel={(event) => {
          if (!event.ctrlKey && !event.metaKey) return;
          event.preventDefault();
          zoomBy(event.deltaY < 0 ? 1.12 : 0.89);
        }}
        onPointerDown={(event) => {
          if (event.pointerType === "mouse" && event.button !== 0) return;
          if ((event.target as HTMLElement).closest("button, input, a")) return;
          manualCamera.current = true;
          setDragging(true);
          drag.current = {
            x: event.clientX,
            y: event.clientY,
            originX: camera.x,
            originY: camera.y,
          };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          if (!drag.current) return;
          const dx = event.clientX - drag.current.x;
          const dy = event.clientY - drag.current.y;
          setCamera((prev) => ({
            ...prev,
            x: drag.current!.originX + dx,
            y: drag.current!.originY + dy,
          }));
        }}
        onPointerUp={() => {
          drag.current = null;
          setDragging(false);
        }}
        onPointerCancel={() => {
          drag.current = null;
          setDragging(false);
        }}
        onLostPointerCapture={() => {
          drag.current = null;
          setDragging(false);
        }}
      >
        {searchOpen && (
          <div className="study-map-floating-search">
            <label className="study-map-search">
              <Search size={14} aria-hidden="true" />
              <input
                type="search"
                autoFocus
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Cari cabang atau konsep…"
                aria-label="Cari konsep pada mind map"
              />
              {query && (
                <button type="button" aria-label="Bersihkan pencarian" onClick={() => setQuery("")}>
                  <X size={13} />
                </button>
              )}
            </label>
            {!!query.trim() && (
              <div className="study-map-matches">
                {matches.length ? (
                  matches.map((node) => (
                    <button type="button" key={node.id} onClick={() => focusNode(node)}>
                      {node.label}
                    </button>
                  ))
                ) : (
                  <span>Tidak ada cabang yang cocok.</span>
                )}
              </div>
            )}
          </div>
        )}

        {root ? (
          <div
            className="study-map-world"
            style={{
              width: layout.width,
              height: layout.height,
              transform: `translate3d(${camera.x}px, ${camera.y}px, 0) scale(${camera.scale})`,
            }}
          >
            <svg width={layout.width} height={layout.height} aria-hidden="true">
              {layout.edges.map((edge) => (
                <path key={edge.id} d={edge.path} data-depth={Math.min(edge.depth, 3)} />
              ))}
            </svg>

            {layout.positions.map(({ node, x, y, w, h, depth, hasChildren }) => {
              const isCollapsed = collapsed.has(node.id);
              const hasImg = Boolean(node.image && !brokenImages.has(node.image));
              return (
                <div
                  key={node.id}
                  className={`study-map-node${hasImg ? " has-image" : ""}`}
                  data-depth={Math.min(depth, 3)}
                  data-selected={selected === node.id}
                  data-match={matches.some((match) => match.id === node.id)}
                  style={{
                    width: w,
                    height: h,
                    transform: `translate3d(${x}px, ${y}px, 0)`,
                  }}
                >
                  <button
                    type="button"
                    className="study-map-card"
                    onClick={() => setSelected((cur) => (cur === node.id ? null : node.id))}
                    aria-pressed={selected === node.id}
                  >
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
                    <span className="study-map-label">{node.label}</span>
                  </button>

                  {hasChildren && (
                    <button
                      type="button"
                      className="study-map-toggle"
                      data-depth={Math.min(depth, 3)}
                      aria-label={`${isCollapsed ? "Perluas" : "Tutup"} cabang ${node.label}`}
                      aria-expanded={!isCollapsed}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleBranch(node.id);
                      }}
                    >
                      {isCollapsed ? (
                        <ChevronRight size={13} aria-hidden="true" />
                      ) : (
                        <ChevronLeft size={13} aria-hidden="true" />
                      )}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <p className="study-map-empty" role="status">
            Menyusun mind map…
          </p>
        )}

        {/* Dock kontrol mengambang di pojok kanan bawah (ala NotebookLM) */}
        {root && (
          <div className="study-map-dock" role="toolbar" aria-label="Kontrol mind map">
            {collapsibleIds.length > 0 && (
              <button
                type="button"
                className="study-map-dock-btn"
                title={allExpanded ? "Ringkas semua cabang" : "Perluas semua cabang"}
                aria-label={allExpanded ? "Ringkas semua cabang" : "Perluas semua cabang"}
                onClick={toggleExpandAll}
              >
                <ChevronsUpDown size={16} aria-hidden="true" />
              </button>
            )}
            <div className="study-map-dock-group">
              <button
                type="button"
                className="study-map-dock-btn"
                title="Perbesar"
                aria-label="Perbesar mind map"
                disabled={camera.scale >= 2.2}
                onClick={() => zoomBy(1.2)}
              >
                <Plus size={16} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="study-map-dock-btn"
                title="Perkecil"
                aria-label="Perkecil mind map"
                disabled={camera.scale <= 0.35}
                onClick={() => zoomBy(0.83)}
              >
                <Minus size={16} aria-hidden="true" />
              </button>
            </div>
            {!busy && (
              <button
                type="button"
                className="study-map-dock-btn"
                title="Unduh mind map (PNG)"
                aria-label="Unduh mind map sebagai PNG"
                onClick={() => void exportPng()}
              >
                <Download size={15} aria-hidden="true" />
              </button>
            )}
          </div>
        )}
      </div>

      {active && (
        <div className="study-map-detail">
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
            <div className="study-map-detail-copy">
              <strong>{active.label}</strong>
              {active.detail && <p>{active.detail}</p>}
            </div>
            <button
              type="button"
              className="study-map-detail-close"
              aria-label="Tutup detail cabang"
              onClick={() => setSelected(null)}
            >
              <X size={15} />
            </button>
          </div>
          <button
            type="button"
            className="study-map-explore"
            disabled={disabled || busy}
            onClick={() => {
              setExpanded(false);
              onExplore(
                `Jelaskan konsep “${active.label}” dalam mind map “${root?.label}” dengan contoh konkret, lalu bantu aku menguji pemahamanku.`
              );
            }}
          >
            Bahas cabang ini
            <ArrowUpRight size={15} aria-hidden="true" />
          </button>
        </div>
      )}
    </section>
  );

  return (
    <>
      {!expanded && map}
      <dialog
        ref={dialog}
        className="study-map-fullscreen"
        aria-label="Mind map layar penuh"
        onClose={() => setExpanded(false)}
      >
        {expanded && map}
      </dialog>
    </>
  );
}
