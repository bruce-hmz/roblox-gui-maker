import { describe, expect, it } from "vitest";
import type { Gradient, NodeAction, RobloxClass, SceneNode, Transition } from "./catalog";
import { composeScene, COMPOSED_NODE_LIMIT } from "./ai/composer";
import { extractJsonObject } from "./ai/provider";
import {
  BAR_STATS,
  GENRES,
  HUD_POSITIONS,
  MENU_INTENTS,
  MOODS,
  parseGuiDesignSpec,
  SCREEN_TYPES,
} from "./ai/spec";
import { canvasGeometryStyle, setAnchorPreservingPosition } from "./geometry";
import { gridLayoutFor } from "./grid-layout";
import { normalizeRobloxAssetId, parseThumbnailResponse } from "./image-assets";
import { pickOnboardingNode } from "./onboarding";
import {
  parseSceneDocument,
  sanitizeScene,
  serializeSceneDocument,
} from "./persistence";
import { sceneToRbxmx } from "./rbxmx";
import { collectRemoteEventBindings, luauString } from "./remote-events";
import {
  createPreviewVisibility,
  duplicateSubtree,
  FONTS,
  generateLuau,
  indexScene,
  normalizeGradientStops,
  orderedChildren,
  removeSubtree,
  reorderSibling,
  reparentNode,
} from "./scene";
import { generateServerLuau } from "./server-luau";
import { collectTeleportPlaceIds, placeIdError } from "./teleports";
import { starterUnlockKey } from "../gfs-tools/gfs-pro";

// ---- Deterministic PRNG (Mulberry32) ---------------------------------------

type Rng = {
  next: () => number;
  int: (min: number, max: number) => number;
  bool: (p?: number) => boolean;
  pick: <T>(arr: readonly T[]) => T;
  hex: () => string;
  str: (maxLen?: number, hostile?: boolean) => string;
};

function makeRng(seed: number): Rng {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (min: number, max: number) =>
    min + Math.floor(next() * (max - min + 1));
  const bool = (p = 0.5) => next() < p;
  const pick = <T,>(arr: readonly T[]) => arr[int(0, arr.length - 1)]!;
  const hex = () =>
    "#" + int(0, 0xffffff).toString(16).padStart(6, "0");

  const HOSTILE_NAMES = [
    "local", "end", "function", "nil", "true", "false", "gui", "player",
    "ti", "tw", "rgm", "remotes", "remote0", "remote12", "ScreenBackground",
    "Day1", "day1", "slot2", "slot", "123Start", "!!!", "", "   ",
    'Quote"Back\\Slash\nNew\tTab\0Null\x07Bell', "<tag>&'\"</tag>",
    "中文按钮", "VIP Pass + 2x", "A".repeat(80),
  ];

  const str = (maxLen = 24, hostile = true) => {
    if (hostile && bool(0.45)) return pick(HOSTILE_NAMES);
    const alphabet = "abcXYZ0123 _-!\"'\\<>&\n\t\x00\x0b中文";
    const len = int(0, maxLen);
    let out = "";
    for (let i = 0; i < len; i++) out += alphabet[int(0, alphabet.length - 1)];
    return out;
  };

  return { next, int, bool, pick, hex, str };
}

const VALID_CLASSES: readonly RobloxClass[] = [
  "ScreenGui",
  "Frame",
  "TextLabel",
  "TextButton",
  "TextBox",
  "ImageLabel",
  "ScrollingFrame",
];
const NON_ROOT_CLASSES: readonly RobloxClass[] = [
  "Frame",
  "TextLabel",
  "TextButton",
  "TextBox",
  "ImageLabel",
  "ScrollingFrame",
];
const CONTAINER_CLASSES: readonly RobloxClass[] = [
  "ScreenGui",
  "Frame",
  "ScrollingFrame",
];
const HELPER_SUFFIX_RE = /_(corner|grad|stroke|list|grid|pad|aspect|size)$/;
const LUAU_KEYWORDS = new Set([
  "and", "break", "do", "else", "elseif", "end", "false", "for", "function",
  "if", "in", "local", "nil", "not", "or", "repeat", "return", "then", "true",
  "until", "while", "continue", "export", "type",
]);

