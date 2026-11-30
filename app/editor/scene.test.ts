import { describe, expect, it } from "vitest";
import type { SceneNode } from "./catalog";
import {
  applyPreviewAction,
  createPreviewVisibility,
  createNode,
  duplicateSubtree,
  generateLuau,
  luauIdentifierBase,
  orderedChildren,
  reparentNode,
  reorderSibling,
  removeSubtree,
  previewActionNotice,
} from "./scene";

const node = (overrides: Partial<SceneNode>): SceneNode => ({
  id: "node",
  cls: "Frame",
  name: "Node",
  parentId: null,
  pos: { x: 0, y: 0 },
  size: { x: 1, y: 1 },
  color: "#000000",
  transparency: 0,
  cornerRadius: 0,
  zindex: 1,
  ...overrides,
});

function actionScene(action: NonNullable<SceneNode["action"]>): SceneNode[] {
  return [
    node({ id: "root", cls: "ScreenGui", name: "Gui" }),
    node({
      id: "panel",
      cls: "Frame",
      name: "Panel",
      parentId: "root",
      initialVisible: false,
    }),
    node({
      id: "button",
      cls: "TextButton",
      name: "Button",
      parentId: "root",
      text: "GO",
      action,
    }),
  ];
}

describe("button actions", () => {
  it("fires valid Teleport requests through one internal RemoteEvent lookup", () => {
    const scene = actionScene({ type: "teleport", placeId: "123" });
    scene.push(node({
      id: "second-button",
      cls: "TextButton",
      name: "Second",
      parentId: "root",
      action: { type: "teleport", placeId: "456" },
    }));

    const code = generateLuau(scene);

    expect(code).toContain('local rgm = ReplicatedStorage:WaitForChild("RGM")');
    expect(code.match(/WaitForChild\("TeleportRequest"\)/g)).toHaveLength(1);
    expect(code).toContain('teleportRequest:FireServer("123")');
    expect(code).toContain('teleportRequest:FireServer("456")');
  });

  it("does not wire a skipped duplicate-id Teleport button", () => {
    const scene = actionScene({ type: "teleport", placeId: "123" });
    scene.push(node({
      id: "button",
      cls: "TextButton",
      name: "Duplicate",
      parentId: "root",
      action: { type: "teleport", placeId: "456" },
    }));

    const code = generateLuau(scene);

    expect(code).toContain('teleportRequest:FireServer("123")');
    expect(code).not.toContain('teleportRequest:FireServer("456")');
    expect(code.match(/\.Activated:Connect/g)).toHaveLength(1);
  });

  it("ignores malformed runtime Teleport actions", () => {
    const scene = actionScene({ type: "teleport", placeId: "01" } as NonNullable<SceneNode["action"]>);

    const code = generateLuau(scene);

    expect(code).not.toContain("TeleportRequest");
    expect(code).not.toContain("FireServer");
  });

  it.each([
    ["show", "panel.Visible = true"],
    ["hide", "panel.Visible = false"],
    ["toggle", "panel.Visible = not panel.Visible"],
  ] as const)("generates %s panel behavior", (type, statement) => {
    const code = generateLuau(actionScene({ type, targetId: "panel" }));

    expect(code).toContain("panel.Visible = false");
    expect(code).toContain("button.Activated:Connect(function()");
    expect(code).toContain(statement);
  });

  it("generates hide-GUI behavior", () => {
    const code = generateLuau(actionScene({ type: "hideGui" }));

    expect(code).toContain("gui.Enabled = false");
  });

  it("does not generate an invalid target action", () => {
    const code = generateLuau(actionScene({ type: "show", targetId: "missing" }));

    expect(code).not.toContain("Activated:Connect");
  });

  it("looks up each remote once and fires from every remote button", () => {
    const scene = actionScene({ type: "remoteEvent", eventName: "ShopAction", argument: "buy_sword" });
    scene.push(node({
      id: "second-button",
      cls: "TextButton",
      name: "Second",
      parentId: "root",
      action: { type: "remoteEvent", eventName: "ShopAction", argument: 'buy"shield' },
    }));

    const code = generateLuau(scene);

    expect(code).toContain('local ReplicatedStorage = game:GetService("ReplicatedStorage")');
    expect(code).toContain('local remotes = ReplicatedStorage:WaitForChild("Remotes")');
    expect(code.match(/local remote0 = remotes:WaitForChild\("ShopAction"\)/g)).toHaveLength(1);
    expect(code).toContain('remote0:FireServer("buy_sword")');
    expect(code).toContain('remote0:FireServer("buy\\"shield")');
    expect(code.match(/remote0:FireServer/g)).toHaveLength(2);
    expect(code).not.toContain('Instance.new("RemoteEvent")');
  });

  it("wires only the first emitted TextButton when node ids are duplicated", () => {
    const scene = actionScene({ type: "remoteEvent", eventName: "ShopAction", argument: "first" });
    scene.push(node({
      id: "button",
      cls: "TextButton",
      name: "Duplicate",
      parentId: "root",
      action: { type: "remoteEvent", eventName: "ShopAction", argument: "second" },
    }));

    const code = generateLuau(scene);

    expect(code).toContain('remote0:FireServer("first")');
    expect(code).not.toContain('remote0:FireServer("second")');
    expect(code.match(/\.Activated:Connect/g)).toHaveLength(1);
  });

  it("does not look up a different event from a skipped duplicate id", () => {
    const scene = actionScene({ type: "remoteEvent", eventName: "ShopAction", argument: "first" });
    scene.push(node({
      id: "button",
      cls: "TextButton",
      name: "Duplicate",
      parentId: "root",
      action: { type: "remoteEvent", eventName: "AdminAction", argument: "second" },
    }));

    const code = generateLuau(scene);

    expect(code).toContain('remotes:WaitForChild("ShopAction")');
    expect(code).toContain('remote0:FireServer("first")');
    expect(code).not.toContain("AdminAction");
    expect(code).not.toContain('FireServer("second")');
  });

  it.each([
    { type: "remoteEvent", argument: "buy_sword" },
    { type: "remoteEvent", eventName: "ShopAction" },
    { type: "remoteEvent", eventName: " ShopAction ", argument: "buy_sword" },
    { type: "remoteEvent", eventName: "Shop-Action", argument: "buy_sword" },
    { type: "remoteEvent", eventName: "ShopAction", argument: "x".repeat(201) },
  ])("ignores malformed runtime remote action %#", (action) => {
    const scene = actionScene(action as NonNullable<SceneNode["action"]>);

    expect(() => generateLuau(scene)).not.toThrow();
    const code = generateLuau(scene);
    expect(code).not.toContain("ReplicatedStorage");
    expect(code).not.toContain("FireServer");
  });

  it("does not emit remote services for visibility-only actions", () => {
    const code = generateLuau(actionScene({ type: "toggle", targetId: "panel" }));

    expect(code).toContain("panel.Visible = not panel.Visible");
    expect(code).not.toContain("ReplicatedStorage");
  });
});

