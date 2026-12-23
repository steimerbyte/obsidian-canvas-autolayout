import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CanvasDocument,
  CanvasEdge,
  CanvasNode,
  DEFAULT_LAYOUT_OPTIONS,
  cloneJson,
  edgeSidesFor,
  jsonEqual,
  layoutCanvas,
  serializeCanvas,
  validateLayout,
} from "../src/layout";

type Extra = Record<string, unknown>;

function text(id: string, x: number, y: number, width: number, height: number, extra: Extra = {}): CanvasNode {
  return { id, type: "text", text: `Card ${id}`, x, y, width, height, ...extra };
}

function group(id: string, label: string, x: number, y: number, width: number, height: number, extra: Extra = {}): CanvasNode {
  return { id, type: "group", label, x, y, width, height, ...extra };
}

function edge(id: string, fromNode: string, toNode: string, extra: Extra = {}): CanvasEdge {
  return { id, fromNode, fromSide: "top", toNode, toSide: "bottom", ...extra };
}

function nodeById(doc: CanvasDocument, id: string): CanvasNode {
  const found = (doc.nodes ?? []).find((n) => n.id === id);
  assert.ok(found, `node ${id} exists`);
  return found;
}

function bbox(n: CanvasNode): [number, number, number, number] {
  return [n.x, n.y, n.x + n.width, n.y + n.height];
}

function isOnGrid(value: number, snap: number): boolean {
  return Math.abs(value / snap - Math.round(value / snap)) <= 1e-9;
}

function overlaps(a: CanvasNode, b: CanvasNode): boolean {
  const [ax1, ay1, ax2, ay2] = bbox(a);
  const [bx1, by1, bx2, by2] = bbox(b);
  return !(ax2 <= bx1 || bx2 <= ax1 || ay2 <= by1 || by2 <= ay1);
}

function stripGeometry(doc: CanvasDocument): CanvasDocument {
  const copy = cloneJson(doc) as unknown as {
    nodes?: Array<Record<string, unknown>>;
    edges?: Array<Record<string, unknown>>;
    [key: string]: unknown;
  };
  for (const n of copy.nodes ?? []) {
    delete n.x;
    delete n.y;
    if (n.type === "group") {
      delete n.width;
      delete n.height;
    }
  }
  for (const e of copy.edges ?? []) {
    delete e.fromSide;
    delete e.toSide;
  }
  return copy as unknown as CanvasDocument;
}

function assertContentPreserved(src: CanvasDocument, out: CanvasDocument): void {
  assert.deepEqual(stripGeometry(out), stripGeometry(src));
  assert.equal((out.nodes ?? []).length, (src.nodes ?? []).length);
  for (let i = 0; i < (src.nodes ?? []).length; i++) {
    assert.deepEqual(Object.keys((out.nodes ?? [])[i]), Object.keys((src.nodes ?? [])[i]));
  }
  for (let i = 0; i < (src.edges ?? []).length; i++) {
    assert.deepEqual(Object.keys((out.edges ?? [])[i]), Object.keys((src.edges ?? [])[i]));
  }
}

function assertNoErrors(src: CanvasDocument, out: CanvasDocument, options = {}): void {
  const report = validateLayout(src, out, options);
  assert.deepEqual(report.errors, []);
}

// --------------------------------------------------------------------------- //
// fixtures
// --------------------------------------------------------------------------- //
function nestedFixture(): CanvasDocument {
  return {
    nodes: [
      group("g-edge", "Edge", 0, 0, 1400, 400, { color: "2" }),
      text("e1", 40, 80, 240, 120, { color: "4" }),
      text("e2", 340, 80, 240, 120),
      text("e3", 640, 80, 240, 120),
      group("g-hosts", "Hosts", 0, 800, 2400, 1000, { color: "4" }),
      group("g-web", "Web Stack", 40, 880, 1100, 360),
      text("w1", 80, 960, 240, 120),
      text("w2", 380, 960, 240, 120),
      text("w3", 680, 960, 240, 120),
      group("g-data", "Data Stack", 1220, 880, 1100, 360),
      text("d1", 1260, 960, 240, 120),
      text("d2", 1560, 960, 240, 120),
      text("h1", 40, 1320, 240, 120),
      text("h2", 340, 1320, 240, 120),
      group("g-ops", "Ops", 0, 2000, 1400, 400),
      text("o1", 40, 2080, 240, 120),
      text("o2", 340, 2080, 240, 120),
      text("loose-1", 2800, 100, 240, 120, { custom: { keep: [1, 2, 3] } }),
    ],
    edges: [
      edge("e-a", "e1", "w1", { label: "traffic", color: "6" }),
      edge("e-b", "e2", "d1"),
      edge("e-c", "w2", "h1"),
      edge("e-d", "h1", "o1"),
      edge("e-e", "d2", "o2", { fromEnd: "arrow", toEnd: "none" }),
    ],
    extraTopLevel: { keep: true },
  };
}

