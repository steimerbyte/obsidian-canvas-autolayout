/**
 * Deterministic, grid-based, edge-aware auto-layout for Obsidian JSON Canvas.
 *
 * Pure module (no Obsidian imports). Rewrites ONLY geometry:
 *   - node.x / node.y (groups and leaves)
 *   - group.width / group.height
 *   - edge.fromSide / edge.toSide (recomputed from the new geometry)
 * All IDs, types, texts, labels, colours, node/edge order, endpoints and
 * unknown fields stay untouched. The algorithm is deterministic, grid-snapped
 * and idempotent.
 */

export interface CanvasNode {
  id: string;
  type?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  [key: string]: unknown;
}

export interface CanvasEdge {
  id?: string;
  fromNode?: string;
  toNode?: string;
  fromSide?: string;
  toSide?: string;
  [key: string]: unknown;
}

export interface CanvasDocument {
  nodes?: CanvasNode[];
  edges?: CanvasEdge[];
  [key: string]: unknown;
}

export interface LayoutOptions {
  targetAspect?: number;
  snap?: number;
  gap?: number;
  layerGap?: number;
  padding?: number;
  topPad?: number;
  preserveBandOrder?: boolean;
}

export type ResolvedLayoutOptions = Required<LayoutOptions>;

export const DEFAULT_LAYOUT_OPTIONS: ResolvedLayoutOptions = Object.freeze({
  targetAspect: 5.0,
  snap: 20,
  gap: 40,
  layerGap: 120,
  padding: 40,
  topPad: 70,
  preserveBandOrder: false,
});

export type EdgeSide = "top" | "bottom" | "left" | "right";

interface EffectiveOptions {
  snap: number;
  gap: number;
  layerGap: number;
  padding: number;
  topPad: number;
  targetAspect: number;
  preserveBandOrder: boolean;
  minSide: number;
  minTop: number;
}

type Point = [number, number];
/** [x, y, width, height]; width/height are null for leaves (keep node size). */
type Placement = [number, number, number | null, number | null];
type NumTuple = number[];

const LOOSE = "__loose__";

// --------------------------------------------------------------------------- //
// small helpers
// --------------------------------------------------------------------------- //
export function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function jsonEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!jsonEqual(a[i], b[i])) return false;
    }
    return true;
  }
  if (typeof a === "object") {
    const ao = a as Record<string, unknown>;
    const bo = b as Record<string, unknown>;
    const ak = Object.keys(ao);
    if (ak.length !== Object.keys(bo).length) return false;
    for (const k of ak) {
      if (!Object.prototype.hasOwnProperty.call(bo, k)) return false;
      if (!jsonEqual(ao[k], bo[k])) return false;
    }
    return true;
  }
  return false;
}

function sameKeySet(a: object, b: object): boolean {
  const ak = Object.keys(a);
  const bk = Object.keys(b);
  if (ak.length !== bk.length) return false;
  for (const k of ak) {
    if (!Object.prototype.hasOwnProperty.call(b, k)) return false;
  }
  return true;
}

function cmpNumTuple(a: NumTuple, b: NumTuple): number {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    if (a[i] < b[i]) return -1;
    if (a[i] > b[i]) return 1;
  }
  return a.length - b.length;
}

function cmpStr(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function sum(values: number[]): number {
  let total = 0;
  for (const v of values) total += v;
  return total;
}

function pushTo<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const arr = map.get(key);
  if (arr) arr.push(value);
  else map.set(key, [value]);
}

function snapUp(v: number, s: number): number {
  return Math.ceil(v / s - 1e-9) * s + 0;
}

function snapFloor(v: number, s: number): number {
  return Math.floor(v / s + 1e-9) * s + 0;
}

function bboxOf(n: { x: number; y: number; width: number; height: number }): [number, number, number, number] {
  return [n.x, n.y, n.x + n.width, n.y + n.height];
}

function contains(
  g: { x: number; y: number; width: number; height: number },
  n: { x: number; y: number; width: number; height: number },
  m = 0,
): boolean {
  const [gx1, gy1, gx2, gy2] = bboxOf(g);
  const [x1, y1, x2, y2] = bboxOf(n);
  return gx1 + m <= x1 && gy1 + m <= y1 && x2 <= gx2 - m && y2 <= gy2 - m;
}

function rectsOverlap(a: [number, number, number, number], b: [number, number, number, number]): boolean {
  const [ax1, ay1, ax2, ay2] = a;
  const [bx1, by1, bx2, by2] = b;
  return !(ax2 <= bx1 || bx2 <= ax1 || ay2 <= by1 || by2 <= ay1);
}

function round9(x: number): number {
  return Math.round(x * 1e9) / 1e9;
}

/** Python-compatible round-half-to-even to integer (dx_sum comparisons). */
function pyRoundInt(x: number): number {
  const f = Math.floor(x);
  const diff = x - f;
  if (diff > 0.5) return f + 1;
  if (diff < 0.5) return f;
  return f % 2 === 0 ? f : f + 1;
}

// --------------------------------------------------------------------------- //
// options
// --------------------------------------------------------------------------- //
export function validateOptions(options: LayoutOptions): string[] {
  const errors: string[] = [];
  const checkInt = (name: string, value: unknown, min: number): void => {
    if (typeof value !== "number" || !Number.isInteger(value) || value < min) {
      errors.push(`${name} must be an integer >= ${min}`);
    }
  };
  checkInt("snap", options.snap ?? DEFAULT_LAYOUT_OPTIONS.snap, 1);
  checkInt("gap", options.gap ?? DEFAULT_LAYOUT_OPTIONS.gap, 0);
  checkInt("layerGap", options.layerGap ?? DEFAULT_LAYOUT_OPTIONS.layerGap, 0);
  checkInt("padding", options.padding ?? DEFAULT_LAYOUT_OPTIONS.padding, 0);
  checkInt("topPad", options.topPad ?? DEFAULT_LAYOUT_OPTIONS.topPad, 0);
  const aspect = options.targetAspect ?? DEFAULT_LAYOUT_OPTIONS.targetAspect;
  if (typeof aspect !== "number" || !Number.isFinite(aspect) || aspect <= 0) {
    errors.push("targetAspect must be a number > 0");
  }
  const preserve = options.preserveBandOrder ?? DEFAULT_LAYOUT_OPTIONS.preserveBandOrder;
  if (typeof preserve !== "boolean") errors.push("preserveBandOrder must be a boolean");
  return errors;
}