describe("transition tweens", () => {
  it("emits a scale tween for a show action with a scale transition", () => {
    const code = generateLuau(
      actionScene({
        type: "show",
        targetId: "panel",
        transition: { style: "scale", duration: 0.25 },
      }),
    );
    expect(code).toContain('local TweenService = game:GetService("TweenService")');
    expect(code).toContain("TweenService:Create(panel");
    expect(code).toContain("panel.Visible = true");
    expect(code).toContain("panel.Size = UDim2.fromScale(0.5, 0.5)");
    expect(code).toContain("{Size = UDim2.fromScale(1, 1)}");
    expect(code).toContain("TweenInfo.new(0.25");
    expect(code).toContain("tw:Play()");
  });

  it("hides and restores Size when a hide+scale tween completes", () => {
    const code = generateLuau(
      actionScene({
        type: "hide",
        targetId: "panel",
        transition: { style: "scale", duration: 0.2 },
      }),
    );
    expect(code).toContain("tw.Completed:Connect(function()");
    expect(code).toContain("{Size = UDim2.fromScale(0.5, 0.5)}");
    expect(code).toContain("panel.Size = UDim2.fromScale(1, 1)");
    expect(code).toContain("tw:Play()");
  });

  it("emits a slide tween on Position", () => {
    const code = generateLuau(
      actionScene({
        type: "show",
        targetId: "panel",
        transition: { style: "slide", duration: 0.3, direction: "left" },
      }),
    );
    expect(code).toContain("panel.Visible = true");
    expect(code).toContain("panel.Position = UDim2.fromScale(-0.2, 0)");
    expect(code).toContain("{Position = UDim2.fromScale(0, 0)}");
  });

  it("does not emit TweenService without a transition", () => {
    const code = generateLuau(actionScene({ type: "show", targetId: "panel" }));
    expect(code).not.toContain("TweenService");
    expect(code).toContain("panel.Visible = true");
  });
});

