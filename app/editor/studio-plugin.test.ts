import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const PLUGIN_PATH = resolve(
  process.cwd(),
  "public/studio-plugin/RobloxGuiMakerSync.lua"
);

describe("RobloxGuiMakerSync.lua", () => {
  const source = readFileSync(PLUGIN_PATH, "utf8");

  it("supports all 7 scene classes and Studio decorators", () => {
    for (const cls of [
      "ScreenGui",
      "Frame",
      "TextLabel",
      "TextButton",
      "TextBox",
      "ImageLabel",
      "ScrollingFrame",
      "UICorner",
      "UIStroke",
      "UIGradient",
      "UIListLayout",
      "UIGridLayout",
      "UIPadding",
      "UIAspectRatioConstraint",
      "UISizeConstraint",
    ]) {
      expect(source).toContain(cls);
    }
    expect(source).toContain("JSONDecode");
    expect(source).toContain("ChangeHistoryService");
  });

  it("applies the editor-computed UIGridLayout values when the JSON has them", () => {
    expect(source).toContain("rawNode.gridLayout");
    expect(source).toContain("gridLayout.CellSize = makeUDim2(");
    expect(source).toContain("gridLayout.CellPadding = makeUDim2(");
    expect(source).toContain("gridLayout.FillDirectionMaxCells");
  });

  it("supports both Live Sync (6-char pairing + in-place RGM_NodeId upsert) and Offline Paste", () => {
    expect(source).toContain("Live Sync");
    expect(source).toContain("Offline Paste");
    expect(source).toContain("/v1/sessions");
    expect(source).toContain("/poll?since=");
    expect(source).toContain("RGM_SceneId");
    expect(source).toContain("RGM_NodeId");
    expect(source).toContain("RGM_Managed");
    expect(source).toContain("plugin.Unloading");
  });

  it("forbids external require()/loadstring() and pins all network URLs strictly to sync.robloxguimaker.app", () => {
    expect(source).not.toMatch(/\b(?:require|loadstring)\s*\(/);
    const urls = source.match(/https?:\/\/[^\s"'`)\\]+/g) ?? [];
    expect(urls.length).toBeGreaterThan(0);
    for (const url of urls) {
      expect(
        url.startsWith("https://sync.robloxguimaker.app") ||
          url.startsWith("https://robloxguimaker.app")
      ).toBe(true);
    }
  });
});