function resolveOptions(options: LayoutOptions = {}): EffectiveOptions {
  const errors = validateOptions(options);
  if (errors.length > 0) throw new Error(`Invalid layout options: ${errors.join("; ")}`);
  const snap = options.snap ?? DEFAULT_LAYOUT_OPTIONS.snap;
  const padding = snapUp(options.padding ?? DEFAULT_LAYOUT_OPTIONS.padding, snap);
  const topPad = snapUp(options.topPad ?? DEFAULT_LAYOUT_OPTIONS.topPad, snap);
  return {
    snap,
    gap: snapUp(options.gap ?? DEFAULT_LAYOUT_OPTIONS.gap, snap),
    layerGap: snapUp(options.layerGap ?? DEFAULT_LAYOUT_OPTIONS.layerGap, snap),
    padding,
    topPad,
    targetAspect: options.targetAspect ?? DEFAULT_LAYOUT_OPTIONS.targetAspect,
    preserveBandOrder: options.preserveBandOrder ?? DEFAULT_LAYOUT_OPTIONS.preserveBandOrder,
    minSide: Math.min(30, padding),
    minTop: Math.min(60, topPad),
  };
}

// --------------------------------------------------------------------------- //
// group hierarchy derived from existing geometry
// --------------------------------------------------------------------------- //
class CanvasGraph {
  readonly nodes: CanvasNode[];
  readonly edges: CanvasEdge[];
  readonly byId: Map<string, CanvasNode>;
  readonly index: Map<string, number>;
  readonly groups: CanvasNode[];
  readonly leaves: CanvasNode[];
  readonly parent = new Map<string, string | null>();
  readonly nodeParent = new Map<string, string | null>();
  readonly leafChildren = new Map<string, string[]>();
  readonly groupChildren = new Map<string, string[]>();
  readonly orphans: string[] = [];
  readonly hasLoose: boolean;
  readonly topUnits: string[];
  readonly unitOf = new Map<string, string>();

  constructor(doc: CanvasDocument) {
    this.nodes = doc.nodes ?? [];
    this.edges = doc.edges ?? [];
    this.byId = new Map(this.nodes.map((n) => [n.id, n]));
    this.index = new Map(this.nodes.map((n, i) => [n.id, i]));
    this.groups = this.nodes.filter((n) => n.type === "group");
    this.leaves = this.nodes.filter((n) => n.type !== "group");

    // Innermost containing group = parent.
    for (const g of this.groups) {
      const cands = this.groups.filter((h) => h !== g && contains(h, g));
      this.parent.set(g.id, cands.length > 0 ? this.innermost(cands) : null);
    }
    for (const n of this.leaves) {
      const cands = this.groups.filter((g) => contains(g, n));
      this.nodeParent.set(n.id, cands.length > 0 ? this.innermost(cands) : null);
    }
    for (const n of this.leaves) {
      const p = this.nodeParent.get(n.id) ?? null;
      if (p === null) this.orphans.push(n.id);
      else pushTo(this.leafChildren, p, n.id);
    }
    for (const g of this.groups) {
      const p = this.parent.get(g.id) ?? null;
      if (p !== null) pushTo(this.groupChildren, p, g.id);
    }
    this.hasLoose = this.orphans.length > 0;
    this.topUnits = this.groups
      .filter((g) => (this.parent.get(g.id) ?? null) === null)
      .map((g) => g.id);
    if (this.hasLoose) this.topUnits.push(LOOSE);
    for (const n of this.nodes) this.unitOf.set(n.id, this.unit(n.id));
  }

  private innermost(cands: CanvasNode[]): string {
    let best = cands[0];
    let bestArea = best.width * best.height;
    let bestIndex = this.index.get(best.id) ?? 0;
    for (let i = 1; i < cands.length; i++) {
      const c = cands[i];
      const area = c.width * c.height;
      const idx = this.index.get(c.id) ?? 0;
      if (area < bestArea || (area === bestArea && idx < bestIndex)) {
        best = c;
        bestArea = area;
        bestIndex = idx;
      }
    }
    return best.id;
  }

  private unit(nid: string): string {
    const n = this.byId.get(nid);
    let cur: string;
    if (n !== undefined && n.type === "group") {
      cur = nid;
    } else {
      const p = this.nodeParent.get(nid);
      if (p === undefined || p === null) return LOOSE;
      cur = p;
    }
    while (true) {
      const up = this.parent.get(cur);
      if (up === undefined || up === null) break;
      cur = up;
    }
    return cur;
  }

  readingKey(nid: string): [number, number, number] {
    const n = this.byId.get(nid);
    if (n !== undefined) {
      return [n.y, n.x, this.index.get(nid) ?? 0];
    }
    // synthetic loose unit: earliest orphan in reading order
    let best: [number, number, number] | null = null;
    for (const o of this.orphans) {
      const key = this.readingKey(o);
      if (best === null || cmpNumTuple(key, best) < 0) best = key;
    }
    return best ?? [0, 0, 0];
  }
}

// --------------------------------------------------------------------------- //
// order state (top bands, direct leaves per group, direct subgroups per group)
// --------------------------------------------------------------------------- //
interface LayoutState {
  top: string[];
  leaf: Map<string, string[]>;
  sub: Map<string, string[]>;
}

function sortByReading(graph: CanvasGraph, ids: string[]): string[] {
  return [...ids].sort((a, b) => cmpNumTuple(graph.readingKey(a), graph.readingKey(b)));
}

function initialState(graph: CanvasGraph): LayoutState {
  const top = sortByReading(graph, graph.topUnits);
  const leaf = new Map<string, string[]>();
  const sub = new Map<string, string[]>();
  for (const g of graph.groups) {
    leaf.set(g.id, sortByReading(graph, graph.leafChildren.get(g.id) ?? []));
    sub.set(g.id, sortByReading(graph, graph.groupChildren.get(g.id) ?? []));
  }
  leaf.set(LOOSE, graph.hasLoose ? sortByReading(graph, graph.orphans) : []);
  return { top, leaf, sub };
}

function stateKey(state: LayoutState): string {
  const leaf = [...state.leaf.entries()].sort((a, b) => cmpStr(a[0], b[0]));
  const sub = [...state.sub.entries()].sort((a, b) => cmpStr(a[0], b[0]));
  return JSON.stringify([state.top, leaf, sub]);
}

// --------------------------------------------------------------------------- //
// block layout primitives
// --------------------------------------------------------------------------- //
interface Block {
  key: string;
  w: number;
  h: number;
  leaves: Array<[string, number, number]>;
  subs: Array<[Block, number, number]>;
}

interface GridResult {
  positions: Array<[string, number, number]>;
  w: number;
  h: number;
}

