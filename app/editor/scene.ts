// Pure scene logic: create a node, and generate clean Luau from the tree.
// No React, no side effects.

import type { Gradient, RobloxClass, SceneNode, Transition } from "./catalog";
import { gridLayoutFor } from "./grid-layout";
import { collectRemoteEventBindings, luauString } from "./remote-events";
import {
  collectTeleportPlaceIds,
  sanitizeTeleportAction,
} from "./teleports";

export const FONTS = [
  "GothamBlack",
  "GothamBold",
  "GothamSemibold",
  "GothamMedium",
  "Gotham",
  "ArialBold",
  "Arial",
  "Code",
  "Highway",
] as const;

type Defaults = {
  pos: { x: number; y: number };
  size: { x: number; y: number };
  color: string;
  transparency: number;
  cornerRadius: number;
  text?: string;
  font?: string;
  textSize?: number;
  textColor?: string;
};

const DEFAULTS: Partial<Record<RobloxClass, Defaults>> = {
  ScreenGui: { pos: { x: 0, y: 0 }, size: { x: 1, y: 1 }, color: "#0c0e17", transparency: 1, cornerRadius: 0 },
  Frame: { pos: { x: 0.36, y: 0.4 }, size: { x: 0.28, y: 0.24 }, color: "#282933", transparency: 0, cornerRadius: 10 },
  TextLabel: { pos: { x: 0.32, y: 0.32 }, size: { x: 0.36, y: 0.07 }, color: "#000000", transparency: 1, cornerRadius: 0, text: "Label", font: "GothamMedium", textSize: 18, textColor: "#e1e1ef" },
  TextButton: { pos: { x: 0.32, y: 0.5 }, size: { x: 0.36, y: 0.09 }, color: "#00a2ff", transparency: 0, cornerRadius: 10, text: "Button", font: "GothamBold", textSize: 18, textColor: "#001d34" },
  TextBox: { pos: { x: 0.32, y: 0.62 }, size: { x: 0.36, y: 0.08 }, color: "#242836", transparency: 0, cornerRadius: 6, text: "Type here...", font: "GothamMedium", textSize: 16, textColor: "#bec7d4" },
  ImageLabel: { pos: { x: 0.36, y: 0.36 }, size: { x: 0.28, y: 0.28 }, color: "#32343e", transparency: 0, cornerRadius: 8 },
  ScrollingFrame: { pos: { x: 0.3, y: 0.28 }, size: { x: 0.4, y: 0.44 }, color: "#1d1f29", transparency: 0, cornerRadius: 8 },
};

const NAMES: Partial<Record<RobloxClass, string>> = {
  ScreenGui: "ScreenGui",
  Frame: "Frame",
  TextLabel: "Label",
  TextButton: "Button",
  TextBox: "Input",
  ImageLabel: "Image",
  ScrollingFrame: "List",
};

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));
const isContainerClass = (cls: RobloxClass) =>
  cls === "ScreenGui" || cls === "Frame" || cls === "ScrollingFrame";
const EMPTY_NODES: SceneNode[] = [];

export type SceneIndex = {
  readonly byId: ReadonlyMap<string, SceneNode>;
  readonly rootGui: SceneNode | undefined;
  childrenOf(parentId: string | null): SceneNode[];
  siblingOrder(id: string): number;
  canReparent(nodeId: string, parentId: string): boolean;
  ancestorsOf(nodeId: string): Set<string>;
  reachableNodes(): SceneNode[];
};

/**
 * Single O(N) structural index over a scene tree. Pre-sorts every parent's
 * child list once by layoutOrder (tie-breaking on array index) so repeated
 * lookups in Luau export, .rbxmx export, Canvas, and HierarchyTree stay O(1).
 */