function bandOrderFixture(): CanvasDocument {
  return {
    nodes: [
      group("g-alpha", "Alpha", 0, 0, 800, 300),
      text("a1", 40, 80, 240, 120),
      group("g-beta", "Beta", 0, 500, 800, 300),
      text("b1", 40, 580, 240, 120),
      group("g-gamma", "Gamma", 0, 1000, 800, 300),
      text("c1", 40, 1080, 240, 120),
    ],
    edges: [
      edge("e1", "c1", "a1"),
      edge("e2", "c1", "a1"),
      edge("e3", "b1", "a1"),
    ],
  };
}

function mosaicFixture(): CanvasDocument {
  return {
    nodes: [
      group("g-docker", "Docker & Services", 0, 0, 1500, 900),
      group("sg-web", "Web Stack", 40, 80, 600, 300),
      text("sw1", 80, 160, 240, 120),
      text("sw2", 380, 160, 240, 120),
      group("sg-data", "Data Stack", 680, 80, 600, 300),
      text("sd1", 720, 160, 240, 120),
      text("sd2", 1020, 160, 240, 120),
      group("sg-jobs", "Workers", 40, 420, 600, 300),
      text("sj1", 80, 500, 240, 120),
      text("sj2", 380, 500, 240, 120),
    ],
    edges: [
      edge("e1", "sw1", "sd1"),
      edge("e2", "sd1", "sj1"),
    ],
  };
}

function flatFixture(): CanvasDocument {
  return {
    nodes: [
      text("f1", 0, 0, 240, 120),
      text("f2", 500, 300, 240, 120),
      text("f3", 900, 100, 240, 120),
      text("f4", 1200, 600, 240, 120),
      text("f5", 0, 700, 240, 120),
    ],
    edges: [
      edge("e1", "f1", "f2"),
      edge("e2", "f1", "f3"),
      edge("e3", "f2", "f4"),
      edge("e4", "f3", "f4"),
    ],
  };
}

// --------------------------------------------------------------------------- //
// tests
// --------------------------------------------------------------------------- //
test("nested groups: layout is valid, idempotent and preserves content", () => {
  const src = nestedFixture();
  const out = layoutCanvas(src);
  assertNoErrors(src, out);
  assertContentPreserved(src, out);

  // idempotent
  const out2 = layoutCanvas(out);
  assert.ok(jsonEqual(out, out2));
  assert.equal(serializeCanvas(out), serializeCanvas(out2));

  const nodes = out.nodes ?? [];
  const leaves = nodes.filter((n) => n.type !== "group");
  const groups = nodes.filter((n) => n.type === "group");
  for (const n of nodes) {
    assert.ok(isOnGrid(n.x, 20) && isOnGrid(n.y, 20), `${n.id} position on snap grid`);
    if (n.type === "group") {
      assert.ok(isOnGrid(n.width, 20) && isOnGrid(n.height, 20), `${n.id} size on snap grid`);
    }
  }
  // normalised to 0,0
  assert.equal(Math.min(...nodes.map((n) => n.x)), 0);
  assert.equal(Math.min(...nodes.map((n) => n.y)), 0);

  // no leaf overlaps; top-level groups share one axis and have layer gap
  for (let i = 0; i < leaves.length; i++) {
    for (let j = i + 1; j < leaves.length; j++) {
      assert.ok(!overlaps(leaves[i], leaves[j]), `${leaves[i].id} vs ${leaves[j].id} overlap`);
    }
  }
  const topGroups = groups.filter((g) => ["g-edge", "g-hosts", "g-ops"].includes(g.id));
  assert.equal(topGroups.length, 3);
  const centersX = topGroups.map((g) => g.x + g.width / 2);
  assert.equal(new Set(centersX).size, 1);
  for (const g of topGroups) assert.ok(isOnGrid(g.width, 40), "top-level widths are even multiples of snap");
  const byY = [...topGroups].sort((a, b) => a.y - b.y);
  assert.deepEqual(byY.map((g) => g.id), ["g-edge", "g-hosts", "g-ops"]);
  for (let i = 0; i + 1 < byY.length; i++) {
    assert.ok(byY[i + 1].y - (byY[i].y + byY[i].height) >= 120);
  }

  // nested containment + margins
  const hosts = nodeById(out, "g-hosts");
  const web = nodeById(out, "g-web");
  const data = nodeById(out, "g-data");
  for (const child of [web, data]) {
    assert.ok(child.x >= hosts.x + 30 && child.x + child.width <= hosts.x + hosts.width - 30);
    assert.ok(child.y >= hosts.y + 60 && child.y + child.height <= hosts.y + hosts.height - 30);
  }
  assert.ok(!overlaps(web, data));
  for (const leaf of leaves) {
    if (leaf.id === "loose-1") continue;
    assert.ok(!overlaps(leaf, web) || ["w1", "w2", "w3"].includes(leaf.id));
  }

  // loose card became its own top-level block (centred like any band)
  const loose = nodeById(out, "loose-1");
  assert.ok(loose.x >= 0 && loose.y >= 0);
  assert.ok(isOnGrid(loose.x, 20) && isOnGrid(loose.y, 20));

  // side effects on unknown fields are absent
  assert.deepEqual(nodeById(out, "loose-1").custom, { keep: [1, 2, 3] });
  assert.deepEqual(out.extraTopLevel, { keep: true });
});