function layoutGrid(items: Array<[string, number, number]>, cols: number, gap: number, snap: number): GridResult {
  const rows: Array<Array<[string, number, number]>> = [];
  for (let i = 0; i < items.length; i += cols) rows.push(items.slice(i, i + cols));
  if (rows.length === 0) return { positions: [], w: 0, h: 0 };
  const infos: Array<{ row: Array<[string, number, number]>; slotWs: number[]; rowH: number; rowW: number }> = [];
  let totalH = 0;
  let maxW = 0;
  for (const row of rows) {
    const slotWs = row.map(([, w]) => snapUp(w, snap));
    const slotHs = row.map(([, , h]) => snapUp(h, snap));
    const rowW = sum(slotWs) + gap * (row.length - 1);
    const rowH = Math.max(...slotHs);
    infos.push({ row, slotWs, rowH, rowW });
    maxW = Math.max(maxW, rowW);
    totalH += rowH + gap;
  }
  totalH -= gap;
  const positions: Array<[string, number, number]> = [];
  let yy = 0;
  for (const { row, slotWs, rowH, rowW } of infos) {
    let xx = snapFloor((maxW - rowW) / 2, snap);
    for (let k = 0; k < row.length; k++) {
      positions.push([row[k][0], xx, yy]);
      xx += slotWs[k] + gap;
    }
    yy += rowH + gap;
  }
  return { positions, w: maxW, h: totalH };
}

function chooseGrid(
  items: Array<[string, number, number]>,
  opts: EffectiveOptions,
  extraW = 0,
  extraH = 0,
  hasExtra = false,
  padding?: number,
  topPad?: number,
): GridResult {
  if (items.length === 0) return { positions: [], w: 0, h: 0 };
  const pad = padding ?? opts.padding;
  const tpad = topPad ?? opts.topPad;
  let best: { key: [number, number]; res: GridResult } | null = null;
  for (let cols = 1; cols <= items.length; cols++) {
    const res = layoutGrid(items, cols, opts.gap, opts.snap);
    const contentW = Math.max(res.w, extraW);
    const contentH = res.h + (hasExtra ? opts.gap : 0) + extraH;
    const tw = Math.max(contentW + 2 * pad, opts.snap);
    const th = Math.max(tpad + contentH + pad, opts.snap);
    const aspect = tw / th;
    const score = aspect > 0 ? Math.abs(Math.log(aspect / opts.targetAspect)) : Infinity;
    const key: [number, number] = [round9(score), cols];
    if (best === null || cmpNumTuple(key, best.key) < 0) best = { key, res };
  }
  return best!.res;
}

interface MosaicResult {
  positions: Array<[Block, number, number]>;
  w: number;
  h: number;
}

function packMosaic(blocks: Block[], gap: number, snap: number, targetAspect: number): MosaicResult {
  if (blocks.length === 0) return { positions: [], w: 0, h: 0 };
  const widths = blocks.map((b) => b.w);
  const heights = blocks.map((b) => b.h);
  const cands = new Set<number>();
  for (let i = 0; i < blocks.length; i++) {
    let s = 0;
    for (let j = i; j < blocks.length; j++) {
      s += widths[j] + (j > i ? gap : 0);
      cands.add(s);
    }
  }
  let best: {
    key: [number, number, number];
    rows: number[][];
    rws: number[];
    rhs: number[];
    outW: number;
    outH: number;
  } | null = null;
  for (const cap of [...cands].sort((a, b) => a - b)) {
    const rows: number[][] = [];
    let cur: number[] = [];
    let cw = 0;
    for (let idx = 0; idx < blocks.length; idx++) {
      let add = blocks[idx].w + (cur.length > 0 ? gap : 0);
      if (cur.length > 0 && cw + add > cap) {
        rows.push(cur);
        cur = [];
        cw = 0;
        add = blocks[idx].w;
      }
      cur.push(idx);
      cw += add;
    }
    if (cur.length > 0) rows.push(cur);
    const rws = rows.map((r) => sum(r.map((i) => widths[i])) + gap * (r.length - 1));
    const rhs = rows.map((r) => Math.max(...r.map((i) => heights[i])));
    const outW = Math.max(...rws);
    const outH = sum(rhs) + gap * (rows.length - 1);
    const aspect = outH > 0 ? outW / outH : 0;
    const score = aspect > 0 ? Math.abs(Math.log(aspect / targetAspect)) : Infinity;
    const key: [number, number, number] = [round9(score), outW, cap];
    if (best === null || cmpNumTuple(key, best.key) < 0) best = { key, rows, rws, rhs, outW, outH };
  }
  const b = best!;
  const positions: Array<[Block, number, number]> = [];
  let yy = 0;
  for (let r = 0; r < b.rows.length; r++) {
    const row = b.rows[r];
    let xx = snapFloor((b.outW - b.rws[r]) / 2, snap);
    for (const i of row) {
      positions.push([blocks[i], xx, yy]);
      xx += widths[i] + gap;
    }
    yy += b.rhs[r] + gap;
  }
  return { positions, w: b.outW, h: b.outH };
}

function buildBlock(key: string, graph: CanvasGraph, state: LayoutState, opts: EffectiveOptions, isTop: boolean): Block {
  const n = graph.byId.get(key);
  const isGroup = n !== undefined && n.type === "group";
  const pad = isGroup ? opts.padding : 0;
  const tpad = isGroup ? opts.topPad : 0;

  const leafIds = [...(state.leaf.get(key) ?? [])];
  const items: Array<[string, number, number]> = leafIds.map((nid) => {
    const leaf = graph.byId.get(nid)!;
    return [nid, leaf.width, leaf.height];
  });
  const childBlocks = isGroup
    ? (state.sub.get(key) ?? []).map((cid) => buildBlock(cid, graph, state, opts, false))
    : [];
  const mosaic = packMosaic(childBlocks, opts.gap, opts.snap, opts.targetAspect);
  const hasSubs = childBlocks.length > 0;
  const direct = items.length > 0
    ? chooseGrid(items, opts, mosaic.w, mosaic.h, hasSubs, pad, tpad)
    : { positions: [], w: 0, h: 0 };

  const both = items.length > 0 && hasSubs;
  const contentW = Math.max(direct.w, mosaic.w);
  const contentH = direct.h + (both ? opts.gap : 0) + mosaic.h;
  let w = snapUp(contentW + 2 * pad, opts.snap);
  if (isTop) {
    // even multiple of snap keeps common-axis centring exact with snapped x
    w = snapUp(w, 2 * opts.snap);
  }
  const h = snapUp(tpad + contentH + pad, opts.snap);

  const block: Block = { key, w, h, leaves: [], subs: [] };
  if (items.length > 0) {
    const ox = pad + snapFloor((contentW - direct.w) / 2, opts.snap);
    for (const [nid, rx, ry] of direct.positions) {
      block.leaves.push([nid, ox + rx, tpad + ry]);
    }
  }
  if (hasSubs) {
    const mx = pad + snapFloor((contentW - mosaic.w) / 2, opts.snap);
    const my = tpad + (items.length > 0 ? direct.h + opts.gap : 0);
    for (const [sb, bx, by] of mosaic.positions) {
      block.subs.push([sb, mx + bx, my + by]);
    }
  }
  return block;
}