export function indexScene(scene: SceneNode[]): SceneIndex {
  const byId = new Map<string, SceneNode>();
  const arrayIndex = new Map<string, number>();
  const childrenByParent = new Map<string | null, SceneNode[]>();
  let rootGui: SceneNode | undefined;

  for (let i = 0; i < scene.length; i++) {
    const node = scene[i]!;
    if (!byId.has(node.id)) {
      byId.set(node.id, node);
      arrayIndex.set(node.id, i);
    }
    const pid = node.parentId ?? null;
    if (!rootGui && node.cls === "ScreenGui" && pid === null) {
      rootGui = node;
    }
    let list = childrenByParent.get(pid);
    if (!list) {
      list = [];
      childrenByParent.set(pid, list);
    }
    list.push(node);
  }

  const siblingOrderById = new Map<string, number>();
  for (const list of childrenByParent.values()) {
    if (list.length > 1) {
      list.sort((a, b) => {
        const aIdx = arrayIndex.get(a.id) ?? 0;
        const bIdx = arrayIndex.get(b.id) ?? 0;
        const aOrder = a.layoutOrder ?? aIdx;
        const bOrder = b.layoutOrder ?? bIdx;
        return aOrder - bOrder || aIdx - bIdx;
      });
    }
    for (let i = 0; i < list.length; i++) {
      siblingOrderById.set(list[i]!.id, i);
    }
  }

  const childrenOf = (parentId: string | null): SceneNode[] =>
    childrenByParent.get(parentId ?? null) ?? EMPTY_NODES;

  // Lazy Euler tour (tin/tout) so repeated canReparent checks (e.g. every
  // tree row during drag-and-drop) run in O(1) with zero allocations.
  let euler: { tin: Map<string, number>; tout: Map<string, number>; cyclic: Set<string> } | null =
    null;
  const ensureEuler = () => {
    if (euler) return euler;
    const tin = new Map<string, number>();
    const tout = new Map<string, number>();
    const cyclic = new Set<string>();
    let timer = 0;
    const dfs = (root: SceneNode) => {
      // Iterative DFS avoids call-stack limits on 10k-deep chains.
      const stack: Array<{ node: SceneNode; entered: boolean }> = [
        { node: root, entered: false },
      ];
      while (stack.length > 0) {
        const top = stack.pop()!;
        const id = top.node.id;
        if (top.entered) {
          tout.set(id, timer);
          continue;
        }
        if (tin.has(id)) continue;
        tin.set(id, ++timer);
        stack.push({ node: top.node, entered: true });
        const kids = childrenOf(id);
        for (let i = kids.length - 1; i >= 0; i--) {
          if (!tin.has(kids[i]!.id)) {
            stack.push({ node: kids[i]!, entered: false });
          }
        }
      }
    };
    for (const root of childrenOf(null)) dfs(root);
    // Any node unvisited after root traversal sits inside a detached parent cycle.
    for (const node of scene) {
      if (!tin.has(node.id)) cyclic.add(node.id);
    }
    euler = { tin, tout, cyclic };
    return euler;
  };

  const canReparent = (nodeId: string, parentId: string): boolean => {
    const moving = byId.get(nodeId);
    const parent = byId.get(parentId);
    if (
      !moving ||
      !parent ||
      moving.cls === "ScreenGui" ||
      moving.id === parent.id ||
      moving.parentId === parent.id ||
      !isContainerClass(parent.cls)
    ) {
      return false;
    }
    const { tin, tout, cyclic } = ensureEuler();
    if (cyclic.has(parent.id) || cyclic.has(moving.id)) {
      let cursor: SceneNode | undefined = parent;
      const seen = new Set<string>();
      while (cursor) {
        if (cursor.id === moving.id || seen.has(cursor.id)) return false;
        seen.add(cursor.id);
        cursor = cursor.parentId ? byId.get(cursor.parentId) : undefined;
      }
      return true;
    }
    const mIn = tin.get(moving.id);
    const mOut = tout.get(moving.id);
    const pIn = tin.get(parent.id);
    if (mIn !== undefined && mOut !== undefined && pIn !== undefined) {
      return !(mIn <= pIn && pIn <= mOut);
    }
    return true;
  };

  const ancestorsOf = (nodeId: string): Set<string> => {
    const set = new Set<string>();
    let cursor = byId.get(nodeId);
    while (cursor && !set.has(cursor.id)) {
      set.add(cursor.id);
      cursor = cursor.parentId ? byId.get(cursor.parentId) : undefined;
    }
    return set;
  };

  let cachedReachable: SceneNode[] | null = null;
  const reachableNodes = (): SceneNode[] => {
    if (cachedReachable) return cachedReachable;
    const result: SceneNode[] = [];
    const seen = new Set<string>();
    const walk = (node: SceneNode) => {
      if (seen.has(node.id)) return;
      seen.add(node.id);
      result.push(node);
      for (const child of childrenOf(node.id)) walk(child);
    };
    for (const top of childrenOf(null)) walk(top);
    cachedReachable = result;
    return result;
  };

  return {
    byId,
    rootGui,
    childrenOf,
    siblingOrder: (id: string) => siblingOrderById.get(id) ?? -1,
    canReparent,
    ancestorsOf,
    reachableNodes,
  };
}

/**
 * Normalize gradient stops so Roblox ColorSequence invariants hold:
 * all `at` values finite and clamped to [0, 1], sorted ascending, with
 * explicit 0 and 1 endpoints.
 */
export function normalizeGradientStops(
  stops: ReadonlyArray<{ at: number; color: string }>
): Array<{ at: number; color: string }> {
  const valid = stops
    .filter((s) => Number.isFinite(s.at))
    .map((s) => ({ at: clamp01(s.at), color: s.color }))
    .sort((a, b) => a.at - b.at);
  if (valid.length === 0) return [];
  if (valid[0]!.at > 0) {
    valid.unshift({ at: 0, color: valid[0]!.color });
  }
  if (valid[valid.length - 1]!.at < 1) {
    valid.push({ at: 1, color: valid[valid.length - 1]!.color });
  }
  return valid;
}