test("band order follows edge flow; preserveBandOrder keeps reading order", () => {
  const src = bandOrderFixture();
  const out = layoutCanvas(src);
  assertNoErrors(src, out);
  assertContentPreserved(src, out);
  const bands = (out.nodes ?? [])
    .filter((n) => n.type === "group")
    .sort((a, b) => a.y - b.y)
    .map((n) => n.label);
  assert.deepEqual(bands, ["Beta", "Gamma", "Alpha"]);

  const preserved = layoutCanvas(src, { preserveBandOrder: true });
  assertNoErrors(src, preserved, { preserveBandOrder: true });
  const preservedBands = (preserved.nodes ?? [])
    .filter((n) => n.type === "group")
    .sort((a, b) => a.y - b.y)
    .map((n) => n.label);
  assert.deepEqual(preservedBands, ["Alpha", "Beta", "Gamma"]);
});

test("more than eight bands uses the greedy net-flow ordering", () => {
  const nodes: CanvasNode[] = [];
  const edges: CanvasEdge[] = [];
  for (let i = 0; i < 10; i++) {
    nodes.push(group(`g${i}`, `Band ${i}`, 0, i * 500, 600, 300));
    nodes.push(text(`c${i}`, 40, i * 500 + 80, 240, 120));
  }
  for (let i = 1; i < 10; i++) edges.push(edge(`e${i}`, `c${i}`, `c${i - 1}`));
  const src: CanvasDocument = { nodes, edges };
  const out = layoutCanvas(src);
  assertNoErrors(src, out);
  assertContentPreserved(src, out);
  const ordered = (out.nodes ?? [])
    .filter((n) => n.type === "group")
    .sort((a, b) => a.y - b.y)
    .map((n) => n.id);
  assert.equal(ordered[0], "g9", "highest net-flow band comes first");
  assert.deepEqual(ordered, ["g9", "g8", "g7", "g6", "g5", "g4", "g3", "g2", "g1", "g0"]);
  assert.ok(jsonEqual(out, layoutCanvas(out)), "greedy path is idempotent");
});

test("subgroups without direct leaves are packed as a mosaic inside their parent", () => {
  const src = mosaicFixture();
  const out = layoutCanvas(src);
  assertNoErrors(src, out);
  assertContentPreserved(src, out);
  assert.ok(jsonEqual(out, layoutCanvas(out)));

  const parent = nodeById(out, "g-docker");
  const subs = ["sg-web", "sg-data", "sg-jobs"].map((id) => nodeById(out, id));
  for (const sub of subs) {
    assert.ok(sub.x >= parent.x + 30 && sub.x + sub.width <= parent.x + parent.width - 30);
    assert.ok(sub.y >= parent.y + 60 && sub.y + sub.height <= parent.y + parent.height - 30);
  }
  for (let i = 0; i < subs.length; i++) {
    for (let j = i + 1; j < subs.length; j++) assert.ok(!overlaps(subs[i], subs[j]));
  }
});

