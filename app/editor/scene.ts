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
// within the subtree so cloned children point to cloned parents. Offset and
// raise z so the duplicate sits beside and on top of the original.
export function duplicateSubtree(
  scene: SceneNode[],
  id: string
): { nodes: SceneNode[]; newId: string } | null {
  const target = scene.find((n) => n.id === id);
  if (!target) return null;

  const subtree: SceneNode[] = [target];
  const seen = new Set<string>([target.id]);
  const collect = (parentId: string) => {
    for (const n of scene) {
      if ((n.parentId ?? null) === parentId && !seen.has(n.id)) {
        seen.add(n.id);
        subtree.push(n);
        collect(n.id);
      }
    }
  };
  collect(target.id);

  const idMap = new Map<string, string>();
  for (const n of subtree) idMap.set(n.id, crypto.randomUUID());

  const maxZ = scene.reduce((m, n) => Math.max(m, n.zindex), 0);
  const nodes = subtree.map((n) => ({
    ...n,
    pos: { x: clamp01(n.pos.x + 0.03), y: clamp01(n.pos.y + 0.03) },
    size: { ...n.size },
    ...(n.posOffset ? { posOffset: { ...n.posOffset } } : {}),
    ...(n.sizeOffset ? { sizeOffset: { ...n.sizeOffset } } : {}),
    ...(n.anchor ? { anchor: { ...n.anchor } } : {}),
    ...(n.minSize ? { minSize: { ...n.minSize } } : {}),
    ...(n.maxSize ? { maxSize: { ...n.maxSize } } : {}),
    ...(n.gradient
      ? { gradient: { stops: n.gradient.stops.map((s) => ({ ...s })), rotation: n.gradient.rotation } }
      : {}),
    ...(n.stroke ? { stroke: { ...n.stroke } } : {}),
    ...(n.action ? { action: { ...n.action } } : {}),
    id: idMap.get(n.id)!,
    parentId: n.parentId ? idMap.get(n.parentId) ?? n.parentId : n.parentId,
    zindex: maxZ + 1,
    layoutOrder:
      n.id === target.id
        ? scene.length
        : n.layoutOrder,
  }));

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
  const doomed = new Set<string>([id]);
  let foundChild = true;
  while (foundChild) {
    foundChild = false;
    for (const node of scene) {
      if (node.parentId && doomed.has(node.parentId) && !doomed.has(node.id)) {
        doomed.add(node.id);
        foundChild = true;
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
  const index = new Map(scene.map((node, position) => [node.id, position]));
  return scene
    .filter((node) => (node.parentId ?? null) === parentId)
    .sort((a, b) => {
      const aOrder = a.layoutOrder ?? index.get(a.id) ?? 0;
      const bOrder = b.layoutOrder ?? index.get(b.id) ?? 0;
      return aOrder - bOrder || (index.get(a.id) ?? 0) - (index.get(b.id) ?? 0);
    });
}

export function reparentNode(
  scene: SceneNode[],
  nodeId: string,
  parentId: string
): SceneNode[] {
  const moving = scene.find((node) => node.id === nodeId);
  const parent = scene.find((node) => node.id === parentId);
  if (
    !moving ||
    !parent ||
    moving.cls === "ScreenGui" ||
    moving.id === parent.id ||
    moving.parentId === parent.id ||
    (parent.cls !== "ScreenGui" && parent.cls !== "Frame" && parent.cls !== "ScrollingFrame")
  ) {
    return scene;
  }

  let ancestor: SceneNode | undefined = parent;
  const seenAncestors = new Set<string>();
  while (ancestor) {
    if (ancestor.id === moving.id) return scene;
    if (seenAncestors.has(ancestor.id)) return scene;
    seenAncestors.add(ancestor.id);
    ancestor = ancestor.parentId
      ? scene.find((node) => node.id === ancestor?.parentId)
      : undefined;
  }

  const oldParentId = moving.parentId ?? null;
  const oldSiblings = orderedChildren(scene, oldParentId).filter((node) => node.id !== moving.id);
  const newSiblings = [
    ...orderedChildren(scene, parent.id).filter((node) => node.id !== moving.id),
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
  const rest = `UDim2.fromScale(${fmt(restPt.x)}, ${fmt(restPt.y)})`;

  if (transition.style === "scale") {
    const small = `UDim2.fromScale(${fmt(target.size.x * 0.5)}, ${fmt(target.size.y * 0.5)})`;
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
  const off = `UDim2.fromScale(${fmt(target.pos.x + dx)}, ${fmt(target.pos.y + dy)})`;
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
  const keypoints = grad.stops
    .map((s) => `ColorSequenceKeypoint.new(${fmt(s.at)}, ${color3(s.color)})`)
    .join(", ");
  return `ColorSequence.new(${keypoints})`;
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

  const childrenOf = (id: string | null) => orderedChildren(scene, id);
  const rootGui = scene.find(
    (n) => n.cls === "ScreenGui" && (n.parentId ?? null) === null
  );

  // Variables are named after each instance's Name. A name that clashes with a
  // reserved identifier takes its class word ("Settings" button ->
  // "settingsButton"); repeats get a numeric suffix in export order ("slot",
  // "slot2", ...; "day1", "day1_2", ...).
  const varNames = new Map<string, string>();
  const usedNames = new Set<string>();
  const isReserved = (v: string) =>
    LUAU_RESERVED.has(v) || REMOTE_VARIABLE.test(v);
  const isTaken = (v: string) => isReserved(v) || usedNames.has(v);
  const nameOf = (node: SceneNode) => {
    let v = varNames.get(node.id);
    if (!v) {
      let base = luauIdentifierBase(node.name, node.cls);
      if (isReserved(base)) base += upperCamelWord(NAMES[node.cls] ?? node.cls);
      const sep = /[0-9]$/.test(base) ? "_" : "";
      v = base;
      for (let n = 2; isTaken(v); n++) v = `${base}${sep}${n}`;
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
    const siblingOrder = childrenOf(node.parentId ?? null).findIndex((sibling) => sibling.id === node.id);
    out.push(`${v}.LayoutOrder = ${siblingOrder}`);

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
      const grid = gridLayoutFor(node, scene);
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

    for (const child of childrenOf(node.id)) emit(child, v);
  };

  // Top-level nodes parent to the ScreenGui wrapper ("gui").
  for (const n of childrenOf(null)) {
    if (n === rootGui) {
      for (const child of childrenOf(n.id)) emit(child, "gui");
    } else {
      emit(n, "gui");
    }
  }

  const emittedScene = scene.filter((node) => emittedNodes.has(node));
  const remoteBindings = collectRemoteEventBindings(emittedScene);
  const teleportPlaceIds = collectTeleportPlaceIds(emittedScene);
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
  if (
    emittedScene.some((n) => {
      const a = n.action;
      return (a?.type === "show" || a?.type === "hide") && !!a.transition;
    })
  ) {
    out.push('local TweenService = game:GetService("TweenService")');
  }

  for (const node of scene) {
    if (node.cls !== "TextButton" || !node.action || !emittedNodes.has(node)) continue;
    const buttonVar = varNames.get(node.id);
    if (!buttonVar) continue;

    let body: string[] | null = null;
    if (node.action.type === "hideGui") {
      body = ["gui.Enabled = false"];
    } else if (node.action.type === "remoteEvent") {
      const eventName = node.action.eventName;
      const binding = remoteBindings.find(
        (candidate) => candidate.eventName === eventName
      );
      if (binding) {
        body = [`${binding.variable}:FireServer(${luauString(node.action.argument)})`];
      }
    } else if (node.action.type === "teleport") {
      const action = sanitizeTeleportAction(node.action);
      if (action && teleportPlaceIds.includes(action.placeId)) {
        body = [`teleportRequest:FireServer(${luauString(action.placeId)})`];
      }
    } else {
      const action = node.action;
      const target = scene.find(
        (candidate) =>
          candidate.id === action.targetId &&
          (candidate.cls === "Frame" || candidate.cls === "ScrollingFrame")
      );
      const targetVar = target ? varNames.get(target.id) : undefined;
      if (targetVar) {
        if (
          target &&
          (action.type === "show" || action.type === "hide") &&
          action.transition
        ) {
          body = tweenBody(targetVar, action.type, action.transition, target);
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

    out.push("");
    out.push(`${buttonVar}.Activated:Connect(function()`);
    for (const line of body) out.push(`\t${line}`);
    out.push("end)");
  }

  return out.join("\n");
}