export function createNode(
  cls: RobloxClass,
  scene: SceneNode[],
  parentId: string | null = null
): SceneNode {
  const fallback: Defaults = { pos: { x: 0.4, y: 0.4 }, size: { x: 0.4, y: 0.2 }, color: "#282933", transparency: 0, cornerRadius: 8 };
  const d = DEFAULTS[cls] ?? fallback;
  const z = scene.reduce((m, n) => Math.max(m, n.zindex), 0) + 1;
  const off = (scene.filter((n) => n.cls === cls).length % 5) * 0.02;
  const layoutOrder = scene.length;
  return {
    id: crypto.randomUUID(),
    cls,
    name: NAMES[cls] ?? cls,
    parentId,
    pos: { x: clamp01(d.pos.x + off), y: clamp01(d.pos.y + off) },
    size: { ...d.size },
    color: d.color,
    transparency: d.transparency,
    cornerRadius: d.cornerRadius,
    zindex: z,
    layoutOrder,
    ...(d.text !== undefined ? { text: d.text } : {}),
    ...(d.font !== undefined ? { font: d.font } : {}),
    ...(d.textSize !== undefined ? { textSize: d.textSize } : {}),
    ...(d.textColor !== undefined ? { textColor: d.textColor } : {}),
  };
}

// Deep-clone a node and its descendants with fresh ids, remapping parentId
// within the subtree so cloned children point to cloned parents. Offset only
// the duplicated root (so child alignment inside containers stays intact) and
// shift zindex uniformly above the scene max so internal layering is preserved.
export function duplicateSubtree(
  scene: SceneNode[],
  id: string
): { nodes: SceneNode[]; newId: string } | null {
  const idx = indexScene(scene);
  const target = idx.byId.get(id);
  if (!target) return null;

  const subtree: SceneNode[] = [target];
  const seen = new Set<string>([target.id]);
  const collect = (parentId: string) => {
    for (const child of idx.childrenOf(parentId)) {
      if (!seen.has(child.id)) {
        seen.add(child.id);
        subtree.push(child);
        collect(child.id);
      }
    }
  };
  collect(target.id);

  const idMap = new Map<string, string>();
  let minSubtreeZ = Infinity;
  for (const n of subtree) {
    idMap.set(n.id, crypto.randomUUID());
    if (n.zindex < minSubtreeZ) minSubtreeZ = n.zindex;
  }

  let maxZ = 0;
  for (const n of scene) {
    if (n.zindex > maxZ) maxZ = n.zindex;
  }
  const zShift = maxZ + 1 - minSubtreeZ;

  const nodes = subtree.map((n) => {
    const isRoot = n.id === target.id;
    const clonedAction = n.action
      ? {
          ...n.action,
          ...("transition" in n.action && n.action.transition
            ? { transition: { ...n.action.transition } }
            : {}),
        }
      : undefined;
    return {
      ...n,
      pos: isRoot
        ? { x: clamp01(n.pos.x + 0.03), y: clamp01(n.pos.y + 0.03) }
        : { ...n.pos },
      size: { ...n.size },
      ...(n.posOffset ? { posOffset: { ...n.posOffset } } : {}),
      ...(n.sizeOffset ? { sizeOffset: { ...n.sizeOffset } } : {}),
      ...(n.anchor ? { anchor: { ...n.anchor } } : {}),
      ...(n.minSize ? { minSize: { ...n.minSize } } : {}),
      ...(n.maxSize ? { maxSize: { ...n.maxSize } } : {}),
      ...(n.gradient
        ? {
            gradient: {
              stops: n.gradient.stops.map((s) => ({ ...s })),
              ...(n.gradient.rotation !== undefined
                ? { rotation: n.gradient.rotation }
                : {}),
            },
          }
        : {}),
      ...(n.stroke ? { stroke: { ...n.stroke } } : {}),
      ...(clonedAction ? { action: clonedAction } : {}),
      id: idMap.get(n.id)!,
      parentId: n.parentId ? idMap.get(n.parentId) ?? n.parentId : n.parentId,
      zindex: n.zindex + zShift,
      layoutOrder: isRoot ? scene.length : n.layoutOrder,
    };
  });

  return { nodes, newId: idMap.get(target.id)! };
}

export type PreviewVisibility = Record<string, boolean>;

export function createPreviewVisibility(scene: SceneNode[]): PreviewVisibility {
  return Object.fromEntries(scene.map((node) => [node.id, node.initialVisible !== false]));
}

export function applyPreviewAction(
  scene: SceneNode[],
  visibility: PreviewVisibility,
  buttonId: string
): PreviewVisibility {
  const action = scene.find((node) => node.id === buttonId)?.action;
  if (!action) return visibility;

  if (action.type === "hideGui") {
    const root = scene.find((node) => node.cls === "ScreenGui" && !node.parentId);
    return root ? { ...visibility, [root.id]: false } : visibility;
  }
  if (action.type === "remoteEvent" || action.type === "teleport") {
    return visibility;
  }

  const target = scene.find(
    (node) =>
      node.id === action.targetId &&
      (node.cls === "Frame" || node.cls === "ScrollingFrame")
  );
  if (!target) return visibility;

  const visible = visibility[target.id] ?? target.initialVisible !== false;
  return {
    ...visibility,
    [target.id]: action.type === "show" ? true : action.type === "hide" ? false : !visible,
  };
}