describe("gradient", () => {
  it("emits a multi-stop ColorSequence with rotation", () => {
    const code = generateLuau([
      node({ id: "root", cls: "ScreenGui", name: "Gui" }),
      node({
        id: "panel",
        cls: "Frame",
        name: "Panel",
        parentId: "root",
        gradient: {
          stops: [
            { at: 0, color: "#141a2e" },
            { at: 0.5, color: "#00a2ff" },
            { at: 1, color: "#0b0d14" },
          ],
          rotation: 90,
        },
      }),
    ]);
    expect(code).toContain('local panel_grad = Instance.new("UIGradient")');
    expect(code).toContain("ColorSequenceKeypoint.new(0, Color3.fromRGB(20, 26, 46))");
    expect(code).toContain("ColorSequenceKeypoint.new(0.5, Color3.fromRGB(0, 162, 255))");
    expect(code).toContain("ColorSequenceKeypoint.new(1, Color3.fromRGB(11, 13, 20))");
    expect(code).toContain("panel_grad.Rotation = 90");
  });
});

describe("responsive Luau geometry", () => {
  it("exports offsets, anchor, aspect ratio, and size constraints", () => {
    const code = generateLuau([
      node({ id: "root", cls: "ScreenGui", name: "Gui" }),
      node({
        id: "panel",
        parentId: "root",
        pos: { x: 0.5, y: 0.25 },
        posOffset: { x: 12, y: -4 },
        size: { x: 0.4, y: 0.2 },
        sizeOffset: { x: 20, y: 10 },
        anchor: { x: 0.5, y: 1 },
        aspectRatio: 1.778,
        minSize: { x: 320, y: 180 },
        maxSize: { x: 960, y: 540 },
      }),
    ]);

    expect(code).toContain("node.Position = UDim2.new(0.5, 12, 0.25, -4)");
    expect(code).toContain("node.Size = UDim2.new(0.4, 20, 0.2, 10)");
    expect(code).toContain("node.AnchorPoint = Vector2.new(0.5, 1)");
    expect(code).toContain('local node_aspect = Instance.new("UIAspectRatioConstraint")');
    expect(code).toContain("node_aspect.AspectRatio = 1.778");
    expect(code).toContain("node_aspect.DominantAxis = Enum.DominantAxis.Width");
    expect(code).toContain('local node_size = Instance.new("UISizeConstraint")');
    expect(code).toContain("node_size.MinSize = Vector2.new(320, 180)");
    expect(code).toContain("node_size.MaxSize = Vector2.new(960, 540)");
  });

  it("exports scale-only geometry without constraint instances", () => {
    const code = generateLuau([
      node({ id: "root", cls: "ScreenGui", name: "Gui" }),
      node({ id: "panel", parentId: "root", pos: { x: 0.2, y: 0.3 }, size: { x: 0.4, y: 0.5 } }),
    ]);

    expect(code).toContain("node.Position = UDim2.new(0.2, 0, 0.3, 0)");
    expect(code).toContain("node.Size = UDim2.new(0.4, 0, 0.5, 0)");
    expect(code).not.toContain("UIAspectRatioConstraint");
    expect(code).not.toContain("UISizeConstraint");
    expect(code).not.toContain("AnchorPoint");
  });
});

describe("visual asset Luau", () => {
  it("exports image, rotation, text, and stroke properties", () => {
    const code = generateLuau([
      node({ id: "root", cls: "ScreenGui", name: "Gui" }),
      node({
        id: "image",
        cls: "ImageLabel",
        name: "Icon",
        parentId: "root",
        image: "rbxassetid://1818",
        imageColor: "#12abef",
        rotation: 15,
        stroke: {
          color: "#010203",
          transparency: 0.25,
          thickness: 2,
        },
      }),
      node({
        id: "label",
        cls: "TextLabel",
        name: "Title",
        parentId: "root",
        text: "TITLE",
        textScaled: true,
        textWrapped: true,
      }),
    ]);

    expect(code).toContain('icon.Image = "rbxassetid://1818"');
    expect(code).toContain(
      "icon.ImageColor3 = Color3.fromRGB(18, 171, 239)"
    );
    expect(code).toContain("icon.Rotation = 15");
    expect(code).toContain('local icon_stroke = Instance.new("UIStroke")');
    expect(code).toContain(
      "icon_stroke.Color = Color3.fromRGB(1, 2, 3)"
    );
    expect(code).toContain("icon_stroke.Transparency = 0.25");
    expect(code).toContain("icon_stroke.Thickness = 2");
    expect(code).toContain("icon_stroke.Parent = icon");
    expect(code).toContain("title.TextScaled = true");
    expect(code).toContain("title.TextWrapped = true");
  });
});

