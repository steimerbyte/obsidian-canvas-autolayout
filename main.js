"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/main.ts
var main_exports = {};
__export(main_exports, {
  CanvasAutoLayoutSettingTab: () => CanvasAutoLayoutSettingTab,
  default: () => CanvasAutoLayoutPlugin,
  sanitizeSettings: () => sanitizeSettings
});
module.exports = __toCommonJS(main_exports);
var import_obsidian = require("obsidian");

// src/layout.ts
var DEFAULT_LAYOUT_OPTIONS = Object.freeze({
  targetAspect: 5,
  snap: 20,
  gap: 40,
  layerGap: 120,
  padding: 40,
  topPad: 70,
  preserveBandOrder: false
});
var LOOSE = "__loose__";
function cloneJson(value) {
  return JSON.parse(JSON.stringify(value));
}
function jsonEqual(a, b) {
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
    const ao = a;
    const bo = b;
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
function sameKeySet(a, b) {
  const ak = Object.keys(a);
  const bk = Object.keys(b);
  if (ak.length !== bk.length) return false;
  for (const k of ak) {
    if (!Object.prototype.hasOwnProperty.call(b, k)) return false;
  }
  return true;
}
function cmpNumTuple(a, b) {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    if (a[i] < b[i]) return -1;
    if (a[i] > b[i]) return 1;
  }
  return a.length - b.length;
}
function cmpStr(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}
function sum(values) {
  let total = 0;
  for (const v of values) total += v;
  return total;
}
function pushTo(map, key, value) {
  const arr = map.get(key);
  if (arr) arr.push(value);
  else map.set(key, [value]);
}
function snapUp(v, s) {
  return Math.ceil(v / s - 1e-9) * s + 0;
}
function snapFloor(v, s) {
  return Math.floor(v / s + 1e-9) * s + 0;
}
function bboxOf(n) {
  return [n.x, n.y, n.x + n.width, n.y + n.height];
}
function contains(g, n, m = 0) {
  const [gx1, gy1, gx2, gy2] = bboxOf(g);
  const [x1, y1, x2, y2] = bboxOf(n);
  return gx1 + m <= x1 && gy1 + m <= y1 && x2 <= gx2 - m && y2 <= gy2 - m;
}
function rectsOverlap(a, b) {
  const [ax1, ay1, ax2, ay2] = a;
  const [bx1, by1, bx2, by2] = b;
  return !(ax2 <= bx1 || bx2 <= ax1 || ay2 <= by1 || by2 <= ay1);
}
function round9(x) {
  return Math.round(x * 1e9) / 1e9;
}
function pyRoundInt(x) {
  const f = Math.floor(x);
  const diff = x - f;
  if (diff > 0.5) return f + 1;
  if (diff < 0.5) return f;
  return f % 2 === 0 ? f : f + 1;
}
function validateOptions(options) {
  var _a, _b, _c, _d, _e, _f, _g;
  const errors = [];
  const checkInt = (name, value, min) => {
    if (typeof value !== "number" || !Number.isInteger(value) || value < min) {
      errors.push(`${name} must be an integer >= ${min}`);
    }
  };
  checkInt("snap", (_a = options.snap) != null ? _a : DEFAULT_LAYOUT_OPTIONS.snap, 1);
  checkInt("gap", (_b = options.gap) != null ? _b : DEFAULT_LAYOUT_OPTIONS.gap, 0);
  checkInt("layerGap", (_c = options.layerGap) != null ? _c : DEFAULT_LAYOUT_OPTIONS.layerGap, 0);
  checkInt("padding", (_d = options.padding) != null ? _d : DEFAULT_LAYOUT_OPTIONS.padding, 0);
  checkInt("topPad", (_e = options.topPad) != null ? _e : DEFAULT_LAYOUT_OPTIONS.topPad, 0);
  const aspect = (_f = options.targetAspect) != null ? _f : DEFAULT_LAYOUT_OPTIONS.targetAspect;
  if (typeof aspect !== "number" || !Number.isFinite(aspect) || aspect <= 0) {
    errors.push("targetAspect must be a number > 0");
  }
  const preserve = (_g = options.preserveBandOrder) != null ? _g : DEFAULT_LAYOUT_OPTIONS.preserveBandOrder;
  if (typeof preserve !== "boolean") errors.push("preserveBandOrder must be a boolean");
  return errors;
}
function resolveOptions(options = {}) {
  var _a, _b, _c, _d, _e, _f, _g;
  const errors = validateOptions(options);
  if (errors.length > 0) throw new Error(`Invalid layout options: ${errors.join("; ")}`);
  const snap = (_a = options.snap) != null ? _a : DEFAULT_LAYOUT_OPTIONS.snap;
  const padding = snapUp((_b = options.padding) != null ? _b : DEFAULT_LAYOUT_OPTIONS.padding, snap);
  const topPad = snapUp((_c = options.topPad) != null ? _c : DEFAULT_LAYOUT_OPTIONS.topPad, snap);
  return {
    snap,
    gap: snapUp((_d = options.gap) != null ? _d : DEFAULT_LAYOUT_OPTIONS.gap, snap),
    layerGap: snapUp((_e = options.layerGap) != null ? _e : DEFAULT_LAYOUT_OPTIONS.layerGap, snap),
    padding,
    topPad,
    targetAspect: (_f = options.targetAspect) != null ? _f : DEFAULT_LAYOUT_OPTIONS.targetAspect,
    preserveBandOrder: (_g = options.preserveBandOrder) != null ? _g : DEFAULT_LAYOUT_OPTIONS.preserveBandOrder,
    minSide: Math.min(30, padding),
    minTop: Math.min(60, topPad)
  };
}
var CanvasGraph = class {
  constructor(doc) {
    this.parent = /* @__PURE__ */ new Map();
    this.nodeParent = /* @__PURE__ */ new Map();
    this.leafChildren = /* @__PURE__ */ new Map();
    this.groupChildren = /* @__PURE__ */ new Map();
    this.orphans = [];
    this.unitOf = /* @__PURE__ */ new Map();
    var _a, _b, _c, _d;
    this.nodes = (_a = doc.nodes) != null ? _a : [];
    this.edges = (_b = doc.edges) != null ? _b : [];
    this.byId = new Map(this.nodes.map((n) => [n.id, n]));
    this.index = new Map(this.nodes.map((n, i) => [n.id, i]));
    this.groups = this.nodes.filter((n) => n.type === "group");
    this.leaves = this.nodes.filter((n) => n.type !== "group");
    for (const g of this.groups) {
      const cands = this.groups.filter((h) => h !== g && contains(h, g));
      this.parent.set(g.id, cands.length > 0 ? this.innermost(cands) : null);
    }
    for (const n of this.leaves) {
      const cands = this.groups.filter((g) => contains(g, n));
      this.nodeParent.set(n.id, cands.length > 0 ? this.innermost(cands) : null);
    }
    for (const n of this.leaves) {
      const p = (_c = this.nodeParent.get(n.id)) != null ? _c : null;
      if (p === null) this.orphans.push(n.id);
      else pushTo(this.leafChildren, p, n.id);
    }
    for (const g of this.groups) {
      const p = (_d = this.parent.get(g.id)) != null ? _d : null;
      if (p !== null) pushTo(this.groupChildren, p, g.id);
    }
    this.hasLoose = this.orphans.length > 0;
    this.topUnits = this.groups.filter((g) => {
      var _a2;
      return ((_a2 = this.parent.get(g.id)) != null ? _a2 : null) === null;
    }).map((g) => g.id);
    if (this.hasLoose) this.topUnits.push(LOOSE);
    for (const n of this.nodes) this.unitOf.set(n.id, this.unit(n.id));
  }
  innermost(cands) {
    var _a, _b;
    let best = cands[0];
    let bestArea = best.width * best.height;
    let bestIndex = (_a = this.index.get(best.id)) != null ? _a : 0;
    for (let i = 1; i < cands.length; i++) {
      const c = cands[i];
      const area = c.width * c.height;
      const idx = (_b = this.index.get(c.id)) != null ? _b : 0;
      if (area < bestArea || area === bestArea && idx < bestIndex) {
        best = c;
        bestArea = area;
        bestIndex = idx;
      }
    }
    return best.id;
  }
  unit(nid) {
    const n = this.byId.get(nid);
    let cur;
    if (n !== void 0 && n.type === "group") {
      cur = nid;
    } else {
      const p = this.nodeParent.get(nid);
      if (p === void 0 || p === null) return LOOSE;
      cur = p;
    }
    while (true) {
      const up = this.parent.get(cur);
      if (up === void 0 || up === null) break;
      cur = up;
    }
    return cur;
  }
  readingKey(nid) {
    var _a;
    const n = this.byId.get(nid);
    if (n !== void 0) {
      return [n.y, n.x, (_a = this.index.get(nid)) != null ? _a : 0];
    }
    let best = null;
    for (const o of this.orphans) {
      const key = this.readingKey(o);
      if (best === null || cmpNumTuple(key, best) < 0) best = key;
    }
    return best != null ? best : [0, 0, 0];
  }
};
function sortByReading(graph, ids) {
  return [...ids].sort((a, b) => cmpNumTuple(graph.readingKey(a), graph.readingKey(b)));
}
function initialState(graph) {
  var _a, _b;
  const top = sortByReading(graph, graph.topUnits);
  const leaf = /* @__PURE__ */ new Map();
  const sub = /* @__PURE__ */ new Map();
  for (const g of graph.groups) {
    leaf.set(g.id, sortByReading(graph, (_a = graph.leafChildren.get(g.id)) != null ? _a : []));
    sub.set(g.id, sortByReading(graph, (_b = graph.groupChildren.get(g.id)) != null ? _b : []));
  }
  leaf.set(LOOSE, graph.hasLoose ? sortByReading(graph, graph.orphans) : []);
  return { top, leaf, sub };
}
function stateKey(state) {
  const leaf = [...state.leaf.entries()].sort((a, b) => cmpStr(a[0], b[0]));
  const sub = [...state.sub.entries()].sort((a, b) => cmpStr(a[0], b[0]));
  return JSON.stringify([state.top, leaf, sub]);
}
function layoutGrid(items, cols, gap, snap) {
  const rows = [];
  for (let i = 0; i < items.length; i += cols) rows.push(items.slice(i, i + cols));
  if (rows.length === 0) return { positions: [], w: 0, h: 0 };
  const infos = [];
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
  const positions = [];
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
function chooseGrid(items, opts, extraW = 0, extraH = 0, hasExtra = false, padding, topPad) {
  if (items.length === 0) return { positions: [], w: 0, h: 0 };
  const pad = padding != null ? padding : opts.padding;
  const tpad = topPad != null ? topPad : opts.topPad;
  let best = null;
  for (let cols = 1; cols <= items.length; cols++) {
    const res = layoutGrid(items, cols, opts.gap, opts.snap);
    const contentW = Math.max(res.w, extraW);
    const contentH = res.h + (hasExtra ? opts.gap : 0) + extraH;
    const tw = Math.max(contentW + 2 * pad, opts.snap);
    const th = Math.max(tpad + contentH + pad, opts.snap);
    const aspect = tw / th;
    const score = aspect > 0 ? Math.abs(Math.log(aspect / opts.targetAspect)) : Infinity;
    const key = [round9(score), cols];
    if (best === null || cmpNumTuple(key, best.key) < 0) best = { key, res };
  }
  return best.res;
}
function packMosaic(blocks, gap, snap, targetAspect) {
  if (blocks.length === 0) return { positions: [], w: 0, h: 0 };
  const widths = blocks.map((b2) => b2.w);
  const heights = blocks.map((b2) => b2.h);
  const cands = /* @__PURE__ */ new Set();
  for (let i = 0; i < blocks.length; i++) {
    let s = 0;
    for (let j = i; j < blocks.length; j++) {
      s += widths[j] + (j > i ? gap : 0);
      cands.add(s);
    }
  }
  let best = null;
  for (const cap of [...cands].sort((a, b2) => a - b2)) {
    const rows = [];
    let cur = [];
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
    const key = [round9(score), outW, cap];
    if (best === null || cmpNumTuple(key, best.key) < 0) best = { key, rows, rws, rhs, outW, outH };
  }
  const b = best;
  const positions = [];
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
function buildBlock(key, graph, state, opts, isTop) {
  var _a, _b;
  const n = graph.byId.get(key);
  const isGroup = n !== void 0 && n.type === "group";
  const pad = isGroup ? opts.padding : 0;
  const tpad = isGroup ? opts.topPad : 0;
  const leafIds = [...(_a = state.leaf.get(key)) != null ? _a : []];
  const items = leafIds.map((nid) => {
    const leaf = graph.byId.get(nid);
    return [nid, leaf.width, leaf.height];
  });
  const childBlocks = isGroup ? ((_b = state.sub.get(key)) != null ? _b : []).map((cid) => buildBlock(cid, graph, state, opts, false)) : [];
  const mosaic = packMosaic(childBlocks, opts.gap, opts.snap, opts.targetAspect);
  const hasSubs = childBlocks.length > 0;
  const direct = items.length > 0 ? chooseGrid(items, opts, mosaic.w, mosaic.h, hasSubs, pad, tpad) : { positions: [], w: 0, h: 0 };
  const both = items.length > 0 && hasSubs;
  const contentW = Math.max(direct.w, mosaic.w);
  const contentH = direct.h + (both ? opts.gap : 0) + mosaic.h;
  let w = snapUp(contentW + 2 * pad, opts.snap);
  if (isTop) {
    w = snapUp(w, 2 * opts.snap);
  }
  const h = snapUp(tpad + contentH + pad, opts.snap);
  const block = { key, w, h, leaves: [], subs: [] };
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
function centersFromPositions(graph, positions) {
  const centers = /* @__PURE__ */ new Map();
  for (const [nid, [x, y, w, h]] of positions) {
    const n = graph.byId.get(nid);
    const ww = w !== null ? w : n ? n.width : 0;
    const hh = h !== null ? h : n ? n.height : 0;
    centers.set(nid, [x + ww / 2, y + hh / 2]);
  }
  return centers;
}
function layoutFromState(graph, state, opts) {
  const blocks = /* @__PURE__ */ new Map();
  for (const u of state.top) blocks.set(u, buildBlock(u, graph, state, opts, true));
  const order = state.top.filter((u) => blocks.has(u));
  if (order.length === 0) return [/* @__PURE__ */ new Map(), /* @__PURE__ */ new Map()];
  let canvasW = 0;
  for (const u of order) canvasW = Math.max(canvasW, blocks.get(u).w);
  const positions = /* @__PURE__ */ new Map();
  const place = (b, ax, ay) => {
    const n = graph.byId.get(b.key);
    if (n !== void 0 && n.type === "group") positions.set(b.key, [ax, ay, b.w, b.h]);
    for (const [nid, rx, ry] of b.leaves) positions.set(nid, [ax + rx, ay + ry, null, null]);
    for (const [sb, ox, oy] of b.subs) place(sb, ax + ox, ay + oy);
  };
  let y = 0;
  for (const u of order) {
    const b = blocks.get(u);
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
function addWeight(weights, a, b) {
  var _a;
  let inner = weights.get(a);
  if (!inner) {
    inner = /* @__PURE__ */ new Map();
    weights.set(a, inner);
  }
  inner.set(b, ((_a = inner.get(b)) != null ? _a : 0) + 1);
}
function bandWeights(graph, topUnits) {
  const weights = /* @__PURE__ */ new Map();
  const topSet = new Set(topUnits);
  for (const e of graph.edges) {
    const a = e.fromNode !== void 0 ? graph.unitOf.get(e.fromNode) : void 0;
    const b = e.toNode !== void 0 ? graph.unitOf.get(e.toNode) : void 0;
    if (a && b && a !== b && topSet.has(a) && topSet.has(b)) addWeight(weights, a, b);
  }
  return weights;
}
function nextPermutation(a) {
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
function netFlow(weights, u, remaining) {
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
function optimizeBandOrder(order, weights, preserve) {
  if (preserve || order.length <= 1 || weights.size === 0) return [...order];
  const n = order.length;
  if (n <= 8) {
    const baseIndex = new Map(order.map((u, i) => [u, i]));
    const idx = order.map((_, i) => i);
    let best = null;
    while (true) {
      const perm = idx.map((i) => order[i]);
      const pos = /* @__PURE__ */ new Map();
      for (let i = 0; i < n; i++) pos.set(perm[i], i);
      let score = 0;
      for (const [a, inner] of weights) {
        const pa = pos.get(a);
        if (pa === void 0) continue;
        for (const [b, w] of inner) {
          const pb = pos.get(b);
          if (pb !== void 0 && pa < pb) score += w;
        }
      }
      let inversions = 0;
      for (let i = 0; i < n; i++) {
        for (let j = i + 1; j < n; j++) {
          if (pos.get(order[i]) > pos.get(order[j])) inversions++;
        }
      }
      const key = [score, -inversions];
      for (const u of perm) key.push(baseIndex.get(u));
      if (best === null || cmpNumTuple(key, best.key) > 0) best = { key, perm };
      if (!nextPermutation(idx)) break;
    }
    return [...best.perm];
  }
  const remaining = [...order];
  const result = [];
  while (remaining.length > 0) {
    let pick = remaining[0];
    let bestKey = [netFlow(weights, pick, remaining), -order.indexOf(pick)];
    for (let i = 1; i < remaining.length; i++) {
      const u = remaining[i];
      const key = [netFlow(weights, u, remaining), -order.indexOf(u)];
      if (key[0] > bestKey[0] || key[0] === bestKey[0] && key[1] > bestKey[1]) {
        pick = u;
        bestKey = key;
      }
    }
    result.push(pick);
    remaining.splice(remaining.indexOf(pick), 1);
  }
  return result;
}
function deriveNextState(graph, state, centers, opts) {
  var _a, _b, _c;
  let top = [...state.top];
  if (!opts.preserveBandOrder) {
    top = optimizeBandOrder(top, bandWeights(graph, top), opts.preserveBandOrder);
  }
  const adj = /* @__PURE__ */ new Map();
  for (const e of graph.edges) {
    const u = e.fromNode;
    const v = e.toNode;
    if (graph.byId.has(u) && graph.byId.has(v) && u !== v) {
      pushTo(adj, u, v);
      pushTo(adj, v, u);
    }
  }
  const newLeaf = /* @__PURE__ */ new Map();
  for (const [key, ids] of state.leaf) {
    if (ids.length <= 1) {
      newLeaf.set(key, [...ids]);
      continue;
    }
    const scored = [];
    for (let idx = 0; idx < ids.length; idx++) {
      const nid = ids[idx];
      let num = 0;
      let den = 0;
      for (const nb of (_a = adj.get(nid)) != null ? _a : []) {
        const weight = graph.nodeParent.get(nb) === key ? 0.35 : 1;
        const cx = ((_b = centers.get(nb)) != null ? _b : [0, 0])[0];
        num += weight * cx;
        den += weight;
      }
      const bval = den > 0 ? num / den : ((_c = centers.get(nid)) != null ? _c : [0, 0])[0];
      scored.push([bval, idx, nid]);
    }
    scored.sort((a, b) => a[0] !== b[0] ? a[0] - b[0] : a[1] - b[1]);
    newLeaf.set(key, scored.map((t) => t[2]));
  }
  const newSub = /* @__PURE__ */ new Map();
  for (const [k, v] of state.sub) newSub.set(k, [...v]);
  return { top, leaf: newLeaf, sub: newSub };
}
function orient(a, b, c) {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}
function properIntersect(p1, p2, p3, p4) {
  const o1 = orient(p1, p2, p3);
  const o2 = orient(p1, p2, p4);
  const o3 = orient(p3, p4, p1);
  const o4 = orient(p3, p4, p2);
  if (o1 === 0 || o2 === 0 || o3 === 0 || o4 === 0) return false;
  return o1 > 0 !== o2 > 0 && o3 > 0 !== o4 > 0;
}
function countCrossings(segs) {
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
function topologyCost(graph, positions, centers) {
  var _a, _b;
  const unitY = /* @__PURE__ */ new Map();
  for (const u of graph.topUnits) {
    const n = graph.byId.get(u);
    if (n !== void 0 && n.type === "group" && positions.has(u)) {
      unitY.set(u, positions.get(u)[1]);
    } else {
      const ys = [];
      for (const o of graph.orphans) {
        const p = positions.get(o);
        if (p !== void 0) ys.push(p[1]);
      }
      unitY.set(u, ys.length > 0 ? Math.min(...ys) : 0);
    }
  }
  let backward = 0;
  const segs = [];
  let dxSum = 0;
  for (const e of graph.edges) {
    const u = e.fromNode;
    const v = e.toNode;
    const cu = centers.get(u);
    const cv = centers.get(v);
    if (cu === void 0 || cv === void 0) continue;
    dxSum += Math.abs(cu[0] - cv[0]);
    if (u === v) continue;
    segs.push({ u, v, p1: cu, p2: cv });
    const a = graph.unitOf.get(u);
    const b = graph.unitOf.get(v);
    if (a && b && a !== b && ((_a = unitY.get(a)) != null ? _a : 0) > ((_b = unitY.get(b)) != null ? _b : 0)) backward++;
  }
  return [backward, countCrossings(segs), pyRoundInt(dxSum)];
}
function solveGrouped(graph, opts) {
  const state = initialState(graph);
  if (!opts.preserveBandOrder) {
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
    return positions;
  }
  return positions;
}
function flatRanks(ids, graph, orderIndex) {
  var _a, _b, _c, _d, _e, _f, _g, _h;
  const idset = new Set(ids);
  const adj = /* @__PURE__ */ new Map();
  const indeg = /* @__PURE__ */ new Map();
  for (const i of ids) indeg.set(i, 0);
  for (const e of graph.edges) {
    const u = e.fromNode;
    const v = e.toNode;
    if (idset.has(u) && idset.has(v) && u !== v) {
      pushTo(adj, u, v);
      indeg.set(v, ((_a = indeg.get(v)) != null ? _a : 0) + 1);
    }
  }
  const remaining = new Set(ids);
  const seq = [];
  while (remaining.size > 0) {
    const zeros = [...remaining].filter((i) => indeg.get(i) === 0);
    const pool = zeros.length > 0 ? zeros : [...remaining];
    let pick = pool[0];
    let pickKey = (_b = orderIndex.get(pick)) != null ? _b : 0;
    for (let k = 1; k < pool.length; k++) {
      const key = (_c = orderIndex.get(pool[k])) != null ? _c : 0;
      if (key < pickKey) {
        pick = pool[k];
        pickKey = key;
      }
    }
    seq.push(pick);
    remaining.delete(pick);
    for (const v of (_d = adj.get(pick)) != null ? _d : []) {
      if (remaining.has(v)) indeg.set(v, ((_e = indeg.get(v)) != null ? _e : 0) - 1);
    }
  }
  const seqPos = new Map(seq.map((nid, i) => [nid, i]));
  const rank = /* @__PURE__ */ new Map();
  for (const i of ids) rank.set(i, 0);
  for (const u of seq) {
    for (const v of (_f = adj.get(u)) != null ? _f : []) {
      if (seqPos.get(u) < seqPos.get(v)) {
        rank.set(v, Math.max((_g = rank.get(v)) != null ? _g : 0, ((_h = rank.get(u)) != null ? _h : 0) + 1));
      }
    }
  }
  return rank;
}
function layoutFlatState(graph, state, opts) {
  var _a;
  const ids = [...state.order];
  const orderIndex = new Map(ids.map((nid, i) => [nid, i]));
  const ranks = flatRanks(ids, graph, orderIndex);
  const rows = /* @__PURE__ */ new Map();
  for (const nid of ids) pushTo(rows, (_a = ranks.get(nid)) != null ? _a : 0, nid);
  const rowKeys = [...rows.keys()].sort((a, b) => a - b);
  const rowData = [];
  let canvasW = 0;
  for (const r of rowKeys) {
    const row = rows.get(r);
    const slotWs = row.map((nid) => snapUp(graph.byId.get(nid).width, opts.snap));
    const slotHs = row.map((nid) => snapUp(graph.byId.get(nid).height, opts.snap));
    const rowW = sum(slotWs) + opts.gap * (row.length - 1);
    const rowH = Math.max(...slotHs);
    rowData.push({ row, slotWs, rowW, rowH });
    canvasW = Math.max(canvasW, rowW);
  }
  canvasW = canvasW ? snapUp(canvasW, 2 * opts.snap) : 0;
  const positions = /* @__PURE__ */ new Map();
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
function solveFlat(graph, opts) {
  var _a, _b;
  const ids = graph.leaves.map((n) => n.id);
  let state = { order: sortByReading(graph, ids) };
  const adj = /* @__PURE__ */ new Map();
  for (const e of graph.edges) {
    const u = e.fromNode;
    const v = e.toNode;
    if (graph.byId.has(u) && graph.byId.has(v) && u !== v) {
      pushTo(adj, u, v);
      pushTo(adj, v, u);
    }
  }
  for (let iter = 0; iter < 64; iter++) {
    const [positions, centers, rows] = layoutFlatState(graph, state, opts);
    const newOrder = [];
    for (const r of [...rows.keys()].sort((a, b) => a - b)) {
      const row = rows.get(r);
      const scored = [];
      for (let idx = 0; idx < row.length; idx++) {
        const nid = row[idx];
        const xs = ((_a = adj.get(nid)) != null ? _a : []).map((nb) => {
          var _a2;
          return ((_a2 = centers.get(nb)) != null ? _a2 : [0, 0])[0];
        });
        const bval = xs.length > 0 ? sum(xs) / xs.length : ((_b = centers.get(nid)) != null ? _b : [0, 0])[0];
        scored.push([bval, idx, nid]);
      }
      scored.sort((a, b) => a[0] !== b[0] ? a[0] - b[0] : a[1] - b[1]);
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
function edgeSidesFor(s, t) {
  const overlap = Math.min(s.y + s.height, t.y + t.height) - Math.max(s.y, t.y);
  if (overlap > 0) {
    if (s.x + s.width / 2 < t.x + t.width / 2) return ["right", "left"];
    return ["left", "right"];
  }
  if (s.y + s.height / 2 < t.y + t.height / 2) return ["bottom", "top"];
  return ["top", "bottom"];
}
function autolayoutDocument(doc, opts) {
  var _a, _b, _c, _d, _e, _f;
  const graph = new CanvasGraph(doc);
  const positions = graph.groups.length === 0 ? solveFlat(graph, opts) : solveGrouped(graph, opts);
  const out = cloneJson(doc);
  const by = /* @__PURE__ */ new Map();
  for (const n of (_a = out.nodes) != null ? _a : []) by.set(n.id, n);
  for (const n of (_b = out.nodes) != null ? _b : []) {
    const p = positions.get(n.id);
    if (p === void 0) continue;
    const [x, y, w, h] = p;
    n.x = Math.trunc(x);
    n.y = Math.trunc(y);
    if (n.type === "group" && w !== null && h !== null) {
      n.width = Math.trunc(w);
      n.height = Math.trunc(h);
    }
  }
  if (((_c = out.nodes) != null ? _c : []).length > 0) {
    let minx = Infinity;
    let miny = Infinity;
    for (const n of (_d = out.nodes) != null ? _d : []) {
      if (n.x < minx) minx = n.x;
      if (n.y < miny) miny = n.y;
    }
    if (minx !== 0 || miny !== 0) {
      for (const n of (_e = out.nodes) != null ? _e : []) {
        n.x -= minx;
        n.y -= miny;
      }
    }
  }
  for (const e of (_f = out.edges) != null ? _f : []) {
    const s = by.get(e.fromNode);
    const t = by.get(e.toNode);
    if (s === void 0 || t === void 0) continue;
    const [fromSide, toSide] = edgeSidesFor(s, t);
    e.fromSide = fromSide;
    e.toSide = toSide;
  }
  return out;
}
function sameIdOrder(a, b) {
  var _a, _b;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (((_a = a[i].id) != null ? _a : null) !== ((_b = b[i].id) != null ? _b : null)) return false;
  }
  return true;
}
function mapsEqual(a, b) {
  var _a;
  if (a.size !== b.size) return false;
  for (const [k, v] of a) {
    if (!b.has(k)) return false;
    if (((_a = b.get(k)) != null ? _a : null) !== (v != null ? v : null)) return false;
  }
  return true;
}
function arraysEqual(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
function validateWithOptions(src, out, opts) {
  var _a, _b, _c, _d, _e, _f, _g, _h;
  const errors = [];
  const warnings = [];
  const err = (m) => {
    errors.push(m);
  };
  const warn = (m) => {
    warnings.push(m);
  };
  if (!sameKeySet(src, out)) err("top-level key set changed");
  const sn = (_a = src.nodes) != null ? _a : [];
  const on = (_b = out.nodes) != null ? _b : [];
  const se = (_c = src.edges) != null ? _c : [];
  const oe = (_d = out.edges) != null ? _d : [];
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
    if (!idset.has(e.fromNode)) err(`edge ${e.id} invalid fromNode ${e.fromNode}`);
    if (!idset.has(e.toNode)) err(`edge ${e.id} invalid toNode ${e.toNode}`);
  }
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
  for (const n of on) {
    const keys = n.type === "group" ? ["x", "y", "width", "height"] : ["x", "y"];
    for (const k of keys) {
      const v = n[k];
      if (typeof v !== "number" || !Number.isFinite(v) || Math.abs(v / opts.snap - Math.round(v / opts.snap)) > 1e-9) {
        err(`node ${n.id} ${k}=${v} not on snap grid ${opts.snap}`);
      }
    }
  }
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
  const gsrc = new CanvasGraph(src);
  const gout = new CanvasGraph(out);
  if (!mapsEqual(gsrc.parent, gout.parent)) err("group parent hierarchy changed");
  if (!mapsEqual(gsrc.nodeParent, gout.nodeParent)) err("leaf parent hierarchy changed");
  if (!arraysEqual(gsrc.topUnits, gout.topUnits)) err("top-level unit set changed");
  let marginChecks = 0;
  for (const g of groups) {
    const gid = g.id;
    const direct = [
      ...((_e = gout.leafChildren.get(gid)) != null ? _e : []).map((i) => gout.byId.get(i)),
      ...((_f = gout.groupChildren.get(gid)) != null ? _f : []).map((i) => gout.byId.get(i))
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
  const topGroups = gout.topUnits.map((u) => gout.byId.get(u)).filter((g) => g !== void 0 && g.type === "group");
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
  for (const e of oe) {
    const s = gout.byId.get(e.fromNode);
    const t = gout.byId.get(e.toNode);
    if (s === void 0 || t === void 0) continue;
    const want = edgeSidesFor(s, t);
    if (e.fromSide !== want[0] || e.toSide !== want[1]) {
      err(`edge ${e.id} sides ${e.fromSide},${e.toSide} != ${want.join(",")}`);
    }
  }
  for (const g of groups) {
    const gid = g.id;
    const direct = [
      ...((_g = gout.leafChildren.get(gid)) != null ? _g : []).map((i) => gout.byId.get(i)),
      ...((_h = gout.groupChildren.get(gid)) != null ? _h : []).map((i) => gout.byId.get(i))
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
    marginChecks
  };
}
function isRecord(v) {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
function assertCanvasDocument(data, label = "input") {
  var _a;
  if (!isRecord(data)) throw new Error(`${label} is not a JSON object`);
  if (!Array.isArray(data.nodes)) {
    throw new Error(`${label} is not a JSON Canvas document (missing nodes list)`);
  }
  if (data.edges !== void 0 && !Array.isArray(data.edges)) {
    throw new Error(`${label} edges is not an array`);
  }
  const seen = /* @__PURE__ */ new Set();
  for (const raw of data.nodes) {
    if (!isRecord(raw)) throw new Error(`${label} contains a node that is not an object`);
    if (typeof raw.id !== "string" || raw.id.length === 0) {
      throw new Error(`${label} contains a node without a string id`);
    }
    if (seen.has(raw.id)) throw new Error(`${label} contains duplicate node id: ${raw.id}`);
    seen.add(raw.id);
    for (const k of ["x", "y", "width", "height"]) {
      if (typeof raw[k] !== "number" || !Number.isFinite(raw[k])) {
        throw new Error(`node ${raw.id} has invalid ${k}`);
      }
    }
  }
  for (const raw of (_a = data.edges) != null ? _a : []) {
    if (!isRecord(raw)) throw new Error(`${label} contains an edge that is not an object`);
    if (raw.fromNode !== void 0 && typeof raw.fromNode !== "string") {
      throw new Error(`${label} contains an edge with non-string fromNode`);
    }
    if (raw.toNode !== void 0 && typeof raw.toNode !== "string") {
      throw new Error(`${label} contains an edge with non-string toNode`);
    }
  }
}
function layoutCanvas(data, options = {}) {
  var _a;
  assertCanvasDocument(data);
  const opts = resolveOptions(options);
  if (((_a = data.nodes) != null ? _a : []).length === 0) return cloneJson(data);
  const out = autolayoutDocument(data, opts);
  const report = validateWithOptions(data, out, opts);
  if (report.errors.length > 0) {
    throw new Error(`Layout validation failed: ${report.errors.join("; ")}`);
  }
  return out;
}

// src/apply.ts
function isCanvasView(view) {
  if (!view || typeof view !== "object") return false;
  const v = view;
  return typeof v.getViewType === "function" && v.getViewType() === "canvas" && typeof v.canvas === "object" && v.canvas !== null;
}
function getActiveCanvasView(app) {
  var _a, _b, _c;
  const ws = app.workspace;
  if (!ws) return null;
  const candidates = [(_b = (_a = ws.getMostRecentLeaf) == null ? void 0 : _a.call(ws)) == null ? void 0 : _b.view, (_c = ws.activeLeaf) == null ? void 0 : _c.view];
  for (const view of candidates) {
    if (isCanvasView(view)) return view;
  }
  return null;
}
function applyAutoLayout(view, options) {
  var _a, _b, _c, _d, _e, _f, _g, _h;
  const canvas = view.canvas;
  if (!canvas || typeof canvas !== "object") throw new Error("Open a canvas first");
  if (canvas.readonly === true) throw new Error("canvas is read-only");
  (_b = (_a = canvas.requestPushHistory) == null ? void 0 : _a.run) == null ? void 0 : _b.call(_a);
  let raw;
  if (typeof canvas.getData === "function") raw = canvas.getData();
  else if (typeof view.getViewData === "function") raw = JSON.parse(view.getViewData());
  else throw new Error("canvas data is not readable");
  if (typeof raw === "string") raw = JSON.parse(raw);
  if (!raw || typeof raw !== "object") throw new Error("canvas data is empty or invalid");
  const before = cloneJson(raw);
  const out = layoutCanvas(before, options);
  const nodes = (_c = out.nodes) != null ? _c : [];
  const edges = (_d = out.edges) != null ? _d : [];
  const groups = nodes.filter((n) => n.type === "group").length;
  const counts = { nodes: nodes.length, groups, edges: edges.length };
  if (jsonEqual(before, out)) {
    return {
      changed: false,
      ...counts,
      message: `Auto-layout: already up to date (${counts.nodes} nodes, ${counts.groups} groups, ${counts.edges} edges)`
    };
  }
  const history = canvas.history;
  if (history && Array.isArray(history.data) && typeof history.current === "number") {
    const current = history.data[history.current];
    if (current === void 0 || !jsonEqual(current, before)) {
      if (typeof canvas.pushHistory === "function") canvas.pushHistory(cloneJson(before));
      else {
        history.data.push(cloneJson(before));
        history.current = history.data.length - 1;
      }
    }
  }
  (_f = (_e = canvas.requestPushHistory) == null ? void 0 : _e.cancel) == null ? void 0 : _f.call(_e);
  if (typeof canvas.setData === "function") {
    canvas.setData(out);
  } else if (typeof view.setViewData === "function") {
    view.setViewData(JSON.stringify(out), false);
  } else {
    throw new Error("canvas cannot be updated (no setData/setViewData)");
  }
  (_g = canvas.requestFrame) == null ? void 0 : _g.call(canvas);
  (_h = view.requestSave) == null ? void 0 : _h.call(view);
  return {
    changed: true,
    ...counts,
    message: `Auto-layout applied: ${counts.nodes} nodes, ${counts.groups} groups, ${counts.edges} edges`
  };
}

// src/main.ts
var NUMERIC_KEYS = ["targetAspect", "snap", "gap", "layerGap", "padding", "topPad"];
function sanitizeSettings(raw) {
  const source = raw && typeof raw === "object" ? raw : {};
  const settings = { ...DEFAULT_LAYOUT_OPTIONS };
  for (const key of NUMERIC_KEYS) {
    const value = source[key];
    if (typeof value !== "number" || !Number.isFinite(value)) continue;
    const candidate = { ...settings, [key]: value };
    if (validateOptions(candidate).length === 0) settings[key] = value;
  }
  if (typeof source.preserveBandOrder === "boolean") {
    settings.preserveBandOrder = source.preserveBandOrder;
  }
  return settings;
}
var CanvasAutoLayoutPlugin = class extends import_obsidian.Plugin {
  constructor() {
    super(...arguments);
    this.settings = { ...DEFAULT_LAYOUT_OPTIONS };
  }
  async onload() {
    await this.loadSettings();
    this.addCommand({
      id: "auto-layout-canvas",
      name: "Auto-layout canvas",
      callback: () => this.runAutoLayout()
    });
    this.addSettingTab(new CanvasAutoLayoutSettingTab(this.app, this));
  }
  async loadSettings() {
    this.settings = sanitizeSettings(await this.loadData());
  }
  async saveSettings() {
    await this.saveData(this.settings);
  }
  async runAutoLayout() {
    const view = getActiveCanvasView(this.app);
    if (!view) {
      new import_obsidian.Notice("Open a canvas first");
      return;
    }
    try {
      const result = applyAutoLayout(view, this.settings);
      new import_obsidian.Notice(result.message);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      new import_obsidian.Notice(`Auto-layout failed: ${message}`);
    }
  }
};
var NUMERIC_SETTINGS = [
  {
    key: "targetAspect",
    name: "Target aspect ratio",
    description: "Preferred width-to-height ratio for grid columns and subgroup rows (default 5.0)."
  },
  {
    key: "snap",
    name: "Snap grid",
    description: "All positions and group sizes are rounded to multiples of this value (default 20)."
  },
  {
    key: "gap",
    name: "Gap",
    description: "Gap between cards and blocks inside groups (default 40); rounded up to the snap grid."
  },
  {
    key: "layerGap",
    name: "Layer gap",
    description: "Vertical gap between top-level bands (default 120); rounded up to the snap grid."
  },
  {
    key: "padding",
    name: "Padding",
    description: "Group padding on the left, right and bottom (default 40); rounded up to the snap grid."
  },
  {
    key: "topPad",
    name: "Top padding",
    description: "Space reserved for the group label above the content (default 70); rounded up to the snap grid."
  }
];
var CanvasAutoLayoutSettingTab = class extends import_obsidian.PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }
  display() {
    const { containerEl } = this;
    containerEl.empty();
    for (const spec of NUMERIC_SETTINGS) {
      new import_obsidian.Setting(containerEl).setName(spec.name).setDesc(spec.description).addText(
        (text) => text.setPlaceholder(String(DEFAULT_LAYOUT_OPTIONS[spec.key])).setValue(String(this.plugin.settings[spec.key])).onChange(async (value) => {
          const parsed = Number(value);
          if (value.trim() === "" || !Number.isFinite(parsed)) {
            new import_obsidian.Notice(`Invalid setting: ${spec.name} must be a number`);
            return;
          }
          await this.updateSetting(spec.key, parsed);
        })
      );
    }
    new import_obsidian.Setting(containerEl).setName("Preserve band order").setDesc("Keep the existing top-to-bottom order of top-level groups instead of optimising it from edge flow.").addToggle(
      (toggle) => toggle.setValue(this.plugin.settings.preserveBandOrder).onChange(async (value) => {
        await this.updateSetting("preserveBandOrder", value);
      })
    );
  }
  async updateSetting(key, value) {
    const candidate = { ...this.plugin.settings, [key]: value };
    const errors = validateOptions(candidate);
    if (errors.length > 0) {
      new import_obsidian.Notice(`Invalid setting: ${errors.join("; ")}`);
      return;
    }
    this.plugin.settings = candidate;
    await this.plugin.saveSettings();
  }
};