export function previewActionNotice(
  scene: SceneNode[],
  buttonId: string
): string | null {
  const action = scene.find((node) => node.id === buttonId)?.action;
  if (action?.type === "remoteEvent") {
    return "RemoteEvent actions run in Roblox Studio.";
  }
  if (action?.type === "teleport") {
    return `Teleport to Place ${action.placeId}. Preview does not run live teleports.`;
  }
  return null;
}

export function removeSubtree(scene: SceneNode[], id: string): SceneNode[] {
  const childrenByParent = new Map<string, string[]>();
  for (const node of scene) {
    if (node.parentId) {
      let list = childrenByParent.get(node.parentId);
      if (!list) {
        list = [];
        childrenByParent.set(node.parentId, list);
      }
      list.push(node.id);
    }
  }

  const doomed = new Set<string>([id]);
  const queue: string[] = [id];
  for (let head = 0; head < queue.length; head++) {
    const kids = childrenByParent.get(queue[head]!);
    if (!kids) continue;
    for (const childId of kids) {
      if (!doomed.has(childId)) {
        doomed.add(childId);
        queue.push(childId);
      }
    }
  }

  return scene
    .filter((node) => !doomed.has(node.id))
    .map((node) =>
      node.action &&
      (node.action.type === "show" ||
        node.action.type === "hide" ||
        node.action.type === "toggle") &&
      node.action.targetId &&
      doomed.has(node.action.targetId)
        ? { ...node, action: undefined }
        : node
    );
}

export function orderedChildren(
  scene: SceneNode[],
  parentId: string | null
): SceneNode[] {
  const targetParent = parentId ?? null;
  const matched: Array<{ node: SceneNode; index: number }> = [];
  for (let i = 0; i < scene.length; i++) {
    const node = scene[i]!;
    if ((node.parentId ?? null) === targetParent) {
      matched.push({ node, index: i });
    }
  }
  if (matched.length <= 1) return matched.map((m) => m.node);
  matched.sort((a, b) => {
    const aOrder = a.node.layoutOrder ?? a.index;
    const bOrder = b.node.layoutOrder ?? b.index;
    return aOrder - bOrder || a.index - b.index;
  });
  return matched.map((m) => m.node);
}

export function reparentNode(
  scene: SceneNode[],
  nodeId: string,
  parentId: string
): SceneNode[] {
  const idx = indexScene(scene);
  if (!idx.canReparent(nodeId, parentId)) return scene;
  const moving = idx.byId.get(nodeId)!;
  const parent = idx.byId.get(parentId)!;

  const oldParentId = moving.parentId ?? null;
  const oldSiblings = idx.childrenOf(oldParentId).filter((node) => node.id !== moving.id);
  const newSiblings = [
    ...idx.childrenOf(parent.id).filter((node) => node.id !== moving.id),
    moving,
  ];
  const orderById = new Map<string, number>();
  oldSiblings.forEach((node, order) => orderById.set(node.id, order));
  newSiblings.forEach((node, order) => orderById.set(node.id, order));

  return scene.map((node) => {
    if (node.id === moving.id) {
      return { ...node, parentId: parent.id, layoutOrder: orderById.get(node.id) };
    }
    return orderById.has(node.id)
      ? { ...node, layoutOrder: orderById.get(node.id) }
      : node;
  });
}

export function reorderSibling(
  scene: SceneNode[],
  nodeId: string,
  targetId: string,
  position: "before" | "after"
): SceneNode[] {
  const moving = scene.find((node) => node.id === nodeId);
  const target = scene.find((node) => node.id === targetId);
  if (
    !moving ||
    !target ||
    moving.id === target.id ||
    moving.cls === "ScreenGui" ||
    (moving.parentId ?? null) !== (target.parentId ?? null)
  ) {
    return scene;
  }

  const parentId = moving.parentId ?? null;
  const siblings = orderedChildren(scene, parentId).filter((node) => node.id !== moving.id);
  const targetIndex = siblings.findIndex((node) => node.id === target.id);
  if (targetIndex < 0) return scene;
  siblings.splice(position === "before" ? targetIndex : targetIndex + 1, 0, moving);
  const orderById = new Map(siblings.map((node, order) => [node.id, order]));
  return scene.map((node) =>
    orderById.has(node.id) ? { ...node, layoutOrder: orderById.get(node.id) } : node
  );
}

// ---- Luau generation -------------------------------------------------------

const fmt = (n: number) => Number(n.toFixed(3)).toString();
const vector2 = (vector: { x: number; y: number }) =>
  `Vector2.new(${fmt(vector.x)}, ${fmt(vector.y)})`;
const udim2 = (
  scale: { x: number; y: number },
  offset: { x: number; y: number } = { x: 0, y: 0 }
) =>
  `UDim2.new(${fmt(scale.x)}, ${fmt(offset.x)}, ${fmt(scale.y)}, ${fmt(offset.y)})`;