describe("scene action state", () => {
  it("clears actions that target a deleted subtree", () => {
    const scene = actionScene({ type: "show", targetId: "panel" });

    const remaining = removeSubtree(scene, "panel");

    expect(remaining.find((item) => item.id === "button")?.action).toBeUndefined();
  });

  it("applies preview actions without mutating the scene", () => {
    const scene = actionScene({ type: "toggle", targetId: "panel" });
    const initial = createPreviewVisibility(scene);

    const next = applyPreviewAction(scene, initial, "button");

    expect(initial.panel).toBe(false);
    expect(next.panel).toBe(true);
    expect(scene.find((item) => item.id === "panel")?.initialVisible).toBe(false);
  });

  it("hides the root GUI in preview", () => {
    const scene = actionScene({ type: "hideGui" });

    const next = applyPreviewAction(scene, createPreviewVisibility(scene), "button");

    expect(next.root).toBe(false);
  });

  it("returns the same preview visibility reference for a remote action", () => {
    const scene = actionScene({ type: "remoteEvent", eventName: "ShopAction", argument: "buy_sword" });
    const visibility = createPreviewVisibility(scene);

    expect(applyPreviewAction(scene, visibility, "button")).toBe(visibility);
  });

  it("keeps remote actions when their argument matches a deleted node id", () => {
    const scene = actionScene({ type: "remoteEvent", eventName: "ShopAction", argument: "panel" });

    const remaining = removeSubtree(scene, "panel");

    expect(remaining.find((item) => item.id === "button")?.action).toEqual({
      type: "remoteEvent",
      eventName: "ShopAction",
      argument: "panel",
    });
  });

  it("keeps Teleport actions when their Place ID matches a deleted node id", () => {
    const scene = actionScene({ type: "teleport", placeId: "123" });
    scene.find((item) => item.id === "panel")!.id = "123";

    const remaining = removeSubtree(scene, "123");

    expect(remaining.find((item) => item.id === "button")?.action).toEqual({
      type: "teleport",
      placeId: "123",
    });
  });

  it("returns a non-live Preview notice for Teleport actions", () => {
    const scene = actionScene({ type: "teleport", placeId: "123" });
    const visibility = createPreviewVisibility(scene);

    expect(applyPreviewAction(scene, visibility, "button")).toBe(visibility);
    expect(previewActionNotice(scene, "button")).toBe(
      "Teleport to Place 123. Preview does not run live teleports."
    );
  });

  it("deep-clones RemoteEvent actions when duplicating a button", () => {
    const scene = actionScene({ type: "remoteEvent", eventName: "ShopAction", argument: "buy_sword" });

    const result = duplicateSubtree(scene, "button");
    const sourceAction = scene.find((item) => item.id === "button")!.action;
    const cloneAction = result?.nodes[0].action;

    expect(cloneAction).toEqual(sourceAction);
    expect(cloneAction).not.toBe(sourceAction);
  });

  it("deep-clones Teleport actions when duplicating a button", () => {
    const scene = actionScene({ type: "teleport", placeId: "123" });

    const result = duplicateSubtree(scene, "button");
    const sourceAction = scene.find((item) => item.id === "button")!.action;
    const cloneAction = result?.nodes[0].action;

    expect(cloneAction).toEqual(sourceAction);
    expect(cloneAction).not.toBe(sourceAction);
  });

  it("deep-clones stroke data when duplicating a node", () => {
    const source = node({
      stroke: { color: "#123456", transparency: 0.5, thickness: 3 },
    });

    const result = duplicateSubtree([source], source.id);
    const cloneStroke = result?.nodes[0].stroke;

    expect(cloneStroke).toEqual(source.stroke);
    expect(cloneStroke).not.toBe(source.stroke);
    if (!cloneStroke) throw new Error("Expected duplicated stroke");
    cloneStroke.color = "#ffffff";
    expect(source.stroke?.color).toBe("#123456");
  });
});

