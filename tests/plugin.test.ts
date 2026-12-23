import { test } from "node:test";
import assert from "node:assert/strict";
import CanvasAutoLayoutPlugin, {
  CanvasAutoLayoutSettingTab,
  CanvasAutoLayoutSettings,
  sanitizeSettings,
} from "../src/main";
import { applyAutoLayout } from "../src/apply";
import {
  CanvasDocument,
  CanvasEdge,
  CanvasNode,
  DEFAULT_LAYOUT_OPTIONS,
  cloneJson,
  jsonEqual,
  layoutCanvas,
} from "../src/layout";
import {
  MockCommand,
  MockTextControl,
  MockToggleControl,
  notices,
  resetNotices,
  resetSettings,
  settings as mockSettings,
} from "./obsidian-mock";

function text(id: string, x: number, y: number, width = 240, height = 120): CanvasNode {
  return { id, type: "text", text: `Card ${id}`, x, y, width, height };
}

function group(id: string, label: string, x: number, y: number, width: number, height: number): CanvasNode {
  return { id, type: "group", label, x, y, width, height };
}

function edge(id: string, fromNode: string, toNode: string): CanvasEdge {
  return { id, fromNode, fromSide: "top", toNode, toSide: "bottom" };
}

function commandFixture(): CanvasDocument {
  return {
    nodes: [
      group("g-group", "Group", 500, 500, 900, 300),
      text("a", 540, 580),
      text("b", 840, 580),
      text("loose", 2000, 2000),
      group("g-hosts", "Hosts", 500, 1200, 600, 300),
      text("c", 540, 1280),
    ],
    edges: [edge("e1", "a", "c")],
  };
}

interface PluginHarness {
  commands: MockCommand[];
  settingTabs: CanvasAutoLayoutSettingTab[];
  settings: CanvasAutoLayoutSettings;
  data: unknown;
  onload(): Promise<void>;
  saveSettings(): Promise<void>;
}

function makePlugin(app: unknown, data: unknown = null): PluginHarness {
  const plugin = new CanvasAutoLayoutPlugin(app as never, {} as never) as unknown as PluginHarness;
  plugin.data = data;
  return plugin;
}

function makeApp(view: unknown): { workspace: { getMostRecentLeaf: () => { view: unknown }; activeLeaf: { view: unknown } } } {
  return {
    workspace: {
      getMostRecentLeaf: () => ({ view }),
      activeLeaf: { view },
    },
  };
}

interface FakeCanvasState {
  data: CanvasDocument;
  history: { data: unknown[]; current: number };
  frames: number;
  setDataCalls: number;
  pushHistoryCalls: number;
  pendingRun: number;
  pendingCancel: number;
  readonly: boolean;
  saves: number;
}

function makeFakeCanvasView(initial: CanvasDocument, opts: { withSetData?: boolean } = {}) {
  const { withSetData = true } = opts;
  const state: FakeCanvasState = {
    data: cloneJson(initial),
    history: { data: [cloneJson(initial)], current: 0 },
    frames: 0,
    setDataCalls: 0,
    pushHistoryCalls: 0,
    pendingRun: 0,
    pendingCancel: 0,
    readonly: false,
    saves: 0,
  };
  const pushHistory = (d: CanvasDocument): void => {
    state.pushHistoryCalls++;
    state.history.data.push(cloneJson(d));
    state.history.current = state.history.data.length - 1;
  };
  let viewDataSetCalls = 0;
  let lastViewDataSet: string | null = null;
  const canvas: Record<string, unknown> = {
    get readonly() {
      return state.readonly;
    },
    history: state.history,
    getData: () => cloneJson(state.data),
    pushHistory,
    requestPushHistory: {
      run: () => {
        state.pendingRun++;
      },
      cancel: () => {
        state.pendingCancel++;
      },
    },
    requestFrame: () => {
      state.frames++;
    },
  };
  if (withSetData) {
    canvas.setData = (d: CanvasDocument): void => {
      state.setDataCalls++;
      state.data = cloneJson(d);
      pushHistory(state.data);
    };
  }
  const view = {
    getViewType: () => "canvas",
    canvas,
    getViewData: () => JSON.stringify(state.data),
    setViewData: (data: string): void => {
      viewDataSetCalls++;
      lastViewDataSet = data;
      state.data = cloneJson(JSON.parse(data) as CanvasDocument);
    },
    requestSave: () => {
      state.saves++;
    },
  };
  return {
    view,
    state,
    get viewDataSetCalls() {
      return viewDataSetCalls;
    },
    get lastViewDataSet() {
      return lastViewDataSet;
    },
  };
}