function genValidScene(rng: Rng, maxNodes = 25): SceneNode[] {
  const count = rng.int(2, maxNodes);
  const root: SceneNode = {
    id: "root",
    cls: "ScreenGui",
    name: rng.str(20, true) || "MainGui",
    parentId: null,
    pos: { x: 0, y: 0 },
    size: { x: 1, y: 1 },
    color: rng.hex(),
    transparency: rng.bool(0.5) ? 1 : Number(rng.next().toFixed(2)),
    cornerRadius: 0,
    zindex: 0,
    layoutOrder: 0,
    ...(rng.bool(0.3)
      ? {
          gradient: {
            stops: [
              { at: 0, color: rng.hex() },
              { at: 1, color: rng.hex() },
            ],
            rotation: rng.int(-180, 180),
          },
        }
      : {}),
  };

  const nodes: SceneNode[] = [root];
  const containerIds: string[] = [root.id];
  const frameIds: string[] = [];

  for (let i = 1; i < count; i++) {
    const cls = rng.pick(NON_ROOT_CLASSES);
    const id = `n_${i}`;
    const parentId = rng.pick(containerIds);
    const isText = cls === "TextLabel" || cls === "TextButton" || cls === "TextBox";
    const gradient: Gradient | undefined = rng.bool(0.25)
      ? {
          stops: Array.from({ length: rng.int(2, 4) }, (_, idx) => ({
            at: Number((idx / 3).toFixed(2)),
            color: rng.hex(),
          })),
          ...(rng.bool(0.5) ? { rotation: rng.int(-360, 360) } : {}),
        }
      : undefined;

    const node: SceneNode = {
      id,
      cls,
      name: rng.str(24, true),
      parentId,
      pos: { x: Number(rng.next().toFixed(2)), y: Number(rng.next().toFixed(2)) },
      size: {
        x: Number((0.05 + rng.next() * 0.95).toFixed(2)),
        y: Number((0.05 + rng.next() * 0.95).toFixed(2)),
      },
      color: rng.hex(),
      transparency: Number(rng.next().toFixed(2)),
      cornerRadius: rng.bool(0.4) ? rng.int(0, 24) : 0,
      zindex: rng.int(0, 50),
      layoutOrder: rng.int(0, 20),
      ...(rng.bool(0.25) ? { posOffset: { x: rng.int(-40, 40), y: rng.int(-40, 40) } } : {}),
      ...(rng.bool(0.25) ? { sizeOffset: { x: rng.int(-20, 120), y: rng.int(-20, 120) } } : {}),
      ...(rng.bool(0.25) ? { anchor: { x: Number(rng.next().toFixed(2)), y: Number(rng.next().toFixed(2)) } } : {}),
      ...(rng.bool(0.2) ? { rotation: rng.int(-360, 360) } : {}),
      ...(rng.bool(0.2) ? { initialVisible: false } : {}),
      ...(gradient ? { gradient } : {}),
      ...(rng.bool(0.25)
        ? {
            stroke: {
              color: rng.hex(),
              transparency: Number(rng.next().toFixed(2)),
              thickness: rng.int(1, 8),
            },
          }
        : {}),
      ...(cls === "Frame" || cls === "ScrollingFrame"
        ? {
            ...(rng.bool(0.35) ? { layout: rng.pick(["list", "grid"] as const) } : {}),
            ...(rng.bool(0.3) ? { padding: rng.int(0, 24) } : {}),
          }
        : {}),
      ...(isText
        ? {
            text: rng.str(30, true),
            font: rng.pick(FONTS),
            textSize: rng.int(8, 36),
            textColor: rng.hex(),
            ...(rng.bool(0.3) ? { textScaled: true } : {}),
            ...(rng.bool(0.3) ? { textWrapped: true } : {}),
          }
        : {}),
      ...(cls === "ImageLabel" && rng.bool(0.6)
        ? { image: `rbxassetid://${rng.int(1, 9999999)}`, imageColor: rng.hex() }
        : {}),
    };
    nodes.push(node);
    if (cls === "Frame" || cls === "ScrollingFrame") {
      containerIds.push(id);
      frameIds.push(id);
    }
  }

  // Wire random valid button actions
  for (const node of nodes) {
    if (node.cls !== "TextButton" || rng.bool(0.35)) continue;
    const kind = rng.pick(["show", "hide", "toggle", "hideGui", "remoteEvent", "teleport"] as const);
    if ((kind === "show" || kind === "hide" || kind === "toggle") && frameIds.length > 0) {
      const transition: Transition | undefined =
        (kind === "show" || kind === "hide") && rng.bool(0.5)
          ? {
              style: rng.pick(["slide", "scale"] as const),
              ...(rng.bool(0.6)
                ? { direction: rng.pick(["left", "right", "up", "down"] as const) }
                : {}),
              duration: Number((0.1 + rng.next() * 1.5).toFixed(2)),
            }
          : undefined;
      node.action =
        kind === "toggle"
          ? { type: "toggle", targetId: rng.pick(frameIds) }
          : {
              type: kind,
              targetId: rng.pick(frameIds),
              ...(transition ? { transition } : {}),
            };
    } else if (kind === "hideGui") {
      node.action = { type: "hideGui" };
    } else if (kind === "remoteEvent") {
      node.action = {
        type: "remoteEvent",
        eventName: rng.pick(["BuyItem", "ClaimReward", "OpenShop", "Sync_1"]),
        argument: rng.str(20, true),
      };
    } else if (kind === "teleport") {
      node.action = {
        type: "teleport",
        placeId: String(rng.int(1, 999999999)),
      };
    }
  }

  return nodes;
}

