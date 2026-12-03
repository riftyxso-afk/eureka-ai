import type { StudyMapNode } from "./study-mindmap";

export const MAP_NODE_WIDTH = 220;
export const MAP_NODE_HEIGHT = 48;
export const MAP_TOGGLE_GAP = 26;

export interface PositionedMapNode {
  node: StudyMapNode;
  x: number;
  y: number;
  w: number;
  h: number;
  depth: number;
  branch: number;
  hasChildren: boolean;
}

export interface PositionedMapEdge {
  id: string;
  path: string;
  depth: number;
  branch: number;
}

function measureNodeBox(node: StudyMapNode, depth: number): { w: number; h: number } {
  const text = (node.label || "").trim();
  const hasAvatar = Boolean(node.image);
  const avatarExtra = hasAvatar ? 36 : 0;
  const charW = depth === 0 ? 8.3 : 7.8;
  const padX = 32;
  const rawW = Math.round(text.length * charW + padX + avatarExtra);
  const minW = depth === 0 ? 156 : 124;
  const maxW = depth >= 3 ? 380 : depth === 2 ? 300 : 256;
  const w = Math.max(minW, Math.min(maxW, rawW));
  const usable = w - padX - avatarExtra;
  const estLines = Math.max(1, Math.ceil((text.length * charW) / Math.max(60, usable)));
  const h = estLines > 1 ? 62 : 46;
  return { w, h };
}

/**
 * Tata letak Mind Map horizontal kiri-ke-kanan bergaya NotebookLM:
 * - Root berada di kiri (depth 0), cabang menyebar ke kanan (depth 1..5).
 * - Setiap node punya ukuran proporsional dengan labelnya.
 * - Kurva penghubung menggunakan Cubic Bézier S-curve halus dari tombol lingkaran
 *   di sisi kanan induk langsung masuk ke sisi kiri anak.
 */
export function layoutStudyMap(
  nodes: StudyMapNode[],
  collapsed: ReadonlySet<string>,
  spacing = 1
) {
  const root = nodes.find((node) => node.parentId === null);
  const positions: PositionedMapNode[] = [];
  const edges: PositionedMapEdge[] = [];
  if (!root) return { positions, edges, width: 320, height: 180 };

  const allChildrenMap = new Map<string, StudyMapNode[]>();
  for (const n of nodes) {
    if (n.parentId === null) continue;
    const list = allChildrenMap.get(n.parentId) ?? [];
    list.push(n);
    allChildrenMap.set(n.parentId, list);
  }

  const visibleChildren = (id: string) =>
    collapsed.has(id) ? [] : (allChildrenMap.get(id) ?? []);

  const rowGap = Math.max(12, Math.round(16 * spacing));
  const colGap = Math.max(66, Math.round(86 * spacing));
  const padX = 48;
  const padY = 44;

  const boxById = new Map<string, { w: number; h: number }>();
  const depthById = new Map<string, number>();
  const maxWidthByDepth = new Map<number, number>();
  const subtreeH = new Map<string, number>();

  function measure(node: StudyMapNode, depth: number): number {
    depthById.set(node.id, depth);
    const box = measureNodeBox(node, depth);
    boxById.set(node.id, box);
    const hasAnyChild = (allChildrenMap.get(node.id)?.length ?? 0) > 0;
    const effectiveW = box.w + (hasAnyChild ? MAP_TOGGLE_GAP : 0);
    maxWidthByDepth.set(depth, Math.max(maxWidthByDepth.get(depth) ?? 0, effectiveW));

    const kids = visibleChildren(node.id);
    if (!kids.length) {
      subtreeH.set(node.id, box.h);
      return box.h;
    }
    let total = 0;
    for (let i = 0; i < kids.length; i++) {
      total += measure(kids[i], depth + 1);
      if (i > 0) total += rowGap;
    }
    const h = Math.max(box.h, total);
    subtreeH.set(node.id, h);
    return h;
  }

  const totalHeight = measure(root, 0);

  // Hitung posisi X awal tiap kolom kedalaman
  const colX = new Map<number, number>();
  const maxDepth = Math.max(0, ...maxWidthByDepth.keys());
  let cursorX = padX;
  for (let d = 0; d <= maxDepth; d++) {
    colX.set(d, cursorX);
    cursorX += (maxWidthByDepth.get(d) ?? MAP_NODE_WIDTH) + colGap;
  }

  let maxRight = padX;
  let maxBottom = padY;

  function place(node: StudyMapNode, top: number, depth: number, branch: number) {
    const box = boxById.get(node.id)!;
    const subH = subtreeH.get(node.id)!;
    const x = colX.get(depth) ?? padX;
    const y = top + (subH - box.h) / 2;
    const hasChildren = (allChildrenMap.get(node.id)?.length ?? 0) > 0;

    positions.push({
      node,
      x,
      y,
      w: box.w,
      h: box.h,
      depth,
      branch,
      hasChildren,
    });
    maxRight = Math.max(maxRight, x + box.w + (hasChildren ? MAP_TOGGLE_GAP : 0));
    maxBottom = Math.max(maxBottom, y + box.h);

    const kids = visibleChildren(node.id);
    if (!kids.length) return;

    const kidsTotalH =
      kids.reduce((sum, c) => sum + subtreeH.get(c.id)!, 0) +
      Math.max(0, kids.length - 1) * rowGap;
    let childTop = top + (subH - kidsTotalH) / 2;

    const sx = x + box.w + MAP_TOGGLE_GAP;
    const sy = y + box.h / 2;

    kids.forEach((child, idx) => {
      const childSubH = subtreeH.get(child.id)!;
      const childBox = boxById.get(child.id)!;
      const childBranch = depth === 0 ? idx % 5 : branch;
      const ex = colX.get(depth + 1) ?? sx + colGap;
      const ey = childTop + childSubH / 2;
      const cx = sx + (ex - sx) * 0.5;
      edges.push({
        id: child.id,
        path: `M ${sx} ${sy} C ${cx} ${sy}, ${cx} ${ey}, ${ex} ${ey}`,
        depth,
        branch: childBranch,
      });
      place(child, childTop, depth + 1, childBranch);
      childTop += childSubH + rowGap;
    });
  }

  place(root, padY, 0, -1);

  return {
    positions,
    edges,
    width: Math.max(360, Math.round(maxRight + padX)),
    height: Math.max(220, Math.round(Math.max(totalHeight + padY * 2, maxBottom + padY))),
  };
}