test("registers command and settings tab; settings load, validate and save", async () => {
  resetNotices();
  resetSettings();
  const { view } = makeFakeCanvasView(commandFixture());
  const plugin = makePlugin(makeApp(view), null);
  await plugin.onload();

  assert.equal(plugin.commands.length, 1);
  assert.equal(plugin.commands[0].id, "auto-layout-canvas");
  assert.equal(plugin.commands[0].name, "Auto-layout canvas");
  assert.deepEqual(plugin.settings, DEFAULT_LAYOUT_OPTIONS);
  assert.equal(plugin.settingTabs.length, 1);

  const tab = plugin.settingTabs[0];
  tab.display();
  assert.equal(mockSettings.length, 7);
  assert.deepEqual(
    mockSettings.map((s) => s.name),
    [
      "Target aspect ratio",
      "Snap grid",
      "Gap",
      "Layer gap",
      "Padding",
      "Top padding",
      "Preserve band order",
    ],
  );
  const controlOf = (name: string): MockTextControl | MockToggleControl => {
    const setting = mockSettings.find((s) => s.name === name);
    assert.ok(setting && setting.control, `setting ${name} has a control`);
    return setting.control;
  };
  const textControl = (name: string): MockTextControl => {
    const control = controlOf(name);
    assert.equal(control.kind, "text");
    return control as MockTextControl;
  };
  const toggleControl = (name: string): MockToggleControl => {
    const control = controlOf(name);
    assert.equal(control.kind, "toggle");
    return control as MockToggleControl;
  };

  assert.equal(textControl("Target aspect ratio").value, "5");
  assert.equal(textControl("Snap grid").value, "20");
  assert.equal(textControl("Gap").value, "40");
  assert.equal(textControl("Layer gap").value, "120");
  assert.equal(textControl("Padding").value, "40");
  assert.equal(textControl("Top padding").value, "70");
  assert.equal(toggleControl("Preserve band order").value, false);

  await textControl("Target aspect ratio").onChange?.("2.5");
  assert.equal(plugin.settings.targetAspect, 2.5);
  assert.equal((plugin.data as CanvasAutoLayoutSettings).targetAspect, 2.5);

  resetNotices();
  await textControl("Snap grid").onChange?.("0");
  assert.equal(plugin.settings.snap, 20);
  assert.ok(notices.some((n) => n.startsWith("Invalid setting")));

  resetNotices();
  await textControl("Snap grid").onChange?.("12.5");
  assert.equal(plugin.settings.snap, 20);
  assert.ok(notices.some((n) => n.includes("snap must be an integer")));

  await textControl("Snap grid").onChange?.("40");
  assert.equal(plugin.settings.snap, 40);
  assert.equal((plugin.data as CanvasAutoLayoutSettings).snap, 40);

  await toggleControl("Preserve band order").onChange?.(true);
  assert.equal(plugin.settings.preserveBandOrder, true);
  assert.equal((plugin.data as CanvasAutoLayoutSettings).preserveBandOrder, true);

  // invalid stored values fall back per field
  const reloaded = makePlugin(makeApp(view), {
    snap: -5,
    targetAspect: 3,
    preserveBandOrder: true,
    gap: "40",
  });
  await reloaded.onload();
  assert.deepEqual(reloaded.settings, {
    ...DEFAULT_LAYOUT_OPTIONS,
    targetAspect: 3,
    preserveBandOrder: true,
  });
  assert.deepEqual(sanitizeSettings(null), DEFAULT_LAYOUT_OPTIONS);
  assert.deepEqual(sanitizeSettings({ snap: 10, layerGap: 200 }), {
    ...DEFAULT_LAYOUT_OPTIONS,
    snap: 10,
    layerGap: 200,
  });
});

test("command applies layout to the canvas, pushes one undo step and saves", async () => {
  resetNotices();
  const initial = commandFixture();
  const expected = layoutCanvas(cloneJson(initial), DEFAULT_LAYOUT_OPTIONS);
  assert.ok(!jsonEqual(initial, expected), "fixture is not already laid out");

  const { view, state } = makeFakeCanvasView(initial);
  const plugin = makePlugin(makeApp(view));
  await plugin.onload();
  await plugin.commands[0].callback();

  assert.equal(state.setDataCalls, 1);
  assert.ok(jsonEqual(state.data, expected));
  assert.equal(state.frames, 1);
  assert.equal(state.saves, 1);
  assert.equal(state.pendingRun, 1);
  assert.equal(state.pendingCancel, 1);

  // history: [pre-layout, post-layout], current at post-layout => one undo restores pre-layout
  assert.equal(state.history.data.length, 2);
  assert.equal(state.history.current, 1);
  assert.ok(jsonEqual(state.history.data[0], initial));
  assert.ok(jsonEqual(state.history.data[1], expected));

  const nodes = expected.nodes ?? [];
  const groups = nodes.filter((n) => n.type === "group").length;
  const edges = (expected.edges ?? []).length;
  assert.equal(
    notices.at(-1),
    `Auto-layout applied: ${nodes.length} nodes, ${groups} groups, ${edges} edges`,
  );

  // second run is a no-op (idempotent, no extra history entry, no write)
  resetNotices();
  await plugin.commands[0].callback();
  assert.equal(state.setDataCalls, 1);
  assert.equal(state.history.data.length, 2);
  assert.equal(state.saves, 1);
  assert.match(notices[0], /already up to date/);
});