function genHostileRawNodes(rng: Rng): unknown[] {
  const count = rng.int(1, 30);
  const ids = Array.from({ length: count }, (_, i) =>
    rng.bool(0.15) ? `id_${rng.int(0, 3)}` : `id_${i}`
  );
  const badClasses = ["UICorner", "UIListLayout", "UIGradient", "Bogus", "", null, 123];
  return Array.from({ length: count }, (_, i) => {
    if (rng.bool(0.1)) return rng.pick([null, undefined, 42, "str", []]);
    const cls = rng.bool(0.2) ? rng.pick(badClasses) : rng.pick(VALID_CLASSES);
    const parentId = rng.bool(0.25)
      ? null
      : rng.bool(0.2)
        ? "missing_parent"
        : rng.pick(ids); // intentionally creates cycles & non-container parents
    const weirdNum = () =>
      rng.bool(0.25)
        ? rng.pick([NaN, Infinity, -Infinity, -50, 500])
        : Number((rng.next() * 2 - 0.5).toFixed(2));
    return {
      id: ids[i],
      cls,
      name: rng.str(30, true),
      parentId,
      pos: { x: weirdNum(), y: weirdNum() },
      size: { x: weirdNum(), y: weirdNum() },
      color: rng.bool(0.15) ? "not-a-hex" : rng.hex(),
      transparency: weirdNum(),
      cornerRadius: weirdNum(),
      zindex: weirdNum(),
      layoutOrder: weirdNum(),
      font: rng.bool(0.3) ? "EvilFont; os.execute()" : rng.pick(FONTS),
      text: rng.bool(0.5) ? rng.str(20, true) : undefined,
      gradient: rng.bool(0.4)
        ? {
            stops: [
              { at: weirdNum(), color: rng.hex() },
              { at: weirdNum(), color: rng.hex() },
              { at: weirdNum(), color: "bad" },
            ],
            rotation: weirdNum(),
          }
        : undefined,
      action:
        cls === "TextButton" && rng.bool(0.5)
          ? {
              type: "show",
              targetId: rng.pick(ids),
              transition: {
                style: rng.pick(["slide", "scale", "bogus"]),
                direction: rng.pick(["left", "right", "up", "down", "diagonal"]),
                duration: weirdNum(),
              },
            }
          : undefined,
    };
  });
}

// ---- Property tests covering every historical bug & implicit invariant -----

