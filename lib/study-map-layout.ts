import type { StudyMapNode } from "./study-mindmap";

export const MAP_NODE_WIDTH = 216;
export const MAP_NODE_HEIGHT = 84;

export interface PositionedMapNode {
  node: StudyMapNode;
  x: number;
  y: number;
  depth: number;
  branch: number;
}

export interface PositionedMapEdge {
  id: string;
  path: string;
  branch: number;
}

export function layoutStudyMap(nodes: StudyMapNode[], collapsed: ReadonlySet<string>, spacing = 1) {
  const root = nodes.find(node => node.parentId === null);
  const positions: PositionedMapNode[] = [];
  const edges: PositionedMapEdge[] = [];
  if (!root) return { positions, edges, width: 264, height: 180 };

  const siblingGap = Math.max(14, 22 * spacing);
  const rowGap = Math.max(42, 58 * spacing);
  const rowHeight = MAP_NODE_HEIGHT + rowGap;
  const children = (id: string) => collapsed.has(id) ? [] : nodes.filter(node => node.parentId === id);
  const widths = new Map<string, number>();

  function measure(node: StudyMapNode): number {
    const list = children(node.id);
    const width = Math.max(
      MAP_NODE_WIDTH,
      list.reduce((sum, child) => sum + measure(child), 0) + Math.max(0, list.length - 1) * siblingGap
    );
    widths.set(node.id, width);
    return width;
  }

  const width = measure(root) + 64;

  function place(node: StudyMapNode, left: number, depth: number, branch: number) {
    const x = left + (widths.get(node.id)! - MAP_NODE_WIDTH) / 2;
    const y = 26 + depth * rowHeight;
    positions.push({ node, x, y, depth, branch });
    const kids = children(node.id);
    let childLeft = left;
    kids.forEach((child, idx) => {
      const childBranch = depth === 0 ? idx % 5 : branch;
      const childX = childLeft + widths.get(child.id)! / 2;
      const startX = x + MAP_NODE_WIDTH / 2;
      const startY = y + MAP_NODE_HEIGHT;
      const endY = y + rowHeight;
      const midY = startY + Math.round(rowGap * 0.48);
      // Konektor siku rapi bergaya silsilah / bagan hierarki (family tree & org chart)
      const path = `M ${startX} ${startY} V ${midY} H ${childX} V ${endY}`;
      edges.push({ id: child.id, path, branch: childBranch });
      place(child, childLeft, depth + 1, childBranch);
      childLeft += widths.get(child.id)! + siblingGap;
    });
  }

  place(root, 32, 0, -1);
  return {
    positions,
    edges,
    width,
    height: Math.max(...positions.map(position => position.y)) + MAP_NODE_HEIGHT + 36,
  };
}