test("command pushes the pre-layout state when history lags behind the live canvas", async () => {
  resetNotices();
  const initial = commandFixture();
  const expected = layoutCanvas(cloneJson(initial), DEFAULT_LAYOUT_OPTIONS);
  const older: CanvasDocument = { nodes: [], edges: [] };
  const { view, state } = makeFakeCanvasView(initial);
  state.history.data = [cloneJson(older)];
  state.history.current = 0;

  const plugin = makePlugin(makeApp(view));
  await plugin.onload();
  await plugin.commands[0].callback();

  assert.deepEqual(
    state.history.data.map((d) => (d as CanvasDocument).nodes?.length ?? 0),
    [0, initial.nodes?.length ?? 0, expected.nodes?.length ?? 0],
  );
  assert.equal(state.history.current, 2);
  assert.ok(jsonEqual(state.history.data[1], initial));
  assert.ok(jsonEqual(state.history.data[2], expected));
});

test("command without an active canvas view only shows a Notice", async () => {
  resetNotices();
  const markdownView = { getViewType: () => "markdown", editor: {} };
  const plugin = makePlugin(makeApp(markdownView));
  await plugin.onload();
  await plugin.commands[0].callback();
  assert.deepEqual(notices, ["Open a canvas first"]);

  // falls back to activeLeaf if the most recent leaf is not a canvas
  resetNotices();
  const { view, state } = makeFakeCanvasView(commandFixture());
  const app = {
    workspace: {
      getMostRecentLeaf: () => ({ view: markdownView }),
      activeLeaf: { view },
    },
  };
  const plugin2 = makePlugin(app);
  await plugin2.onload();
  await plugin2.commands[0].callback();
  assert.equal(state.setDataCalls, 1);
  assert.match(notices[0], /^Auto-layout applied:/);

  resetNotices();
  const pluginEmpty = makePlugin({});
  await pluginEmpty.onload();
  await pluginEmpty.commands[0].callback();
  assert.deepEqual(notices, ["Open a canvas first"]);
});

test("read-only canvas and invalid canvas data fail cleanly without writing", async () => {
  resetNotices();
  const { view, state } = makeFakeCanvasView(commandFixture());
  state.readonly = true;
  const plugin = makePlugin(makeApp(view));
  await plugin.onload();
  await plugin.commands[0].callback();
  assert.equal(notices.at(-1), "Auto-layout failed: canvas is read-only");
  assert.equal(state.setDataCalls, 0);
  assert.equal(state.saves, 0);
  assert.equal(state.history.data.length, 1);

  resetNotices();
  const broken: CanvasDocument = {
    nodes: [text("dup", 0, 0), text("dup", 300, 0)],
    edges: [],
  };
  const brokenFake = makeFakeCanvasView(broken);
  const plugin2 = makePlugin(makeApp(brokenFake.view));
  await plugin2.onload();
  await plugin2.commands[0].callback();
  assert.match(notices.at(-1) ?? "", /^Auto-layout failed: /);
  assert.equal(brokenFake.state.setDataCalls, 0);
  assert.equal(brokenFake.state.saves, 0);
  assert.equal(brokenFake.state.history.data.length, 1);
});

test("applyAutoLayout falls back to view.setViewData when canvas.setData is unavailable", async () => {
  const initial = commandFixture();
  const expected = layoutCanvas(cloneJson(initial), DEFAULT_LAYOUT_OPTIONS);
  const fake = makeFakeCanvasView(initial, { withSetData: false });
  const result = applyAutoLayout(fake.view as never, DEFAULT_LAYOUT_OPTIONS);
  assert.equal(result.changed, true);
  assert.equal(fake.viewDataSetCalls, 1);
  assert.ok(fake.lastViewDataSet);
  assert.ok(jsonEqual(JSON.parse(fake.lastViewDataSet) as CanvasDocument, expected));
  assert.ok(jsonEqual(fake.state.data, expected));
  assert.equal(fake.state.saves, 1);
  assert.equal(result.message, "Auto-layout applied: 6 nodes, 2 groups, 1 edges");
});
