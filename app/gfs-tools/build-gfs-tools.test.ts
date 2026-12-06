import { describe, expect, it } from "vitest";
import { buildGfsTools, TOOLS } from "../../scripts/build-gfs-tools.mjs";

describe("build-gfs-tools (React 18 UMD bundle safety)", () => {
  it("builds all 8 GeFeiSites tools without React 19 jsx-runtime symbols or null media URLs", async () => {
    const results = await buildGfsTools({ write: false });
    expect(results).toHaveLength(TOOLS.length);
    expect(results.map((r) => r.key).sort()).toEqual([
      "avatar-gallery",
      "gamepass-icon-maker",
      "gui-editor",
      "pro-hub",
      "shirt-template-maker",
      "shirt-tester",
      "thumbnail-maker",
      "ui-sizer",
    ]);

    for (const tool of results) {
      expect(tool.js.length).toBeGreaterThan(0);
      expect(tool.js.length).toBeLessThan(380000);
      expect(tool.js).not.toContain("react.transitional.element");
      expect(tool.js).not.toMatch(/url\s*:\s*null/);
      expect(tool.js).not.toMatch(/src\s*:\s*null/);
      expect(tool.js).toContain("window.React.createElement");
    }
  }, 30_000);
});