function centersFromPositions(graph: CanvasGraph, positions: Map<string, Placement>): Map<string, Point> {
  const centers = new Map<string, Point>();
  for (const [nid, [x, y, w, h]] of positions) {
    const n = graph.byId.get(nid);
    const ww = w !== null ? w : (n ? n.width : 0);
    const hh = h !== null ? h : (n ? n.height : 0);
    centers.set(nid, [x + ww / 2, y + hh / 2]);
  }
  return centers;
}

function layoutFromState(
  graph: CanvasGraph,
  state: LayoutState,
  opts: EffectiveOptions,
): [Map<string, Placement>, Map<string, Point>] {
  const blocks = new Map<string, Block>();
  for (const u of state.top) blocks.set(u, buildBlock(u, graph, state, opts, true));
  const order = state.top.filter((u) => blocks.has(u));
  if (order.length === 0) return [new Map(), new Map()];
  let canvasW = 0;
  for (const u of order) canvasW = Math.max(canvasW, blocks.get(u)!.w);
  const positions = new Map<string, Placement>();

  const place = (b: Block, ax: number, ay: number): void => {
    const n = graph.byId.get(b.key);
    if (n !== undefined && n.type === "group") positions.set(b.key, [ax, ay, b.w, b.h]);
    for (const [nid, rx, ry] of b.leaves) positions.set(nid, [ax + rx, ay + ry, null, null]);
    for (const [sb, ox, oy] of b.subs) place(sb, ax + ox, ay + oy);
  };

  let y = 0;
  for (const u of order) {
    const b = blocks.get(u)!;
    const x = Math.floor((canvasW - b.w) / 2);
    place(b, x, y);
    y += b.h + opts.layerGap;
  }

  let minx = Infinity;
  let miny = Infinity;
  for (const p of positions.values()) {
    if (p[0] < minx) minx = p[0];
    if (p[1] < miny) miny = p[1];
  }
  if (minx !== 0 || miny !== 0) {
    for (const [k, p] of positions) positions.set(k, [p[0] - minx, p[1] - miny, p[2], p[3]]);
  }
  return [positions, centersFromPositions(graph, positions)];
}

// --------------------------------------------------------------------------- //
// top-level band ordering (weighted feedback-arc)
// --------------------------------------------------------------------------- //
type BandWeights = Map<string, Map<string, number>>;

function addWeight(weights: BandWeights, a: string, b: string): void {
  let inner = weights.get(a);
  if (!inner) {
    inner = new Map();
    weights.set(a, inner);
  }
  inner.set(b, (inner.get(b) ?? 0) + 1);
}

function bandWeights(graph: CanvasGraph, topUnits: string[]): BandWeights {
  const weights: BandWeights = new Map();
  const topSet = new Set(topUnits);
  for (const e of graph.edges) {
    const a = e.fromNode !== undefined ? graph.unitOf.get(e.fromNode) : undefined;
    const b = e.toNode !== undefined ? graph.unitOf.get(e.toNode) : undefined;
    if (a && b && a !== b && topSet.has(a) && topSet.has(b)) addWeight(weights, a, b);
  }
  return weights;
}

function nextPermutation(a: number[]): boolean {
  let i = a.length - 2;
  while (i >= 0 && a[i] >= a[i + 1]) i--;
  if (i < 0) return false;
  let j = a.length - 1;
  while (a[j] <= a[i]) j--;
  [a[i], a[j]] = [a[j], a[i]];
  for (let l = i + 1, r = a.length - 1; l < r; l++, r--) {
    [a[l], a[r]] = [a[r], a[l]];
  }
  return true;
}

function netFlow(weights: BandWeights, u: string, remaining: string[]): number {
  let outFlow = 0;
  let inFlow = 0;
  for (const [a, inner] of weights) {
    for (const [b, w] of inner) {
      if (a === u && b !== u && remaining.includes(b)) outFlow += w;
      if (b === u && a !== u && remaining.includes(a)) inFlow += w;
    }
  }
  return outFlow - inFlow;
}

function optimizeBandOrder(order: string[], weights: BandWeights, preserve: boolean): string[] {
  if (preserve || order.length <= 1 || weights.size === 0) return [...order];
  const n = order.length;
  if (n <= 8) {
    const baseIndex = new Map(order.map((u, i) => [u, i] as const));
    const idx = order.map((_, i) => i);
    let best: { key: number[]; perm: string[] } | null = null;
    while (true) {
      const perm = idx.map((i) => order[i]);
      const pos = new Map<string, number>();
      for (let i = 0; i < n; i++) pos.set(perm[i], i);
      let score = 0;
      for (const [a, inner] of weights) {
        const pa = pos.get(a);
        if (pa === undefined) continue;
        for (const [b, w] of inner) {
          const pb = pos.get(b);
          if (pb !== undefined && pa < pb) score += w;
        }
      }
      let inversions = 0;
      for (let i = 0; i < n; i++) {
        for (let j = i + 1; j < n; j++) {
          if ((pos.get(order[i]) as number) > (pos.get(order[j]) as number)) inversions++;
        }
      }
      const key: number[] = [score, -inversions];
      for (const u of perm) key.push(baseIndex.get(u) as number);
      if (best === null || cmpNumTuple(key, best.key) > 0) best = { key, perm };
      if (!nextPermutation(idx)) break;
    }
    return [...best!.perm];
  }

  // Greedy net-flow ordering for larger band counts.
  const remaining = [...order];
  const result: string[] = [];
  while (remaining.length > 0) {
    let pick = remaining[0];
    let bestKey: [number, number] = [netFlow(weights, pick, remaining), -order.indexOf(pick)];
    for (let i = 1; i < remaining.length; i++) {
      const u = remaining[i];
      const key: [number, number] = [netFlow(weights, u, remaining), -order.indexOf(u)];
      if (key[0] > bestKey[0] || (key[0] === bestKey[0] && key[1] > bestKey[1])) {
        pick = u;
        bestKey = key;
      }
    }
    result.push(pick);
    remaining.splice(remaining.indexOf(pick), 1);
  }
  return result;
}