describe("Historical bug regressions as property tests", () => {
  it("P1-P5 (commit 3a9f689 + a6b4047): Luau export invariants hold across 150 hostile scenes", () => {
    const rng = makeRng(0x3a9f689);
    for (let t = 0; t < 150; t++) {
      const scene = genValidScene(rng, 22);
      const code = generateLuau(scene);

      // P1: UIGridLayout.CellPadding is ALWAYS UDim2.new, never UDim.new
      for (const line of code.split("\n")) {
        if (line.includes(".CellPadding =")) {
          expect(line).toContain("UDim2.new(");
          expect(line).not.toContain("UDim.new(");
        }
      }

      // P2: No unescaped raw control characters (\x00-\x08, \x0B-\x1F, \x7F) anywhere in output
      // eslint-disable-next-line no-control-regex
      expect(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/.test(code)).toBe(false);

      // P3: Root ScreenGui with transparency < 1 or gradient emits gui_bg
      const root = scene[0]!;
      if (root.transparency < 1 || root.gradient) {
        expect(code).toContain('local gui_bg = Instance.new("Frame")');
      }

      // P5: Every Enum.Font.<X> belongs strictly to FONTS
      for (const match of code.matchAll(/Enum\.Font\.([A-Za-z0-9_]+)/g)) {
        expect((FONTS as readonly string[]).includes(match[1]!)).toBe(true);
      }

      // P14 (commit a6b4047): Every top-level local variable is a valid Luau identifier,
      // unique in scope, never a keyword, and node locals never collide with helper locals
      const topLocals = new Set<string>();
      for (const line of code.split("\n")) {
        const m = /^local ([A-Za-z0-9_]+) = /.exec(line);
        if (!m) continue;
        const v = m[1]!;
        expect(v).toMatch(/^[A-Za-z_][A-Za-z0-9_]*$/);
        expect(LUAU_KEYWORDS.has(v)).toBe(false);
        expect(topLocals.has(v)).toBe(false);
        topLocals.add(v);
        if (line.includes('Instance.new("Frame")') && v !== "gui_bg") {
          expect(HELPER_SUFFIX_RE.test(v)).toBe(false);
        }
      }

      // P17 (counterexample fix): ColorSequence.new ALWAYS uses table syntax `{...}`
      // with monotonic finite endpoints starting at 0 and ending at 1
      for (const match of code.matchAll(/\.Color = ColorSequence\.new\((.+)\)$/gm)) {
        const arg = match[1]!;
        if (arg.includes("ColorSequenceKeypoint")) {
          expect(arg.startsWith("{") && arg.endsWith("}")).toBe(true);
          const times = [...arg.matchAll(/ColorSequenceKeypoint\.new\(([^,]+),/g)].map(
            (km) => Number(km[1])
          );
          expect(times.length).toBeGreaterThanOrEqual(2);
          expect(times[0]).toBe(0);
          expect(times[times.length - 1]).toBe(1);
          for (let i = 1; i < times.length; i++) {
            expect(times[i]!).toBeGreaterThanOrEqual(times[i - 1]!);
          }
        }
      }
    }
  });

  it("P4 & P6 (commit 3a9f689 + counterexamples #1-#4): sanitizeScene enforces forest, unique IDs, container parents, finite bounds, and idempotence across 200 hostile inputs", () => {
    const rng = makeRng(0xdeadbeef);
    for (let t = 0; t < 200; t++) {
      const raw = genHostileRawNodes(rng);
      const sanitized = sanitizeScene(raw);
      if (!sanitized) continue;

      const byId = new Map<string, SceneNode>();
      for (const n of sanitized) {
        // Unique IDs
        expect(byId.has(n.id)).toBe(false);
        byId.set(n.id, n);
        // Valid non-decorator class
        expect(VALID_CLASSES).toContain(n.cls);
        // Finite clamped coordinates & transparency
        expect(Number.isFinite(n.pos.x) && n.pos.x >= 0 && n.pos.x <= 1).toBe(true);
        expect(Number.isFinite(n.pos.y) && n.pos.y >= 0 && n.pos.y <= 1).toBe(true);
        expect(Number.isFinite(n.size.x) && n.size.x >= 0 && n.size.x <= 1).toBe(true);
        expect(Number.isFinite(n.size.y) && n.size.y >= 0 && n.size.y <= 1).toBe(true);
        expect(Number.isFinite(n.transparency) && n.transparency >= 0 && n.transparency <= 1).toBe(true);
        expect(Number.isFinite(n.cornerRadius) && n.cornerRadius >= 0).toBe(true);
        expect(Number.isFinite(n.zindex)).toBe(true);
        if (n.gradient) {
          expect(n.gradient.stops.length).toBeGreaterThanOrEqual(2);
          for (let i = 0; i < n.gradient.stops.length; i++) {
            const at = n.gradient.stops[i]!.at;
            expect(Number.isFinite(at) && at >= 0 && at <= 1).toBe(true);
            if (i > 0) expect(at).toBeGreaterThanOrEqual(n.gradient.stops[i - 1]!.at);
          }
          if (n.gradient.rotation !== undefined) {
            expect(Number.isFinite(n.gradient.rotation)).toBe(true);
          }
        }
        if (n.cls === "ScreenGui") {
          expect(n.parentId).toBeNull();
        }
      }

      // Acyclic forest & container-only parents
      for (const n of sanitized) {
        if (n.parentId) {
          const parent = byId.get(n.parentId);
          expect(parent).toBeDefined();
          expect(CONTAINER_CLASSES).toContain(parent!.cls);
        }
        const chain = new Set<string>();
        let cur: SceneNode | undefined = n;
        while (cur) {
          expect(chain.has(cur.id)).toBe(false);
          chain.add(cur.id);
          cur = cur.parentId ? byId.get(cur.parentId) : undefined;
        }
      }

      // Idempotence: sanitizeScene(sanitizeScene(raw)) === sanitizeScene(raw)
      expect(sanitizeScene(sanitized)).toEqual(sanitized);

      // Must also export cleanly to Luau and .rbxmx without crashing or looping
      expect(() => generateLuau(sanitized)).not.toThrow();
      expect(() => sceneToRbxmx(sanitized)).not.toThrow();
    }
  });

  it("P10 (commit c6a99c3 + counterexample #2): serializeSceneDocument -> parseSceneDocument round-trips ALL properties including action.transition across 100 scenes", () => {
    const rng = makeRng(0xc6a99c3);
    for (let t = 0; t < 100; t++) {
      const raw = genValidScene(rng, 20);
      const canonical = sanitizeScene(raw)!;
      const json = serializeSceneDocument(canonical);
      const restored = parseSceneDocument(json);
      expect(restored).toEqual(canonical);
    }
  });

  it("P7-P8 (commits cf7fa49 + f3eb31a): Roblox asset ID canonicalization & thumbnail allowlist hold across 200 fuzzed inputs", () => {
    const rng = makeRng(0xcf7fa49);
    for (let t = 0; t < 200; t++) {
      const digits = String(rng.int(0, 9999999999));
      const canonical = normalizeRobloxAssetId(`  rbxassetid://${digits}  `);
      expect(canonical).toBe(`rbxassetid://${digits}`);
      expect(normalizeRobloxAssetId(canonical!)).toBe(canonical);

      const hostile = rng.pick([
        `https://evil.com/${digits}`,
        `javascript:alert(1)`,
        `rbxassetid://${digits}/../etc`,
        `rbxassetid://`,
        `-${digits}`,
        `rbxassetid://${digits} extra`,
      ]);
      expect(normalizeRobloxAssetId(hostile)).toBeNull();

      // Thumbnail allowlist rejects non-tr.rbxcdn.com and non-Completed states
      const badHost = `https://evil.example.com/tr.rbxcdn.com/${digits}.png`;
      expect(
        parseThumbnailResponse({ data: [{ state: "Completed", imageUrl: badHost }] })
      ).toBeNull();
      expect(
        parseThumbnailResponse({
          data: [{ state: rng.pick(["Pending", "Error", "Blocked"]), imageUrl: `https://tr.rbxcdn.com/${digits}.png` }],
        })
      ).toBeNull();
    }
  });

  it("P9 (commit d58fd26): canvasGeometryStyle orders translate before rotate and never emits NaN or -0", () => {
    const rng = makeRng(0xd58fd26);
    for (let t = 0; t < 150; t++) {
      const style = canvasGeometryStyle({
        pos: { x: rng.next() * 2 - 0.5, y: rng.next() * 2 - 0.5 },
        size: { x: rng.next(), y: rng.next() },
        posOffset: { x: rng.int(-50, 50), y: rng.int(-50, 50) },
        sizeOffset: { x: rng.int(-50, 50), y: rng.int(-50, 50) },
        anchor: { x: Number((0.1 + rng.next() * 0.9).toFixed(2)), y: Number((0.1 + rng.next() * 0.9).toFixed(2)) },
        rotation: rng.pick([-90, -45, 15, 90, 180, -0]),
      });
      const serialized = JSON.stringify(style);
      expect(serialized).not.toContain("NaN");
      expect(serialized).not.toContain("Infinity");
      expect(serialized).not.toContain("-0deg");
      if (style.transform && style.transform.includes("rotate(")) {
        expect(style.transform.indexOf("translate(")).toBeLessThan(
          style.transform.indexOf("rotate(")
        );
      }
    }
  });

  it("P11-P12 (commits 71bf87b, 61a77ef, 5c3f2bc + counterexample #15): pickOnboardingNode respects ancestor visibility, transparent text, and pixel-offset extent", () => {
    const rng = makeRng(0x5c3f2bc);
    for (let t = 0; t < 120; t++) {
      const scene = genValidScene(rng, 25);
      const picked = pickOnboardingNode(scene);
      const vis = createPreviewVisibility(scene);
      for (const n of scene) {
        expect(vis[n.id]).toBe(n.initialVisible !== false);
      }
      if (!picked) continue;

      // Picked node must have no hidden ancestor
      const byId = new Map(scene.map((n) => [n.id, n]));
      let cur: SceneNode | undefined = picked;
      while (cur) {
        expect(cur.initialVisible).not.toBe(false);
        cur = cur.parentId ? byId.get(cur.parentId) : undefined;
      }
      // Non-text shapes cannot be fully transparent
      if (!["TextLabel", "TextButton", "TextBox"].includes(picked.cls)) {
        expect(picked.transparency).toBeLessThan(1);
      }
    }

    // Regression counterexample #15: child of hidden panel must NOT be picked;
    // pixel-offset visible label MUST be picked
    const hiddenParentScene: SceneNode[] = [
      {
        id: "hiddenPanel", cls: "Frame", name: "Hidden", parentId: null,
        pos: { x: 0, y: 0 }, size: { x: 0.5, y: 0.5 }, color: "#15171f",
        transparency: 0, cornerRadius: 0, zindex: 1, initialVisible: false,
      },
      {
        id: "hiddenChildLabel", cls: "TextLabel", name: "InsideHidden", parentId: "hiddenPanel",
        pos: { x: 0, y: 0 }, size: { x: 1, y: 0.2 }, color: "#000000",
        transparency: 1, cornerRadius: 0, zindex: 2, text: "Hidden Title",
      },
      {
        id: "pixelLabel", cls: "TextLabel", name: "PixelBtn", parentId: null,
        pos: { x: 0.1, y: 0.1 }, size: { x: 0, y: 0 }, sizeOffset: { x: 180, y: 40 },
        color: "#000000", transparency: 1, cornerRadius: 0, zindex: 3, text: "Visible Pixel Label",
      },
    ];
    expect(pickOnboardingNode(hiddenParentScene)?.id).toBe("pixelLabel");
  });

  it("P13 (commit bbff82e + counterexample #11): gridLayoutFor row-fit theorem & layoutOrder fidelity", () => {
    const rng = makeRng(0xbbff82e);
    for (let t = 0; t < 150; t++) {
      const container: SceneNode = {
        id: "grid",
        cls: rng.pick(["Frame", "ScrollingFrame"] as const),
        name: "Grid",
        parentId: null,
        pos: { x: 0.1, y: 0.1 },
        size: { x: 0.8, y: 0.8 },
        color: "#15171f",
        transparency: 0,
        cornerRadius: 8,
        zindex: 1,
        layout: "grid",
        padding: rng.int(0, 32),
      };
      const childCount = rng.int(1, 30);
      const sx = Number((0.1 + rng.next() * 0.9).toFixed(2));
      const sy = Number((0.1 + rng.next() * 0.9).toFixed(2));
      const children: SceneNode[] = Array.from({ length: childCount }, (_, i) => ({
        id: `c_${i}`,
        cls: "Frame",
        name: `Cell${i}`,
        parentId: "grid",
        pos: { x: 0, y: 0 },
        size: { x: sx, y: sy },
        color: "#282933",
        transparency: 0,
        cornerRadius: 6,
        zindex: 2,
        layoutOrder: childCount - 1 - i,
      }));
      const scene = [container, ...children];
      const g = gridLayoutFor(container, scene);

      // Theorem: 3 * cellScale.x + 2 * padScale.x <= 1 (exact row scale never wraps)
      const totalRowScale = 3 * g.cellSize.scale.x + 2 * g.cellPadding.scale.x;
      expect(totalRowScale).toBeLessThanOrEqual(1);
      // For any realistic container width W >= 240px, 3 cells + 2 gaps fit within W
      const totalRowOffset = 3 * g.cellSize.offset.x + 2 * g.cellPadding.offset.x;
      expect(240 * totalRowScale + totalRowOffset).toBeLessThanOrEqual(240);
      expect(g.maxCells).toBe(3);
    }

    // Counterexample #11 regression: gridLayoutFor picks first child by layoutOrder, not raw array order
    const gridContainer: SceneNode = {
      id: "g", cls: "Frame", name: "G", parentId: null,
      pos: { x: 0, y: 0 }, size: { x: 1, y: 1 }, color: "#15171f",
      transparency: 0, cornerRadius: 0, zindex: 1, layout: "grid",
    };
    const bigLater: SceneNode = {
      id: "a", cls: "Frame", name: "A", parentId: "g",
      pos: { x: 0, y: 0 }, size: { x: 1, y: 1 }, color: "#282933",
      transparency: 0, cornerRadius: 0, zindex: 2, layoutOrder: 1,
    };
    const smallFirst: SceneNode = {
      id: "b", cls: "Frame", name: "B", parentId: "g",
      pos: { x: 0, y: 0 }, size: { x: 0.5, y: 0.5 }, color: "#282933",
      transparency: 0, cornerRadius: 0, zindex: 2, layoutOrder: 0,
    };
    const res = gridLayoutFor(gridContainer, [gridContainer, bigLater, smallFirst]);
    expect(res.cellSize.scale.x).toBeLessThan(0.2); // 0.5 * (1/3) ≈ 0.1666, not 0.3333
  });

  it("P15 (commits 5f1244b, 80e527d, a8b5e97): AI spec validator + composer determinism, node cap, and full export pipeline across 100 random specs", () => {
    const rng = makeRng(0x80e527d);
    for (let t = 0; t < 100; t++) {
      const screenType = rng.pick(SCREEN_TYPES);
      const rawSpec = {
        screenType,
        genre: rng.bool(0.8) ? rng.pick(GENRES) : "unknown",
        mood: rng.bool(0.8) ? rng.pick(MOODS) : "unknown",
        title: rng.str(60, true),
        primaryColor: rng.bool(0.6) ? rng.hex() : "bad-color",
        accentColor: rng.bool(0.6) ? rng.hex() : undefined,
        blocks: [
          {
            type: "menu-buttons",
            items: Array.from({ length: rng.int(0, 10) }, () => ({
              label: rng.str(25, true),
              intent: rng.pick(MENU_INTENTS),
            })),
          },
          {
            type: "game-pass-grid",
            passes: Array.from({ length: rng.int(0, 10) }, () => ({
              name: rng.str(25, true),
              price: `${rng.int(10, 999)} R$`,
            })),
          },
          { type: "item-grid", count: rng.int(-5, 99) },
          { type: "item-details" },
          { type: "stat-bar", stat: rng.pick(BAR_STATS), label: rng.str(20, true) },
          { type: "skill-bar", slots: rng.int(-2, 20), position: rng.pick(HUD_POSITIONS) },
          { type: "ultimate-meter", position: rng.pick(HUD_POSITIONS) },
          { type: "currency-display", currencies: [rng.str(20, true), rng.str(20, true)] },
          { type: "reward-calendar", days: rng.int(-1, 30) },
          { type: "setting-toggles", options: Array.from({ length: rng.int(0, 12) }, () => rng.str(30, true)) },
        ],
      };

      const parsed = parseGuiDesignSpec(rawSpec);
      expect(parsed.ok).toBe(true);
      if (!parsed.ok) continue;

      const s1 = composeScene(parsed.spec);
      const s2 = composeScene(parsed.spec);
      expect(s1).toEqual(s2); // pure determinism
      expect(s1.length).toBeGreaterThan(0);
      expect(s1.length).toBeLessThanOrEqual(COMPOSED_NODE_LIMIT);

      const sanitized = sanitizeScene(s1);
      expect(sanitized).not.toBeNull();
      expect(() => generateLuau(sanitized!)).not.toThrow();
      expect(() => sceneToRbxmx(sanitized!)).not.toThrow();
    }
  });

  it("P16 (counterexample #16): extractJsonObject recovers balanced JSON even with trailing prose braces", () => {
    const payloads = [
      'Here is your spec:\n```json\n{"screenType":"shop","blocks":[]}\n```\nNote: you can customize {colors} later.',
      'Prefix {not json} then {"screenType":"hud","title":"A } B { C","blocks":[]} trailing {prose}',
      '{"screenType":"main-menu","blocks":[{"type":"menu-buttons","items":[{"label":"Play {Now}","intent":"play"}]}]} done }',
    ];
    for (const p of payloads) {
      const obj = extractJsonObject(p) as { screenType?: string };
      expect(typeof obj.screenType).toBe("string");
    }
  });

  it("P18-P19 (counterexamples #8, #9, #10, #12): .rbxmx XML well-formedness, unique referents, ScreenBackground collision safety, and client/server parity across 120 scenes", () => {
    const rng = makeRng(0x9b8c7d6);
    for (let t = 0; t < 120; t++) {
      const scene = genValidScene(rng, 22);
      const xml = sceneToRbxmx(scene);

      // Zero XML 1.0 illegal control characters
      // eslint-disable-next-line no-control-regex
      expect(/[\x00-\x08\x0B\x0C\x0E-\x1F]/.test(xml)).toBe(false);

      // Strictly unique referents
      const refs = [...xml.matchAll(/referent="(RBX\d+)"/g)].map((m) => m[1]!);
      expect(new Set(refs).size).toBe(refs.length);

      // Balanced <Item ...> and </Item>
      const opens = (xml.match(/<Item\b/g) ?? []).length;
      const closes = (xml.match(/<\/Item>/g) ?? []).length;
      expect(opens).toBe(closes);

      // Every ColorSequence starts at 0 and ends at 1 monotonically
      for (const m of xml.matchAll(/<ColorSequence name="Color">([^<]+)<\/ColorSequence>/g)) {
        const nums = m[1]!.trim().split(/\s+/).map(Number);
        expect(nums.length % 5).toBe(0);
        const times: number[] = [];
        for (let i = 0; i < nums.length; i += 5) times.push(nums[i]!);
        expect(times[0]).toBe(0);
        expect(times[times.length - 1]).toBe(1);
        for (let i = 1; i < times.length; i++) {
          expect(times[i]!).toBeGreaterThanOrEqual(times[i - 1]!);
        }
      }

      // Client/server RemoteEvent & Teleport parity (even with cyclic orphan buttons added)
      const withOrphan: SceneNode[] = [
        ...scene,
        {
          id: "cyc_a", cls: "Frame", name: "CycA", parentId: "cyc_b",
          pos: { x: 0, y: 0 }, size: { x: 0.2, y: 0.2 }, color: "#15171f",
          transparency: 0, cornerRadius: 0, zindex: 1,
        },
        {
          id: "cyc_b", cls: "TextButton", name: "CycBtn", parentId: "cyc_a",
          pos: { x: 0, y: 0 }, size: { x: 0.2, y: 0.2 }, color: "#00a2ff",
          transparency: 0, cornerRadius: 0, zindex: 2, text: "Dead",
          action: { type: "remoteEvent", eventName: "DeadCycleEvent", argument: "never" },
        },
      ];
      const clientCode = generateLuau(withOrphan);
      const serverCode = generateServerLuau(withOrphan);
      const orphanXml = sceneToRbxmx(withOrphan);
      expect(clientCode).not.toContain("DeadCycleEvent");
      expect(serverCode ?? "").not.toContain("DeadCycleEvent");
      expect(orphanXml).not.toContain("DeadCycleEvent");
    }

    // Counterexample #8 regression: root child literally named "ScreenBackground" when rootGui has transparency < 1
    const bgCollisionScene: SceneNode[] = [
      {
        id: "root", cls: "ScreenGui", name: "Gui", parentId: null,
        pos: { x: 0, y: 0 }, size: { x: 1, y: 1 }, color: "#0c0e17",
        transparency: 0.2, cornerRadius: 0, zindex: 0,
      },
      {
        id: "realBtn", cls: "TextButton", name: "ScreenBackground", parentId: "root",
        pos: { x: 0.2, y: 0.2 }, size: { x: 0.2, y: 0.1 }, color: "#00a2ff",
        transparency: 0, cornerRadius: 6, zindex: 2, text: "Click",
        action: { type: "hideGui" },
      },
    ];
    const xml = sceneToRbxmx(bgCollisionScene);
    // Occurrence must be 2 (1 is the synthetic ScreenBackground backdrop Frame!)
    expect(xml).toContain("resolveNode({{&quot;ScreenBackground&quot;, 2}})");
  });

  it("P20-P22 (counterexamples #6 & Euler Tour theorem): duplicateSubtree, removeSubtree, reparentNode, and canReparent equivalence across 150 random trees", () => {
    const rng = makeRng(0x5ce9e123);
    for (let t = 0; t < 150; t++) {
      const scene = genValidScene(rng, 20);
      const idx = indexScene(scene);

      // Equivalence theorem: indexScene.canReparent(a, b) === (reparentNode(scene, a, b) !== scene)
      for (let q = 0; q < 15; q++) {
        const a = rng.pick(scene);
        const b = rng.pick(scene);
        const fast = idx.canReparent(a.id, b.id);
        const next = reparentNode(scene, a.id, b.id);
        expect(fast).toBe(next !== scene);
        if (next !== scene) {
          // Result must remain acyclic!
          const nextIdx = indexScene(next);
          for (const n of next) {
            const anc = nextIdx.ancestorsOf(n.id);
            expect(anc.has(n.id)).toBe(true);
            expect(anc.size).toBeLessThanOrEqual(next.length);
          }
        }
      }

      // duplicateSubtree preserves child relative pos & internal zindex layering, deep-clones transition
      const target = rng.pick(scene);
      const dup = duplicateSubtree(scene, target.id);
      expect(dup).not.toBeNull();
      if (dup) {
        const origIds = new Set(scene.map((n) => n.id));
        const maxOrigZ = Math.max(...scene.map((n) => n.zindex));
        for (const cloned of dup.nodes) {
          expect(origIds.has(cloned.id)).toBe(false);
          expect(cloned.zindex).toBeGreaterThan(maxOrigZ);
        }
        // Children keep exact relative pos from original (only root shifts +0.03)
        if (dup.nodes.length > 1) {
          const origKids = orderedChildren(scene, target.id);
          const clonedKids = orderedChildren(dup.nodes, dup.newId);
          expect(clonedKids.length).toBe(origKids.length);
          for (let i = 0; i < origKids.length; i++) {
            expect(clonedKids[i]!.pos).toEqual(origKids[i]!.pos);
          }
        }
      }

      // removeSubtree removes node + all descendants & clears dangling targetIds
      if (scene.length > 1) {
        const victim = scene[rng.int(1, scene.length - 1)]!;
        const after = removeSubtree(scene, victim.id);
        const remainingIds = new Set(after.map((n) => n.id));
        expect(remainingIds.has(victim.id)).toBe(false);
        for (const n of after) {
          if (n.parentId) expect(remainingIds.has(n.parentId)).toBe(true);
          if (
            n.action &&
            (n.action.type === "show" || n.action.type === "hide" || n.action.type === "toggle") &&
            n.action.targetId
          ) {
            // Any action targeting a removed node must have been cleared
            expect(remainingIds.has(n.action.targetId)).toBe(true);
          }
        }
      }
    }
  });

  it("P23-P24 (counterexamples #5 & #14 + reorderSibling): tweenBody preserves pixel offsets, starterUnlockKey never produces degenerate '-', and reorderSibling moves siblings cleanly", () => {
    // Counterexample #5: pixel-offset panel with size {0, 0} must not collapse to UDim2.fromScale(0, 0)
    const pixelPanelScene: SceneNode[] = [
      {
        id: "root", cls: "ScreenGui", name: "Gui", parentId: null,
        pos: { x: 0, y: 0 }, size: { x: 1, y: 1 }, color: "#0c0e17",
        transparency: 1, cornerRadius: 0, zindex: 0,
      },
      {
        id: "panel", cls: "Frame", name: "Popup", parentId: "root",
        pos: { x: 0.5, y: 0.5 }, posOffset: { x: -150, y: -100 },
        size: { x: 0, y: 0 }, sizeOffset: { x: 300, y: 200 },
        color: "#15171f", transparency: 0, cornerRadius: 12, zindex: 2,
      },
      {
        id: "btn", cls: "TextButton", name: "Open", parentId: "root",
        pos: { x: 0.1, y: 0.1 }, size: { x: 0.2, y: 0.1 }, color: "#00a2ff",
        transparency: 0, cornerRadius: 8, zindex: 3, text: "Open",
        action: { type: "show", targetId: "panel", transition: { style: "scale", duration: 0.2 } },
      },
    ];
    const luau = generateLuau(pixelPanelScene);
    const rbxmx = sceneToRbxmx(pixelPanelScene);
    expect(luau).toContain("UDim2.new(0, 300, 0, 200)");
    expect(luau).toContain("UDim2.new(0, 150, 0, 100)");
    expect(rbxmx).toContain("UDim2.new(0, 300, 0, 200)");

    // Counterexample #14: starterUnlockKey fuzzing
    for (const bad of ["", "---", "../", "///", "中文", "   "]) {
      const key = starterUnlockKey(bad);
      expect(key).toMatch(/^pro:starter:[a-z0-9][a-z0-9_-]*[a-z0-9]$/);
    }

    // Pure invariants: placeIdError, normalizeGradientStops, luauString, reorderSibling
    expect(placeIdError("9007199254740991")).toBeNull();
    expect(placeIdError("9007199254740992")).not.toBeNull();
    expect(normalizeGradientStops([{ at: 0.8, color: "#112233" }, { at: -5, color: "#445566" }, { at: NaN, color: "#778899" }])).toEqual([
      { at: 0, color: "#445566" },
      { at: 0.8, color: "#112233" },
      { at: 1, color: "#112233" },
    ]);
    expect(luauString("a\0b\x07c")).toBe('"a\\000b\\007c"');

    // Sibling reorder changes layoutOrder so orderedChildren reflects the move
    const s = genValidScene(makeRng(77), 8);
    const kids = orderedChildren(s, "root");
    if (kids.length >= 2) {
      const moved = reorderSibling(s, kids[0]!.id, kids[1]!.id, "after");
      const afterKids = orderedChildren(moved, "root");
      expect(afterKids[0]!.id).toBe(kids[1]!.id);
      expect(afterKids[1]!.id).toBe(kids[0]!.id);
    }

    // Known mathematical counterexample documented for Bruce:
    // setAnchorPreservingPosition drifts 0.01 on (0 -> 0.5 -> 0) when size.x = 0.35 due to 2-decimal roundScale
    const origNode = { pos: { x: 0.2, y: 0.2 }, size: { x: 0.35, y: 0.25 } };
    const mid = setAnchorPreservingPosition(origNode, { x: 0.5, y: 0.5 });
    const back = setAnchorPreservingPosition({ ...origNode, ...mid }, { x: 0, y: 0 });
    expect(Math.abs(back.pos.x - origNode.pos.x)).toBeCloseTo(0.01, 5);
  });

  it("collectRemoteEventBindings & collectTeleportPlaceIds deduplicate cleanly across arbitrary scenes", () => {
    const rng = makeRng(0xabcdef);
    for (let t = 0; t < 50; t++) {
      const scene = genValidScene(rng, 25);
      const bindings = collectRemoteEventBindings(scene);
      const eventNames = bindings.map((b) => b.eventName);
      expect(new Set(eventNames).size).toBe(eventNames.length);
      for (const b of bindings) {
        expect(new Set(b.arguments).size).toBe(b.arguments.length);
      }
      const placeIds = collectTeleportPlaceIds(scene);
      expect(new Set(placeIds).size).toBe(placeIds.length);
    }
  });
});
