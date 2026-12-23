import { CanvasDocument, LayoutOptions, cloneJson, jsonEqual, layoutCanvas } from "./layout";

export interface PushHistoryHandle {
  run?: () => void;
  cancel?: () => void;
}

export interface CanvasHistoryLike {
  data?: unknown[];
  current?: number;
}

/** Minimal view of Obsidian's internal Canvas object (verified against 1.15.1). */
export interface CanvasLike {
  getData?: () => CanvasDocument | string;
  setData?: (data: CanvasDocument) => void;
  pushHistory?: (data: CanvasDocument) => void;
  history?: CanvasHistoryLike;
  requestPushHistory?: PushHistoryHandle;
  requestFrame?: () => void;
  readonly?: boolean;
}

export interface CanvasViewLike {
  getViewType?: () => string;
  getViewData?: () => string;
  setViewData?: (data: string, clear: boolean) => void;
  requestSave?: () => void;
  canvas?: CanvasLike;
}

export interface CanvasHost {
  workspace?: {
    getMostRecentLeaf?: () => { view?: unknown } | null;
    activeLeaf?: { view?: unknown } | null;
  };
}

function isCanvasView(view: unknown): view is CanvasViewLike {
  if (!view || typeof view !== "object") return false;
  const v = view as CanvasViewLike;
  return typeof v.getViewType === "function" && v.getViewType() === "canvas"
    && typeof v.canvas === "object" && v.canvas !== null;
}

export function getActiveCanvasView(app: CanvasHost): CanvasViewLike | null {
  const ws = app.workspace;
  if (!ws) return null;
  const candidates = [ws.getMostRecentLeaf?.()?.view, ws.activeLeaf?.view];
  for (const view of candidates) {
    if (isCanvasView(view)) return view;
  }
  return null;
}

export interface ApplyResult {
  changed: boolean;
  nodes: number;
  groups: number;
  edges: number;
  message: string;
}

/**
 * Lay out the canvas shown by `view` in place and persist it.
 * History handling mirrors the native Canvas: the pre-layout state is pushed
 * once (if it isn't already the current history entry), then `setData` applies
 * the new geometry live and records it as one undoable step.
 */
export function applyAutoLayout(view: CanvasViewLike, options: LayoutOptions): ApplyResult {
  const canvas = view.canvas;
  if (!canvas || typeof canvas !== "object") throw new Error("Open a canvas first");
  if (canvas.readonly === true) throw new Error("canvas is read-only");

  // Flush a pending debounced history push so the baseline matches what we read.
  canvas.requestPushHistory?.run?.();

  let raw: unknown;
  if (typeof canvas.getData === "function") raw = canvas.getData();
  else if (typeof view.getViewData === "function") raw = JSON.parse(view.getViewData());
  else throw new Error("canvas data is not readable");
  if (typeof raw === "string") raw = JSON.parse(raw);
  if (!raw || typeof raw !== "object") throw new Error("canvas data is empty or invalid");

  const before = cloneJson(raw as CanvasDocument);
  const out = layoutCanvas(before, options);
  const nodes = out.nodes ?? [];
  const edges = out.edges ?? [];
  const groups = nodes.filter((n) => n.type === "group").length;
  const counts = { nodes: nodes.length, groups, edges: edges.length };

  if (jsonEqual(before, out)) {
    return {
      changed: false,
      ...counts,
      message: `Auto-layout: already up to date (${counts.nodes} nodes, ${counts.groups} groups, ${counts.edges} edges)`,
    };
  }

  const history = canvas.history;
  if (history && Array.isArray(history.data) && typeof history.current === "number") {
    const current = history.data[history.current];
    if (current === undefined || !jsonEqual(current, before)) {
      if (typeof canvas.pushHistory === "function") canvas.pushHistory(cloneJson(before));
      else {
        history.data.push(cloneJson(before));
        history.current = history.data.length - 1;
      }
    }
  }
  canvas.requestPushHistory?.cancel?.();

  if (typeof canvas.setData === "function") {
    canvas.setData(out);
  } else if (typeof view.setViewData === "function") {
    view.setViewData(JSON.stringify(out), false);
  } else {
    throw new Error("canvas cannot be updated (no setData/setViewData)");
  }
  canvas.requestFrame?.();
  view.requestSave?.();

  return {
    changed: true,
    ...counts,
    message: `Auto-layout applied: ${counts.nodes} nodes, ${counts.groups} groups, ${counts.edges} edges`,
  };
}