function deriveNextState(
  graph: CanvasGraph,
  state: LayoutState,
  centers: Map<string, Point>,
  opts: EffectiveOptions,
): LayoutState {
  let top = [...state.top];
  if (!opts.preserveBandOrder) {
    top = optimizeBandOrder(top, bandWeights(graph, top), opts.preserveBandOrder);
  }

  const adj = new Map<string, string[]>();
  for (const e of graph.edges) {
    const u = e.fromNode as string;
    const v = e.toNode as string;
    if (graph.byId.has(u) && graph.byId.has(v) && u !== v) {
      pushTo(adj, u, v);
      pushTo(adj, v, u);
    }
  }

  const newLeaf = new Map<string, string[]>();
  for (const [key, ids] of state.leaf) {
    if (ids.length <= 1) {
      newLeaf.set(key, [...ids]);
      continue;
    }
    const scored: Array<[number, number, string]> = [];
    for (let idx = 0; idx < ids.length; idx++) {
      const nid = ids[idx];
      let num = 0.0;
      let den = 0.0;
      for (const nb of adj.get(nid) ?? []) {
        const weight = graph.nodeParent.get(nb) === key ? 0.35 : 1.0;
        const cx = (centers.get(nb) ?? [0, 0])[0];
        num += weight * cx;
        den += weight;
      }
      const bval = den > 0 ? num / den : (centers.get(nid) ?? [0, 0])[0];
      scored.push([bval, idx, nid]);
    }
    scored.sort((a, b) => (a[0] !== b[0] ? a[0] - b[0] : a[1] - b[1]));
    newLeaf.set(key, scored.map((t) => t[2]));
  }

  const newSub = new Map<string, string[]>();
  for (const [k, v] of state.sub) newSub.set(k, [...v]);
  return { top, leaf: newLeaf, sub: newSub };
}

// --------------------------------------------------------------------------- //
// statistics (crossings / backward band edges / horizontal cost)
// --------------------------------------------------------------------------- //
interface Segment {
  u: string;
  v: string;
  p1: Point;
  p2: Point;
}