function color3(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec((hex ?? "").trim());
  if (!m) return "Color3.fromRGB(255, 255, 255)";
  const n = parseInt(m[1], 16);
  return `Color3.fromRGB(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
}

const fontEnum = (font?: string) =>
  `Enum.Font.${font && (FONTS as readonly string[]).includes(font) ? font : "GothamMedium"}`;

// Lighten (pct > 0) or darken (pct < 0) a hex color by a percentage of 255.
export function shade(hex: string, pct: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec((hex ?? "").trim());
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  const adj = (c: number) =>
    Math.max(0, Math.min(255, Math.round(c + (pct / 100) * 255)));
  const toHex = (v: number) => v.toString(16).padStart(2, "0");
  return `#${toHex(adj((n >> 16) & 255))}${toHex(adj((n >> 8) & 255))}${toHex(
    adj(n & 255)
  )}`;
}

const SLIDE_OFFSET = 0.2; // slide travel distance in scale units

function tweenUdim2(
  scale: { x: number; y: number },
  offset?: { x: number; y: number }
): string {
  if (offset && (offset.x !== 0 || offset.y !== 0)) {
    return udim2(scale, offset);
  }
  return `UDim2.fromScale(${fmt(scale.x)}, ${fmt(scale.y)})`;
}

// Body lines for a tweened show/hide of `targetVar`, emitted inside the button's
// Activated handler. show reveals then tweens to rest; hide tweens away then
// collapses on Completed (restoring the rest value so the next show is correct).
function tweenBody(
  targetVar: string,
  type: "show" | "hide",
  transition: Transition,
  target: SceneNode,
): string[] {
  const ti = `local ti = TweenInfo.new(${fmt(transition.duration)}, Enum.EasingStyle.Quad, Enum.EasingDirection.Out)`;
  const prop = transition.style === "scale" ? "Size" : "Position";
  const restPt = transition.style === "scale" ? target.size : target.pos;
  const restOff = transition.style === "scale" ? target.sizeOffset : target.posOffset;
  const rest = tweenUdim2(restPt, restOff);

  if (transition.style === "scale") {
    const smallScale = { x: target.size.x * 0.5, y: target.size.y * 0.5 };
    const smallOff = restOff ? { x: restOff.x * 0.5, y: restOff.y * 0.5 } : undefined;
    const small = tweenUdim2(smallScale, smallOff);
    return type === "show"
      ? [
          `${targetVar}.Visible = true`,
          `${targetVar}.${prop} = ${small}`,
          ti,
          `local tw = TweenService:Create(${targetVar}, ti, {${prop} = ${rest}})`,
          `tw:Play()`,
        ]
      : [
          ti,
          `local tw = TweenService:Create(${targetVar}, ti, {${prop} = ${small}})`,
          `tw.Completed:Connect(function()`,
          `\t${targetVar}.Visible = false`,
          `\t${targetVar}.${prop} = ${rest}`,
          `end)`,
          `tw:Play()`,
        ];
  }

  const dir = transition.direction ?? "left";
  const dx = dir === "left" ? -SLIDE_OFFSET : dir === "right" ? SLIDE_OFFSET : 0;
  const dy = dir === "up" ? -SLIDE_OFFSET : dir === "down" ? SLIDE_OFFSET : 0;
  const off = tweenUdim2({ x: target.pos.x + dx, y: target.pos.y + dy }, restOff);
  return type === "show"
    ? [
        `${targetVar}.Visible = true`,
        `${targetVar}.${prop} = ${off}`,
        ti,
        `local tw = TweenService:Create(${targetVar}, ti, {${prop} = ${rest}})`,
        `tw:Play()`,
      ]
    : [
        ti,
        `local tw = TweenService:Create(${targetVar}, ti, {${prop} = ${off}})`,
        `tw.Completed:Connect(function()`,
        `\t${targetVar}.Visible = false`,
        `\t${targetVar}.${prop} = ${rest}`,
        `end)`,
        `tw:Play()`,
      ];
}

function gradientColorSequence(grad: Gradient): string {
  const stops = normalizeGradientStops(grad.stops);
  if (stops.length === 0) {
    return "ColorSequence.new(Color3.fromRGB(255, 255, 255))";
  }
  const keypoints = stops
    .map((s) => `ColorSequenceKeypoint.new(${fmt(s.at)}, ${color3(s.color)})`)
    .join(", ");
  return `ColorSequence.new({${keypoints}})`;
}

// Names a node variable must never take: Luau keywords, identifiers that
// generateLuau / tweenBody declare themselves, and lowercase globals that later
// lines (or the user's own additions) still need to reach.
const LUAU_RESERVED = new Set([
  "and", "break", "do", "else", "elseif", "end", "false", "for", "function",
  "if", "in", "local", "nil", "not", "or", "repeat", "return", "then", "true",
  "until", "while", "continue", "export", "type",
  "player", "gui", "ReplicatedStorage", "remotes", "rgm", "teleportRequest",
  "TweenService", "ti", "tw",
  "game", "workspace", "script", "plugin", "shared", "settings", "version",
  "math", "string", "table", "task", "coroutine", "debug", "utf8", "bit32",
  "buffer", "os", "print", "warn", "error", "assert", "typeof", "pairs",
  "ipairs", "next", "select", "tostring", "tonumber", "require", "spawn",
  "delay", "wait", "tick", "time", "elapsedTime", "pcall", "xpcall",
  "setmetatable", "getmetatable", "rawget", "rawset", "rawequal", "rawlen",
  "unpack", "gcinfo", "collectgarbage", "newproxy", "getfenv", "setfenv",
  "loadstring",
]);
// RemoteEvent bindings are declared as remote0, remote1, ... (remote-events.ts).
const REMOTE_VARIABLE = /^remote\d+$/;
const MAX_IDENTIFIER_BASE = 40;

function lowerCamelWord(word: string): string {
  if (/^[A-Z0-9]+$/.test(word)) return word.toLowerCase();
  const run = /^[A-Z]+/.exec(word)?.[0] ?? "";
  if (run.length <= 1) return word.charAt(0).toLowerCase() + word.slice(1);
  // Leading acronym ("HPBar", "UIList"): its last capital starts the next hump.
  return run.slice(0, -1).toLowerCase() + word.slice(run.length - 1);
}

function upperCamelWord(word: string): string {
  const w = /^[A-Z0-9]+$/.test(word) ? word.toLowerCase() : word;
  return w.charAt(0).toUpperCase() + w.slice(1);
}

/**
 * Readable Luau identifier for an instance: "Play" -> "play",
 * "VIP Pass" -> "vipPass", "HPBar" -> "hpBar". Names with no ASCII letters or
 * digits fall back to the class ("textButton"). Never contains "_", so the
 * `<var>_corner` / `<var>_grad` helper locals cannot collide with a node.
 */
export function luauIdentifierBase(name: string, cls: string): string {
  const words = name.split(/[^A-Za-z0-9]+/).filter(Boolean);
  let id = words
    .map((word, i) => (i === 0 ? lowerCamelWord(word) : upperCamelWord(word)))
    .join("");
  if (!id) id = lowerCamelWord(cls);
  else if (/^[0-9]/.test(id)) id = lowerCamelWord(cls) + id;
  return id.slice(0, MAX_IDENTIFIER_BASE);
}

export function generateLuau(scene: SceneNode[]): string {
  const out: string[] = ["-- Generated by Roblox GUI Maker"];
  out.push('local player = game:GetService("Players").LocalPlayer');

  const idx = indexScene(scene);
  const rootGui = idx.rootGui;

  // Variables are named after each instance's Name. A name that clashes with a
  // reserved identifier takes its class word ("Settings" button ->
  // "settingsButton"); repeats get a numeric suffix in export order ("slot",
  // "slot2", ...; "day1", "day1_2", ...).
  const varNames = new Map<string, string>();
  const usedNames = new Set<string>();
  const nextSuffixByBase = new Map<string, number>();
  const isReserved = (v: string) =>
    LUAU_RESERVED.has(v) || REMOTE_VARIABLE.test(v);
  const isTaken = (v: string) => isReserved(v) || usedNames.has(v);
  const nameOf = (node: SceneNode) => {
    let v = varNames.get(node.id);
    if (!v) {
      let base = luauIdentifierBase(node.name, node.cls);
      if (isReserved(base)) base += upperCamelWord(NAMES[node.cls] ?? node.cls);
      const sep = /[0-9]$/.test(base) ? "_" : "";
      const cachedNext = nextSuffixByBase.get(base);
      if (cachedNext === undefined && !isTaken(base)) {
        v = base;
        nextSuffixByBase.set(base, 2);
      } else {
        let n = cachedNext ?? 2;
        v = `${base}${sep}${n}`;
        while (isTaken(v)) {
          n += 1;
          v = `${base}${sep}${n}`;
        }
        nextSuffixByBase.set(base, n + 1);
      }
      usedNames.add(v);
      varNames.set(node.id, v);
    }
    return v;
  };

  // Always emit a ScreenGui wrapper parented to PlayerGui.
  out.push('local gui = Instance.new("ScreenGui")');
  if (rootGui) {
    out.push(`gui.Name = ${luauString(rootGui.name)}`);
    out.push("gui.ResetOnSpawn = false");
    out.push("gui.IgnoreGuiInset = true");
    varNames.set(rootGui.id, "gui");
  }
  out.push('gui.Parent = player:WaitForChild("PlayerGui")');

  // ScreenGui has no background in Roblox; if the root carried visual styling
  // (e.g. the loading-screen gradient), reproduce it on a full-screen Frame.
  if (rootGui && (rootGui.transparency < 1 || rootGui.gradient)) {
    out.push("");
    out.push('local gui_bg = Instance.new("Frame")');
    out.push("gui_bg.Size = UDim2.fromScale(1, 1)");
    out.push("gui_bg.Position = UDim2.fromScale(0, 0)");
    out.push(`gui_bg.BackgroundColor3 = ${color3(rootGui.color)}`);
    out.push(`gui_bg.BackgroundTransparency = ${fmt(rootGui.transparency)}`);
    out.push("gui_bg.ZIndex = 0");
    if (rootGui.gradient) {
      out.push('local gui_bg_grad = Instance.new("UIGradient")');
      out.push(`gui_bg_grad.Color = ${gradientColorSequence(rootGui.gradient)}`);
      out.push(`gui_bg_grad.Rotation = ${fmt(rootGui.gradient.rotation ?? 0)}`);
      out.push("gui_bg_grad.Parent = gui_bg");
    }
    out.push("gui_bg.Parent = gui");
  }

  const visited = new Set<string>();
  const emittedNodes = new Set<SceneNode>();
  const emit = (node: SceneNode, parentVar: string) => {
    if (visited.has(node.id)) return; // cycle guard against malformed scenes
    visited.add(node.id);
    emittedNodes.add(node);
    const v = nameOf(node);
    out.push("");
    out.push(`local ${v} = Instance.new(${luauString(node.cls)})`);
    out.push(`${v}.Name = ${luauString(node.name)}`);
    out.push(`${v}.Size = ${udim2(node.size, node.sizeOffset)}`);
    out.push(`${v}.Position = ${udim2(node.pos, node.posOffset)}`);
    if (node.anchor && (node.anchor.x !== 0 || node.anchor.y !== 0)) {
      out.push(`${v}.AnchorPoint = ${vector2(node.anchor)}`);
    }
    if (node.rotation) out.push(`${v}.Rotation = ${fmt(node.rotation)}`);
    if (node.transparency >= 1) {
      out.push(`${v}.BackgroundTransparency = 1`);
    } else {
      out.push(`${v}.BackgroundColor3 = ${color3(node.color)}`);
      out.push(`${v}.BackgroundTransparency = ${fmt(node.transparency)}`);
    }
    out.push(`${v}.ZIndex = ${node.zindex}`);
    out.push(`${v}.LayoutOrder = ${idx.siblingOrder(node.id)}`);

    if (node.cls === "ImageLabel") {
      if (node.image) out.push(`${v}.Image = ${luauString(node.image)}`);
      if (node.imageColor) {
        out.push(`${v}.ImageColor3 = ${color3(node.imageColor)}`);
      }
    }

    if (node.cornerRadius > 0) {
      out.push("");
      out.push(`local ${v}_corner = Instance.new("UICorner")`);
      out.push(`${v}_corner.CornerRadius = UDim.new(0, ${node.cornerRadius})`);
      out.push(`${v}_corner.Parent = ${v}`);
    }
    if (node.gradient) {
      out.push("");
      out.push(`local ${v}_grad = Instance.new("UIGradient")`);
      out.push(`${v}_grad.Color = ${gradientColorSequence(node.gradient)}`);
      out.push(`${v}_grad.Rotation = ${fmt(node.gradient.rotation ?? 0)}`);
      out.push(`${v}_grad.Parent = ${v}`);
    }
    if (node.stroke) {
      out.push("");
      out.push(`local ${v}_stroke = Instance.new("UIStroke")`);
      out.push(`${v}_stroke.Color = ${color3(node.stroke.color)}`);
      out.push(
        `${v}_stroke.Transparency = ${fmt(node.stroke.transparency)}`
      );
      out.push(`${v}_stroke.Thickness = ${fmt(node.stroke.thickness)}`);
      out.push(`${v}_stroke.Parent = ${v}`);
    }
    if (node.layout === "list") {
      out.push("");
      out.push(`local ${v}_list = Instance.new("UIListLayout")`);
      out.push(`${v}_list.FillDirection = Enum.FillDirection.Vertical`);
      out.push(`${v}_list.Padding = UDim.new(0, 8)`);
      out.push(`${v}_list.SortOrder = Enum.SortOrder.LayoutOrder`);
      out.push(`${v}_list.Parent = ${v}`);
    }
    if (node.layout === "grid") {
      out.push("");
      // Cell size/padding reproduce the editor's grid (see grid-layout.ts).
      const grid = gridLayoutFor(node, scene, idx.childrenOf(node.id));
      out.push(`local ${v}_grid = Instance.new("UIGridLayout")`);
      // Full precision: rounding the scales could push 3 cells past the row.
      const exact = (u: typeof grid.cellSize) =>
        `UDim2.new(${u.scale.x}, ${u.offset.x}, ${u.scale.y}, ${u.offset.y})`;
      out.push(`${v}_grid.CellSize = ${exact(grid.cellSize)}`);
      out.push(`${v}_grid.CellPadding = ${exact(grid.cellPadding)}`);
      out.push(`${v}_grid.FillDirectionMaxCells = ${grid.maxCells}`);
      out.push(`${v}_grid.SortOrder = Enum.SortOrder.LayoutOrder`);
      out.push(`${v}_grid.Parent = ${v}`);
    }
    if (node.padding) {
      out.push("");
      out.push(`local ${v}_pad = Instance.new("UIPadding")`);
      out.push(`${v}_pad.PaddingTop = UDim.new(0, ${node.padding})`);
      out.push(`${v}_pad.PaddingBottom = UDim.new(0, ${node.padding})`);
      out.push(`${v}_pad.PaddingLeft = UDim.new(0, ${node.padding})`);
      out.push(`${v}_pad.PaddingRight = UDim.new(0, ${node.padding})`);
      out.push(`${v}_pad.Parent = ${v}`);
    }
    if (node.text != null) {
      out.push(`${v}.Text = ${luauString(node.text)}`);
      out.push(`${v}.Font = ${fontEnum(node.font)}`);
      out.push(`${v}.TextSize = ${node.textSize ?? 14}`);
      out.push(`${v}.TextColor3 = ${color3(node.textColor ?? "#e1e1ef")}`);
      if (node.textScaled) out.push(`${v}.TextScaled = true`);
      if (node.textWrapped) out.push(`${v}.TextWrapped = true`);
    }
    if (node.initialVisible === false) out.push(`${v}.Visible = false`);

    if (node.aspectRatio) {
      out.push("");
      out.push(`local ${v}_aspect = Instance.new("UIAspectRatioConstraint")`);
      out.push(`${v}_aspect.AspectRatio = ${fmt(node.aspectRatio)}`);
      out.push(`${v}_aspect.DominantAxis = Enum.DominantAxis.Width`);
      out.push(`${v}_aspect.Parent = ${v}`);
    }
    if (node.minSize || node.maxSize) {
      out.push("");
      out.push(`local ${v}_size = Instance.new("UISizeConstraint")`);
      if (node.minSize) out.push(`${v}_size.MinSize = ${vector2(node.minSize)}`);
      if (node.maxSize) out.push(`${v}_size.MaxSize = ${vector2(node.maxSize)}`);
      out.push(`${v}_size.Parent = ${v}`);
    }

    out.push(`${v}.Parent = ${parentVar}`);

    for (const child of idx.childrenOf(node.id)) emit(child, v);
  };

  // Top-level nodes parent to the ScreenGui wrapper ("gui").
  for (const n of idx.childrenOf(null)) {
    if (n === rootGui) {
      for (const child of idx.childrenOf(n.id)) emit(child, "gui");
    } else {
      emit(n, "gui");
    }
  }

  const emittedScene = scene.filter((node) => emittedNodes.has(node));
  const remoteBindings = collectRemoteEventBindings(emittedScene);
  const remoteBindingByName = new Map(remoteBindings.map((b) => [b.eventName, b]));
  const teleportPlaceIds = collectTeleportPlaceIds(emittedScene);
  const teleportPlaceIdSet = new Set(teleportPlaceIds);
  if (remoteBindings.length > 0 || teleportPlaceIds.length > 0) {
    out.push("");
    out.push('local ReplicatedStorage = game:GetService("ReplicatedStorage")');
  }
  if (remoteBindings.length > 0) {
    out.push('local remotes = ReplicatedStorage:WaitForChild("Remotes")');
    for (const binding of remoteBindings) {
      out.push(
        `local ${binding.variable} = remotes:WaitForChild(${luauString(binding.eventName)})`
      );
    }
  }
  if (teleportPlaceIds.length > 0) {
    out.push('local rgm = ReplicatedStorage:WaitForChild("RGM")');
    out.push('local teleportRequest = rgm:WaitForChild("TeleportRequest")');
  }

  let needsTweenService = false;
  const actionChunks: string[][] = [];

  for (const node of emittedScene) {
    if (node.cls !== "TextButton" || !node.action) continue;
    const buttonVar = varNames.get(node.id);
    if (!buttonVar) continue;

    let body: string[] | null = null;
    if (node.action.type === "hideGui") {
      body = ["gui.Enabled = false"];
    } else if (node.action.type === "remoteEvent") {
      const binding = remoteBindingByName.get(node.action.eventName);
      if (binding) {
        body = [`${binding.variable}:FireServer(${luauString(node.action.argument)})`];
      }
    } else if (node.action.type === "teleport") {
      const action = sanitizeTeleportAction(node.action);
      if (action && teleportPlaceIdSet.has(action.placeId)) {
        body = [`teleportRequest:FireServer(${luauString(action.placeId)})`];
      }
    } else {
      const action = node.action;
      const target = action.targetId ? idx.byId.get(action.targetId) : undefined;
      const validTarget =
        target && (target.cls === "Frame" || target.cls === "ScrollingFrame")
          ? target
          : undefined;
      const targetVar = validTarget ? varNames.get(validTarget.id) : undefined;
      if (validTarget && targetVar) {
        if (
          (action.type === "show" || action.type === "hide") &&
          action.transition
        ) {
          needsTweenService = true;
          body = tweenBody(targetVar, action.type, action.transition, validTarget);
        } else {
          body = [
            action.type === "show"
              ? `${targetVar}.Visible = true`
              : action.type === "hide"
                ? `${targetVar}.Visible = false`
                : `${targetVar}.Visible = not ${targetVar}.Visible`,
          ];
        }
      }
    }
    if (!body) continue;
    actionChunks.push([`${buttonVar}.Activated:Connect(function()`, ...body.map((l) => `\t${l}`), "end)"]);
  }

  if (needsTweenService) {
    out.push('local TweenService = game:GetService("TweenService")');
  }
  for (const chunk of actionChunks) {
    out.push("", ...chunk);
  }

  return out.join("\n");
}