test("snap grid, gaps and padding options are applied", () => {
  const widths = [260, 180, 300, 220, 240];
  const heights = [140, 100, 160, 120, 180];
  const nodes: CanvasNode[] = [group("g-grid", "Grid", 0, 0, 2000, 1400)];
  for (let i = 0; i < 5; i++) nodes.push(text(`c${i}`, 40 + i * 320, 120, widths[i], heights[i]));
  const src: CanvasDocument = { nodes, edges: [] };
  const options = { snap: 10, gap: 30, layerGap: 60, padding: 20, topPad: 50, targetAspect: 2.0 };
  const out = layoutCanvas(src, options);
  assertNoErrors(src, out, options);
  assert.ok(jsonEqual(out, layoutCanvas(out, options)));

  const g = nodeById(out, "g-grid");
  assert.ok(isOnGrid(g.x, 10) && isOnGrid(g.y, 10) && isOnGrid(g.width, 20) && isOnGrid(g.height, 10));
  const cards = [0, 1, 2, 3, 4].map((i) => nodeById(out, `c${i}`));
  for (const c of cards) {
    assert.ok(isOnGrid(c.x, 10) && isOnGrid(c.y, 10), `${c.id} on snap 10`);
    assert.ok(c.x >= g.x + 20 && c.x + c.width <= g.x + g.width - 20, "horizontal padding 20");
    assert.ok(c.y >= g.y + 50 && c.y + c.height <= g.y + g.height - 20, "top/bottom padding");
    assert.equal(c.width, widths[Number(c.id.slice(1))], "leaf size preserved");
  }
  // cards sharing a row are exactly `gap` apart and rows are `gap` apart
  const rows = new Map<number, CanvasNode[]>();
  for (const c of cards) {
    const list = rows.get(c.y) ?? [];
    list.push(c);
    rows.set(c.y, list);
  }
  assert.ok(rows.size >= 2, "grid picks multiple columns for target aspect");
  for (const row of rows.values()) {
    row.sort((a, b) => a.x - b.x);
    for (let i = 0; i + 1 < row.length; i++) {
      assert.equal(row[i + 1].x - (row[i].x + row[i].width), 30, "column gap");
    }
  }
});

test("flat fallback (no groups): ranks, grid snapping, barycentre and idempotence", () => {
  const src = flatFixture();
  const out = layoutCanvas(src);
  assertNoErrors(src, out);
  assertContentPreserved(src, out);
  assert.ok(jsonEqual(out, layoutCanvas(out)));

  const nodes = out.nodes ?? [];
  for (const n of nodes) assert.ok(isOnGrid(n.x, 20) && isOnGrid(n.y, 20));
  const f1 = nodeById(out, "f1");
  const f2 = nodeById(out, "f2");
  const f3 = nodeById(out, "f3");
  const f4 = nodeById(out, "f4");
  const f5 = nodeById(out, "f5");
  assert.equal(f1.y, f5.y, "isolated node shares rank 0 row");
  assert.equal(f2.y, f3.y, "f2 and f3 share rank 1 row");
  assert.ok(f1.y < f2.y && f2.y < f4.y, "rows follow DAG ranks");
  for (const e of out.edges ?? []) {
    const s = nodeById(out, e.fromNode as string);
    const t = nodeById(out, e.toNode as string);
    assert.deepEqual([e.fromSide, e.toSide], edgeSidesFor(s, t));
  }
  assert.equal(Math.min(...nodes.map((n) => n.x)), 0);
  assert.equal(Math.min(...nodes.map((n) => n.y)), 0);
});

test("flat fallback breaks cycles deterministically", () => {
  const src: CanvasDocument = {
    nodes: [
      text("a", 0, 0, 240, 120),
      text("b", 400, 300, 240, 120),
      text("c", 800, 100, 240, 120),
    ],
    edges: [edge("e1", "a", "b"), edge("e2", "b", "a"), edge("e3", "c", "a")],
  };
  const out1 = layoutCanvas(src);
  const out2 = layoutCanvas(src);
  assert.deepEqual(out1, out2);
  assertNoErrors(src, out1);
  assert.ok(jsonEqual(out1, layoutCanvas(out1)));
});

test("edge side rule: horizontal overlap picks left/right, otherwise vertical sides", () => {
  const box = (x: number, y: number, width = 200, height = 100) => ({ x, y, width, height });
  assert.deepEqual(edgeSidesFor(box(0, 0), box(400, 50)), ["right", "left"]);
  assert.deepEqual(edgeSidesFor(box(400, 50), box(0, 0)), ["left", "right"]);
  assert.deepEqual(edgeSidesFor(box(0, 0), box(100, 300)), ["bottom", "top"]);
  assert.deepEqual(edgeSidesFor(box(100, 300), box(0, 0)), ["top", "bottom"]);

  const src: CanvasDocument = {
    nodes: [group("g", "Group", 0, 0, 900, 400), text("a", 40, 80, 240, 120), text("b", 340, 80, 240, 120)],
    edges: [edge("e1", "a", "b", { fromSide: "top", toSide: "bottom" })],
  };
  const out = layoutCanvas(src);
  const e = (out.edges ?? [])[0];
  const a = nodeById(out, "a");
  const b = nodeById(out, "b");
  assert.deepEqual([e.fromSide, e.toSide], edgeSidesFor(a, b));
  assert.deepEqual([e.fromSide, e.toSide], ["right", "left"]);
});