function orient(a: Point, b: Point, c: Point): number {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

function properIntersect(p1: Point, p2: Point, p3: Point, p4: Point): boolean {
  const o1 = orient(p1, p2, p3);
  const o2 = orient(p1, p2, p4);
  const o3 = orient(p3, p4, p1);
  const o4 = orient(p3, p4, p2);
  if (o1 === 0 || o2 === 0 || o3 === 0 || o4 === 0) return false;
  return (o1 > 0) !== (o2 > 0) && (o3 > 0) !== (o4 > 0);
}

function countCrossings(segs: Segment[]): number {
  let crossings = 0;
  for (let i = 0; i < segs.length; i++) {
    const s1 = segs[i];
    for (let j = i + 1; j < segs.length; j++) {
      const s2 = segs[j];
      if (s1.u === s2.u || s1.u === s2.v || s1.v === s2.u || s1.v === s2.v) continue;
      if (properIntersect(s1.p1, s1.p2, s2.p1, s2.p2)) crossings++;
    }
  }
  return crossings;
}

function topologyCost(
  graph: CanvasGraph,
  positions: Map<string, Placement>,
  centers: Map<string, Point>,
): [number, number, number] {
  const unitY = new Map<string, number>();
  for (const u of graph.topUnits) {
    const n = graph.byId.get(u);
    if (n !== undefined && n.type === "group" && positions.has(u)) {
      unitY.set(u, (positions.get(u) as Placement)[1]);
    } else {
      const ys: number[] = [];
      for (const o of graph.orphans) {
        const p = positions.get(o);
        if (p !== undefined) ys.push(p[1]);
      }
      unitY.set(u, ys.length > 0 ? Math.min(...ys) : 0);
    }
  }
  let backward = 0;
  const segs: Segment[] = [];
  let dxSum = 0.0;
  for (const e of graph.edges) {
    const u = e.fromNode as string;
    const v = e.toNode as string;
    const cu = centers.get(u);
    const cv = centers.get(v);
    if (cu === undefined || cv === undefined) continue;
    dxSum += Math.abs(cu[0] - cv[0]);
    if (u === v) continue;
    segs.push({ u, v, p1: cu, p2: cv });
    const a = graph.unitOf.get(u);
    const b = graph.unitOf.get(v);
    if (a && b && a !== b && (unitY.get(a) ?? 0) > (unitY.get(b) ?? 0)) backward++;
  }
  return [backward, countCrossings(segs), pyRoundInt(dxSum)];
}

function solveGrouped(graph: CanvasGraph, opts: EffectiveOptions): Map<string, Placement> {
  const state = initialState(graph);
  if (!opts.preserveBandOrder) {
    // Band order is a pure function of topology; applying it once yields a
    // fixed point because the inversion tie-break keeps an optimal order.
    state.top = optimizeBandOrder(state.top, bandWeights(graph, state.top), false);
  }
  let current = state;
  let [positions, centers] = layoutFromState(graph, current, opts);
  for (let iter = 0; iter < 64; iter++) {
    const nxt = deriveNextState(graph, current, centers, opts);
    if (stateKey(nxt) === stateKey(current)) return positions;
    const [candPositions, candCenters] = layoutFromState(graph, nxt, opts);
    if (cmpNumTuple(topologyCost(graph, candPositions, candCenters), topologyCost(graph, positions, centers)) < 0) {
      current = nxt;
      positions = candPositions;
      centers = candCenters;
      continue;
    }
    // Candidate sweep did not lower the global cost: keep the current order.
    return positions;
  }
  return positions;
}

// --------------------------------------------------------------------------- //
// flat fallback (no groups)
// --------------------------------------------------------------------------- //
function flatRanks(ids: string[], graph: CanvasGraph, orderIndex: Map<string, number>): Map<string, number> {
  const idset = new Set(ids);
  const adj = new Map<string, string[]>();
  const indeg = new Map<string, number>();
  for (const i of ids) indeg.set(i, 0);
  for (const e of graph.edges) {
    const u = e.fromNode as string;
    const v = e.toNode as string;
    if (idset.has(u) && idset.has(v) && u !== v) {
      pushTo(adj, u, v);
      indeg.set(v, (indeg.get(v) ?? 0) + 1);
    }
  }
  // stable elimination order; smallest reading-order node breaks cycles
  const remaining = new Set(ids);
  const seq: string[] = [];
  while (remaining.size > 0) {
    const zeros = [...remaining].filter((i) => indeg.get(i) === 0);
    const pool = zeros.length > 0 ? zeros : [...remaining];
    let pick = pool[0];
    let pickKey = orderIndex.get(pick) ?? 0;
    for (let k = 1; k < pool.length; k++) {
      const key = orderIndex.get(pool[k]) ?? 0;
      if (key < pickKey) {
        pick = pool[k];
        pickKey = key;
      }
    }
    seq.push(pick);
    remaining.delete(pick);
    for (const v of adj.get(pick) ?? []) {
      if (remaining.has(v)) indeg.set(v, (indeg.get(v) ?? 0) - 1);
    }
  }
  const seqPos = new Map(seq.map((nid, i) => [nid, i]));
  const rank = new Map<string, number>();
  for (const i of ids) rank.set(i, 0);
  for (const u of seq) {
    for (const v of adj.get(u) ?? []) {
      if ((seqPos.get(u) as number) < (seqPos.get(v) as number)) {
        rank.set(v, Math.max(rank.get(v) ?? 0, (rank.get(u) ?? 0) + 1));
      }
    }
  }
  return rank;
}

function layoutFlatState(
  graph: CanvasGraph,
  state: { order: string[] },
  opts: EffectiveOptions,
): [Map<string, Placement>, Map<string, Point>, Map<number, string[]>] {
  const ids = [...state.order];
  const orderIndex = new Map(ids.map((nid, i) => [nid, i]));
  const ranks = flatRanks(ids, graph, orderIndex);
  const rows = new Map<number, string[]>();
  for (const nid of ids) pushTo(rows, ranks.get(nid) ?? 0, nid);
  const rowKeys = [...rows.keys()].sort((a, b) => a - b);
  const rowData: Array<{ row: string[]; slotWs: number[]; rowW: number; rowH: number }> = [];
  let canvasW = 0;
  for (const r of rowKeys) {
    const row = rows.get(r)!;
    const slotWs = row.map((nid) => snapUp(graph.byId.get(nid)!.width, opts.snap));
    const slotHs = row.map((nid) => snapUp(graph.byId.get(nid)!.height, opts.snap));
    const rowW = sum(slotWs) + opts.gap * (row.length - 1);
    const rowH = Math.max(...slotHs);
    rowData.push({ row, slotWs, rowW, rowH });
    canvasW = Math.max(canvasW, rowW);
  }
  canvasW = canvasW ? snapUp(canvasW, 2 * opts.snap) : 0;

  const positions = new Map<string, Placement>();
  let y = 0;
  for (const { row, slotWs, rowW, rowH } of rowData) {
    let xx = snapFloor((canvasW - rowW) / 2, opts.snap);
    for (let k = 0; k < row.length; k++) {
      positions.set(row[k], [xx, y, null, null]);
      xx += slotWs[k] + opts.gap;
    }
    y += rowH + opts.layerGap;
  }
  if (positions.size > 0) {
    let minx = Infinity;
    let miny = Infinity;
    for (const p of positions.values()) {
      if (p[0] < minx) minx = p[0];
      if (p[1] < miny) miny = p[1];
    }
    if (minx !== 0 || miny !== 0) {
      for (const [k, p] of positions) positions.set(k, [p[0] - minx, p[1] - miny, p[2], p[3]]);
    }
  }
  return [positions, centersFromPositions(graph, positions), rows];
}

function solveFlat(graph: CanvasGraph, opts: EffectiveOptions): Map<string, Placement> {
  const ids = graph.leaves.map((n) => n.id);
  let state = { order: sortByReading(graph, ids) };

  const adj = new Map<string, string[]>();
  for (const e of graph.edges) {
    const u = e.fromNode as string;
    const v = e.toNode as string;
    if (graph.byId.has(u) && graph.byId.has(v) && u !== v) {
      pushTo(adj, u, v);
      pushTo(adj, v, u);
    }
  }

  for (let iter = 0; iter < 64; iter++) {
    const [positions, centers, rows] = layoutFlatState(graph, state, opts);
    const newOrder: string[] = [];
    for (const r of [...rows.keys()].sort((a, b) => a - b)) {
      const row = rows.get(r)!;
      const scored: Array<[number, number, string]> = [];
      for (let idx = 0; idx < row.length; idx++) {
        const nid = row[idx];
        const xs = (adj.get(nid) ?? []).map((nb) => (centers.get(nb) ?? [0, 0])[0]);
        const bval = xs.length > 0 ? sum(xs) / xs.length : (centers.get(nid) ?? [0, 0])[0];
        scored.push([bval, idx, nid]);
      }
      scored.sort((a, b) => (a[0] !== b[0] ? a[0] - b[0] : a[1] - b[1]));
      for (const t of scored) newOrder.push(t[2]);
    }
    const nxt = { order: newOrder };
    const same = newOrder.length === state.order.length && newOrder.every((v, i) => v === state.order[i]);
    if (same) return positions;
    const [candPositions, candCenters] = layoutFlatState(graph, nxt, opts);
    if (cmpNumTuple(topologyCost(graph, candPositions, candCenters), topologyCost(graph, positions, centers)) < 0) {
      state = nxt;
      continue;
    }
    return positions;
  }
  return layoutFlatState(graph, state, opts)[0];
}

// --------------------------------------------------------------------------- //
// apply layout
// --------------------------------------------------------------------------- //
export function edgeSidesFor(
  s: { x: number; y: number; width: number; height: number },
  t: { x: number; y: number; width: number; height: number },
): [EdgeSide, EdgeSide] {
  const overlap = Math.min(s.y + s.height, t.y + t.height) - Math.max(s.y, t.y);
  if (overlap > 0) {
    if (s.x + s.width / 2 < t.x + t.width / 2) return ["right", "left"];
    return ["left", "right"];
  }
  if (s.y + s.height / 2 < t.y + t.height / 2) return ["bottom", "top"];
  return ["top", "bottom"];
}

function autolayoutDocument(doc: CanvasDocument, opts: EffectiveOptions): CanvasDocument {
  const graph = new CanvasGraph(doc);
  const positions = graph.groups.length === 0 ? solveFlat(graph, opts) : solveGrouped(graph, opts);

  const out = cloneJson(doc);
  const by = new Map<string, CanvasNode>();
  for (const n of out.nodes ?? []) by.set(n.id, n);
  for (const n of out.nodes ?? []) {
    const p = positions.get(n.id);
    if (p === undefined) continue;
    const [x, y, w, h] = p;
    n.x = Math.trunc(x);
    n.y = Math.trunc(y);
    if (n.type === "group" && w !== null && h !== null) {
      n.width = Math.trunc(w);
      n.height = Math.trunc(h);
    }
  }

  // normalise to x=0, y=0 (positions already start at 0, guard anyway)
  if ((out.nodes ?? []).length > 0) {
    let minx = Infinity;
    let miny = Infinity;
    for (const n of out.nodes ?? []) {
      if (n.x < minx) minx = n.x;
      if (n.y < miny) miny = n.y;
    }
    if (minx !== 0 || miny !== 0) {
      for (const n of out.nodes ?? []) {
        n.x -= minx;
        n.y -= miny;
      }
    }
  }

  for (const e of out.edges ?? []) {
    const s = by.get(e.fromNode as string);
    const t = by.get(e.toNode as string);
    if (s === undefined || t === undefined) continue;
    const [fromSide, toSide] = edgeSidesFor(s, t);
    e.fromSide = fromSide;
    e.toSide = toSide;
  }
  return out;
}

// --------------------------------------------------------------------------- //
// validation (only-geometry diff guard + geometry checks)
// --------------------------------------------------------------------------- //
export interface ValidationReport {
  errors: string[];
  warnings: string[];
  nodes: number;
  groups: number;
  leaves: number;
  edges: number;
  marginChecks: number;
}

function sameIdOrder(a: Array<{ id?: unknown }>, b: Array<{ id?: unknown }>): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if ((a[i].id ?? null) !== (b[i].id ?? null)) return false;
  }
  return true;
}