describe("hierarchy mutations", () => {
  const hierarchyScene = (): SceneNode[] => [
    node({ id: "root", cls: "ScreenGui", name: "Gui", layoutOrder: 0 }),
    node({ id: "left", cls: "Frame", name: "Left", parentId: "root", layoutOrder: 0 }),
    node({ id: "right", cls: "Frame", name: "Right", parentId: "root", layoutOrder: 1 }),
    node({
      id: "first",
      cls: "TextButton",
      name: "First",
      parentId: "left",
      layoutOrder: 0,
      action: { type: "show", targetId: "right" },
    }),
    node({ id: "second", cls: "TextLabel", name: "Second", parentId: "left", layoutOrder: 1 }),
    node({ id: "nested", cls: "Frame", name: "Nested", parentId: "first", layoutOrder: 0 }),
    node({ id: "right-child", cls: "TextLabel", name: "RightChild", parentId: "right" }),
  ];

  it("reparents a node into a container and preserves its action", () => {
    const moved = reparentNode(hierarchyScene(), "first", "right");
    const first = moved.find((item) => item.id === "first");

    expect(first?.parentId).toBe("right");
    expect(first?.layoutOrder).toBe(1);
    expect(first?.action).toEqual({ type: "show", targetId: "right" });
  });

  it.each([
    ["non-container", "first", "second"],
    ["itself", "left", "left"],
    ["its descendant", "left", "nested"],
    ["the root", "root", "right"],
  ])("rejects moving a node onto %s", (_label, id, parentId) => {
    const scene = hierarchyScene();

    expect(reparentNode(scene, id, parentId)).toBe(scene);
  });

  it("reorders siblings and normalizes layout order", () => {
    const scene = hierarchyScene();

    const reordered = reorderSibling(scene, "second", "first", "before");

    expect(orderedChildren(reordered, "left").map((item) => item.id)).toEqual([
      "second",
      "first",
    ]);
    expect(orderedChildren(reordered, "left").map((item) => item.layoutOrder)).toEqual([0, 1]);
  });

  it("rejects reordering nodes from different parents", () => {
    const scene = hierarchyScene();

    expect(reorderSibling(scene, "first", "right", "after")).toBe(scene);
  });

  it("orders equal or missing layout values by stable scene order", () => {
    const scene = hierarchyScene().map((item) =>
      item.id === "first" || item.id === "second"
        ? { ...item, layoutOrder: undefined }
        : item
    );

    expect(orderedChildren(scene, "left").map((item) => item.id)).toEqual([
      "first",
      "second",
    ]);
  });

  it("exports explicit LayoutOrder", () => {
    const code = generateLuau(hierarchyScene());

    expect(code).toContain("left.LayoutOrder = 0");
    expect(code).toContain("second.LayoutOrder = 1");
  });

  it("normalizes duplicate LayoutOrder values during export", () => {
    const scene = hierarchyScene().map((item) =>
      item.id === "second" ? { ...item, layoutOrder: 0 } : item
    );

    const code = generateLuau(scene);

    expect(code).toContain("first.LayoutOrder = 0");
    expect(code).toContain("second.LayoutOrder = 1");
  });

  it("appends a duplicated subtree after its siblings", () => {
    const scene = hierarchyScene().map((item) =>
      item.id === "first"
        ? {
            ...item,
            posOffset: { x: 1, y: 2 },
            sizeOffset: { x: 3, y: 4 },
            anchor: { x: 0.5, y: 1 },
            minSize: { x: 100, y: 50 },
            maxSize: { x: 500, y: 250 },
          }
        : item
    );

    const result = duplicateSubtree(scene, "first");
    const combined = result ? [...scene, ...result.nodes] : scene;
    const source = scene.find((item) => item.id === "first")!;
    const clone = result?.nodes.find((item) => item.id === result.newId)!;

    clone.posOffset!.x = 99;
    clone.sizeOffset!.x = 99;
    clone.anchor!.x = 0;
    clone.minSize!.x = 0;
    clone.maxSize!.x = 0;

    expect(orderedChildren(combined, "left").at(-1)?.id).toBe(result?.newId);
    expect(source.posOffset?.x).toBe(1);
    expect(source.sizeOffset?.x).toBe(3);
    expect(source.anchor?.x).toBe(0.5);
    expect(source.minSize?.x).toBe(100);
    expect(source.maxSize?.x).toBe(500);
  });

  it("appends a new node after siblings without explicit order", () => {
    const scene = hierarchyScene().map((item) =>
      item.parentId === "left" ? { ...item, layoutOrder: undefined } : item
    );

    const created = createNode("TextLabel", scene, "left");

    expect(orderedChildren([...scene, created], "left").at(-1)?.id).toBe(created.id);
  });
});