test("empty canvas is returned unchanged; invalid documents and options are rejected", () => {
  const empty: CanvasDocument = { nodes: [], edges: [] };
  assert.deepEqual(layoutCanvas(empty), empty);

  const badInputs: unknown[] = [
    null,
    42,
    "canvas",
    {},
    { nodes: "nope" },
    { nodes: [text("a", 0, 0, 100, 100)], edges: "nope" },
    { nodes: [{ id: "a", type: "text", x: 0, y: 0, width: 100 }] },
    { nodes: [text("a", Number.NaN, 0, 100, 100)] },
    { nodes: [text("dup", 0, 0, 100, 100), text("dup", 200, 0, 100, 100)] },
    { nodes: [{ type: "text", x: 0, y: 0, width: 100, height: 100 }] },
  ];
  for (const input of badInputs) {
    assert.throws(() => layoutCanvas(input), /input|node|edge/i);
  }
  assert.throws(() => layoutCanvas(empty, { snap: 0 }), /snap/);
  assert.throws(() => layoutCanvas(empty, { gap: -10 }), /gap/);
  assert.throws(() => layoutCanvas(empty, { targetAspect: 0 }), /targetAspect/);
  assert.throws(() => layoutCanvas(empty, { snap: 12.5 }), /snap/);
});

test("validation rejects tampered layouts and bad geometry", () => {
  const src = nestedFixture();
  const out = layoutCanvas(src);
  assert.deepEqual(validateLayout(src, out).errors, []);

  const changedText = cloneJson(out);
  nodeById(changedText, "e1").text = "changed";
  assert.ok(validateLayout(src, changedText).errors.some((e) => e.includes("disallowed node field changed")));

  const removedNode = cloneJson(out);
  removedNode.nodes = (removedNode.nodes ?? []).filter((n) => n.id !== "e1");
  assert.ok(validateLayout(src, removedNode).errors.some((e) => e.includes("node count changed")));

  const wrongSide = cloneJson(out);
  (wrongSide.edges ?? [])[0].fromSide = "top";
  (wrongSide.edges ?? [])[0].toSide = "bottom";
  const s = nodeById(wrongSide, (wrongSide.edges ?? [])[0].fromNode as string);
  const t = nodeById(wrongSide, (wrongSide.edges ?? [])[0].toNode as string);
  if (JSON.stringify(edgeSidesFor(s, t)) !== JSON.stringify(["top", "bottom"])) {
    assert.ok(validateLayout(src, wrongSide).errors.some((e) => e.includes("sides")));
  }

  const offGrid = cloneJson(out);
  const grp = offGrid.nodes?.find((n) => n.id === "g-edge");
  assert.ok(grp);
  grp.x += 5;
  assert.ok(validateLayout(src, offGrid).errors.some((e) => e.includes("snap grid")));

  const overlap = cloneJson(out);
  const e1 = nodeById(overlap, "e1");
  const e2 = nodeById(overlap, "e2");
  e2.x = e1.x;
  e2.y = e1.y;
  assert.ok(validateLayout(src, overlap).errors.some((e) => e.includes("leaf overlap")));

  const leafResized = cloneJson(out);
  nodeById(leafResized, "e1").width = 300;
  assert.ok(validateLayout(src, leafResized).errors.some((e) => e.includes("leaf node e1 width changed")));
});

test("a group without children yields a warning, not an error", () => {
  const src: CanvasDocument = { nodes: [group("g-empty", "Empty", 0, 0, 400, 300)], edges: [] };
  const out = layoutCanvas(src);
  const report = validateLayout(src, out);
  assert.deepEqual(report.errors, []);
  assert.ok(report.warnings.some((w) => w.includes("has no children")));
  assert.equal(report.nodes, 1);
  assert.equal(report.groups, 1);
});

test("exported defaults match the documented defaults", () => {
  assert.deepEqual(DEFAULT_LAYOUT_OPTIONS, {
    targetAspect: 5.0,
    snap: 20,
    gap: 40,
    layerGap: 120,
    padding: 40,
    topPad: 70,
    preserveBandOrder: false,
  });
});