function mapsEqual(a: Map<string, string | null>, b: Map<string, string | null>): boolean {
  if (a.size !== b.size) return false;
  for (const [k, v] of a) {
    if (!b.has(k)) return false;
    if ((b.get(k) ?? null) !== (v ?? null)) return false;
  }
  return true;
}

function arraysEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function validateWithOptions(src: CanvasDocument, out: CanvasDocument, opts: EffectiveOptions): ValidationReport {
  const errors: string[] = [];
  const warnings: string[] = [];
  const err = (m: string): void => {
    errors.push(m);
  };
  const warn = (m: string): void => {
    warnings.push(m);
  };

  if (!sameKeySet(src, out)) err("top-level key set changed");
  const sn = src.nodes ?? [];
  const on = out.nodes ?? [];
  const se = src.edges ?? [];
  const oe = out.edges ?? [];

  // ---- structure / IDs / references ----
  if (sn.length !== on.length) err(`node count changed: ${sn.length} -> ${on.length}`);
  if (!sameIdOrder(sn, on)) err("node IDs or node order changed");
  const ids = on.map((n) => n.id);
  if (new Set(ids).size !== ids.length) err("duplicate node IDs");
  if (se.length !== oe.length) err(`edge count changed: ${se.length} -> ${oe.length}`);
  if (!sameIdOrder(se, oe)) err("edge IDs or edge order changed");
  const eids = oe.map((e) => e.id);
  if (new Set(eids).size !== eids.length) err("duplicate edge IDs");
  const idset = new Set(ids);
  for (const e of oe) {
    if (!idset.has(e.fromNode as string)) err(`edge ${e.id} invalid fromNode ${e.fromNode}`);
    if (!idset.has(e.toNode as string)) err(`edge ${e.id} invalid toNode ${e.toNode}`);
  }

  // ---- only-geometry diff ----
  const nodeCount = Math.min(sn.length, on.length);
  for (let i = 0; i < nodeCount; i++) {
    const a = sn[i];
    const b = on[i];
    const nid = a.id;
    if (!sameKeySet(a, b)) err(`node ${nid} key set changed`);
    for (const k of Object.keys(a)) {
      const v = a[k];
      if (k === "x" || k === "y") continue;
      if ((k === "width" || k === "height") && a.type === "group") {
        if (typeof b[k] !== "number" || !Number.isFinite(b[k])) err(`group ${nid} ${k} not numeric`);
        continue;
      }
      if (k === "width" || k === "height") {
        if (v !== b[k]) err(`leaf node ${nid} ${k} changed`);
        continue;
      }
      if (!jsonEqual(v, b[k])) err(`disallowed node field changed: ${nid}.${k}`);
    }
  }
  const edgeCount = Math.min(se.length, oe.length);
  for (let i = 0; i < edgeCount; i++) {
    const a = se[i];
    const b = oe[i];
    const eid = a.id;
    if (!sameKeySet(a, b)) err(`edge ${eid} key set changed`);
    for (const k of Object.keys(a)) {
      const v = a[k];
      if (k === "fromSide" || k === "toSide") continue;
      if (!jsonEqual(v, b[k])) err(`disallowed edge field changed: ${eid}.${k}`);
    }
  }

  // ---- snap grid ----
  for (const n of on) {
    const keys = n.type === "group" ? (["x", "y", "width", "height"] as const) : (["x", "y"] as const);
    for (const k of keys) {
      const v = n[k];
      if (
        typeof v !== "number" ||
        !Number.isFinite(v) ||
        Math.abs(v / opts.snap - Math.round(v / opts.snap)) > 1e-9
      ) {
        err(`node ${n.id} ${k}=${v} not on snap grid ${opts.snap}`);
      }
    }
  }

  // ---- geometry overlap / containment ----
  const leaves = on.filter((n) => n.type !== "group");
  const groups = on.filter((n) => n.type === "group");
  for (let i = 0; i < leaves.length; i++) {
    for (let j = i + 1; j < leaves.length; j++) {
      if (rectsOverlap(bboxOf(leaves[i]), bboxOf(leaves[j]))) {
        err(`leaf overlap: ${leaves[i].id} vs ${leaves[j].id}`);
      }
    }
  }
  for (let i = 0; i < groups.length; i++) {
    for (let j = i + 1; j < groups.length; j++) {
      const a = groups[i];
      const b = groups[j];
      if (rectsOverlap(bboxOf(a), bboxOf(b))) {
        if (!(contains(a, b) || contains(b, a))) err(`group partial overlap: ${a.label} vs ${b.label}`);
      }
    }
  }
  for (const g of groups) {
    for (const n of leaves) {
      if (rectsOverlap(bboxOf(g), bboxOf(n)) && !contains(g, n)) {
        err(`group ${g.label} partially overlaps leaf ${n.id}`);
      }
    }
  }

  // hierarchy unchanged? (innermost containing group)
  const gsrc = new CanvasGraph(src);
  const gout = new CanvasGraph(out);
  if (!mapsEqual(gsrc.parent, gout.parent)) err("group parent hierarchy changed");
  if (!mapsEqual(gsrc.nodeParent, gout.nodeParent)) err("leaf parent hierarchy changed");
  if (!arraysEqual(gsrc.topUnits, gout.topUnits)) err("top-level unit set changed");

  // direct children inside parent with margins
  let marginChecks = 0;
  for (const g of groups) {
    const gid = g.id;
    const direct = [
      ...(gout.leafChildren.get(gid) ?? []).map((i) => gout.byId.get(i) as CanvasNode),
      ...(gout.groupChildren.get(gid) ?? []).map((i) => gout.byId.get(i) as CanvasNode),
    ];
    if (direct.length === 0) warn(`group ${g.label} has no children`);
    for (const c of direct) {
      marginChecks++;
      const [tx1, ty1, tx2, ty2] = bboxOf(c);
      const [gx1, gy1, gx2, gy2] = bboxOf(g);
      if (tx1 < gx1 + opts.minSide || tx2 > gx2 - opts.minSide) {
        err(`child ${c.id} outside horizontal padding of group ${g.label}`);
      }
      if (ty1 < gy1 + opts.minTop) err(`child ${c.id} too close to top of group ${g.label}`);
      if (ty2 > gy2 - opts.minSide) err(`child ${c.id} too close to bottom of group ${g.label}`);
    }
  }

  // top-level bands: gap, common axis, non-overlap
  const topGroups = gout.topUnits
    .map((u) => gout.byId.get(u))
    .filter((g): g is CanvasNode => g !== undefined && g.type === "group");
  const topSorted = [...topGroups].sort((a, b) => a.y - b.y || a.x - b.x);
  for (let i = 0; i + 1 < topSorted.length; i++) {
    const a = topSorted[i];
    const b = topSorted[i + 1];
    const gap = b.y - (a.y + a.height);
    if (gap < opts.layerGap) {
      err(`top-level vertical gap ${gap} < ${opts.layerGap} between ${a.label} and ${b.label}`);
    }
  }
  for (let i = 0; i < topSorted.length; i++) {
    for (let j = i + 1; j < topSorted.length; j++) {
      if (rectsOverlap(bboxOf(topSorted[i]), bboxOf(topSorted[j]))) {
        err(`top-level groups overlap: ${topSorted[i].label} vs ${topSorted[j].label}`);
      }
    }
  }
  if (topSorted.length > 1) {
    const centersX = topSorted.map((g) => g.x + g.width / 2);
    if (Math.max(...centersX) - Math.min(...centersX) !== 0) {
      err(`top-level bands not centred on one axis: ${JSON.stringify(centersX)}`);
    }
  }
  if (on.length > 0) {
    const minx = Math.min(...on.map((n) => n.x));
    const miny = Math.min(...on.map((n) => n.y));
    if (minx !== 0 || miny !== 0) err(`canvas not normalised to 0,0 (min x=${minx}, min y=${miny})`);
  }

  // edges sides match geometry rule
  for (const e of oe) {
    const s = gout.byId.get(e.fromNode as string);
    const t = gout.byId.get(e.toNode as string);
    if (s === undefined || t === undefined) continue;
    const want = edgeSidesFor(s, t);
    if (e.fromSide !== want[0] || e.toSide !== want[1]) {
      err(`edge ${e.id} sides ${e.fromSide},${e.toSide} != ${want.join(",")}`);
    }
  }

  // lightweight box-size warnings (unnecessarily large groups)
  for (const g of groups) {
    const gid = g.id;
    const direct = [
      ...(gout.leafChildren.get(gid) ?? []).map((i) => gout.byId.get(i) as CanvasNode),
      ...(gout.groupChildren.get(gid) ?? []).map((i) => gout.byId.get(i) as CanvasNode),
    ];
    if (direct.length === 0) continue;
    const right = Math.max(...direct.map((c) => c.x + c.width));
    const bottom = Math.max(...direct.map((c) => c.y + c.height));
    const slackR = g.x + g.width - right;
    const slackB = g.y + g.height - bottom;
    if (slackR > opts.padding + 3 * opts.snap) warn(`group ${g.label} right slack large: ${slackR}`);
    if (slackB > opts.padding + 3 * opts.snap) warn(`group ${g.label} bottom slack large: ${slackB}`);
  }

  return {
    errors,
    warnings,
    nodes: on.length,
    groups: groups.length,
    leaves: leaves.length,
    edges: oe.length,
    marginChecks,
  };
}