describe("Luau variable names", () => {
  it.each([
    ["Play", "TextButton", "play"],
    ["SettingsPanel", "Frame", "settingsPanel"],
    ["VIP Pass", "Frame", "vipPass"],
    ["HPBar", "Frame", "hpBar"],
    ["GAME_TITLE", "TextLabel", "gameTitle"],
    ["close-button", "TextButton", "closeButton"],
    ["Day 1", "TextLabel", "day1"],
    ["1st Place", "TextLabel", "textLabel1stPlace"],
    ["商店", "Frame", "frame"],
    ["   ", "TextButton", "textButton"],
  ] as const)("names %j (%s) as %s", (name, cls, expected) => {
    expect(luauIdentifierBase(name, cls)).toBe(expected);
  });

  const namedScene = (names: string[]): SceneNode[] => [
    node({ id: "root", cls: "ScreenGui", name: "Gui" }),
    ...names.map((name, i) => node({ id: `n${i}`, name, parentId: "root" })),
  ];
  const declaredNodeVars = (code: string) =>
    [...code.matchAll(/^local (\S+) = Instance\.new\("(?!UI)[A-Za-z]+"\)$/gm)]
      .map((m) => m[1])
      .filter((v) => v !== "gui" && v !== "gui_bg");

  it("names variables after instances and numbers repeats in export order", () => {
    const code = generateLuau(namedScene(["Slot", "Slot", "Slot", "Day 1", "Day 1"]));

    expect(declaredNodeVars(code)).toEqual(["slot", "slot2", "slot3", "day1", "day1_2"]);
    expect(code).not.toMatch(/\bel\d+\b/);
  });

  it("never shadows keywords, script locals, remotes, or globals", () => {
    const code = generateLuau(
      namedScene(["Gui", "Player", "End", "Game", "Remote0", "Tw", "Script", "Game"])
    );

    expect(declaredNodeVars(code)).toEqual([
      "guiFrame",
      "playerFrame",
      "endFrame",
      "gameFrame",
      "remote0Frame",
      "twFrame",
      "scriptFrame",
      "gameFrame2",
    ]);
  });

  it("names a reserved-word button after its class", () => {
    const code = generateLuau([
      node({ id: "root", cls: "ScreenGui", name: "Gui" }),
      node({ id: "b", cls: "TextButton", name: "Settings", parentId: "root", text: "SETTINGS" }),
      node({ id: "t", cls: "TextLabel", name: "Time", parentId: "root", text: "0:30" }),
    ]);

    expect(code).toContain('local settingsButton = Instance.new("TextButton")');
    expect(code).toContain('local timeLabel = Instance.new("TextLabel")');
  });

  it("emits only valid, unique Luau identifiers for a whole template", () => {
    const names = ["Main Menu", "PLAY", "Settings", "Settings", "Ünïcode", "4", "a".repeat(80)];
    const vars = declaredNodeVars(generateLuau(namedScene(names)));

    expect(vars).toHaveLength(names.length);
    expect(new Set(vars).size).toBe(vars.length);
    for (const v of vars) expect(v).toMatch(/^[A-Za-z][A-Za-z0-9_]{0,44}$/);
  });

  it("wires button handlers to the named variables", () => {
    const code = generateLuau([
      node({ id: "root", cls: "ScreenGui", name: "Gui" }),
      node({ id: "panel", name: "SettingsPanel", parentId: "root", initialVisible: false }),
      node({
        id: "btn",
        cls: "TextButton",
        name: "Settings Button",
        parentId: "root",
        text: "SETTINGS",
        action: { type: "toggle", targetId: "panel" },
      }),
    ]);

    expect(code).toContain('local settingsButton = Instance.new("TextButton")');
    expect(code).toContain("settingsButton.Activated:Connect(function()");
    expect(code).toContain("settingsPanel.Visible = not settingsPanel.Visible");
  });
});