export function validateLayout(src: CanvasDocument, out: CanvasDocument, options: LayoutOptions = {}): ValidationReport {
  return validateWithOptions(src, out, resolveOptions(options));
}

// --------------------------------------------------------------------------- //
// public API
// --------------------------------------------------------------------------- //
function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export function assertCanvasDocument(data: unknown, label = "input"): asserts data is CanvasDocument {
  if (!isRecord(data)) throw new Error(`${label} is not a JSON object`);
  if (!Array.isArray(data.nodes)) {
    throw new Error(`${label} is not a JSON Canvas document (missing nodes list)`);
  }
  if (data.edges !== undefined && !Array.isArray(data.edges)) {
    throw new Error(`${label} edges is not an array`);
  }
  const seen = new Set<string>();
  for (const raw of data.nodes as unknown[]) {
    if (!isRecord(raw)) throw new Error(`${label} contains a node that is not an object`);
    if (typeof raw.id !== "string" || raw.id.length === 0) {
      throw new Error(`${label} contains a node without a string id`);
    }
    if (seen.has(raw.id)) throw new Error(`${label} contains duplicate node id: ${raw.id}`);
    seen.add(raw.id);
    for (const k of ["x", "y", "width", "height"] as const) {
      if (typeof raw[k] !== "number" || !Number.isFinite(raw[k])) {
        throw new Error(`node ${raw.id} has invalid ${k}`);
      }
    }
  }
  for (const raw of (data.edges as unknown[] | undefined) ?? []) {
    if (!isRecord(raw)) throw new Error(`${label} contains an edge that is not an object`);
    if (raw.fromNode !== undefined && typeof raw.fromNode !== "string") {
      throw new Error(`${label} contains an edge with non-string fromNode`);
    }
    if (raw.toNode !== undefined && typeof raw.toNode !== "string") {
      throw new Error(`${label} contains an edge with non-string toNode`);
    }
  }
}

/**
 * Lay out a JSON Canvas document. Returns a new document (deep copy) with only
 * geometry and edge sides changed. Throws on invalid input or if the result
 * fails validation.
 */
export function layoutCanvas(data: unknown, options: LayoutOptions = {}): CanvasDocument {
  assertCanvasDocument(data);
  const opts = resolveOptions(options);
  if ((data.nodes ?? []).length === 0) return cloneJson(data);
  const out = autolayoutDocument(data, opts);
  const report = validateWithOptions(data, out, opts);
  if (report.errors.length > 0) {
    throw new Error(`Layout validation failed: ${report.errors.join("; ")}`);
  }
  return out;
}

/** Serialize a canvas the same way the reference tooling does (2-space JSON + newline). */
export function serializeCanvas(doc: CanvasDocument): string {
  return JSON.stringify(doc, null, 2) + "\n";
}
