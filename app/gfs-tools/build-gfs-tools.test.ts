import { describe, expect, it } from "vitest";
import { buildGfsTools, GFS_LOGO_SRC, TOOLS } from "../../scripts/build-gfs-tools.mjs";

describe("build-gfs-tools (React 18 UMD bundle safety)", () => {
  it("builds all 8 GeFeiSites tools without React 19 jsx-runtime symbols, null media URLs, or Next-only asset paths", async () => {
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
      expect(tool.js).not.toContain('"/logo.png"');
      expect(tool.js).not.toContain('"/zh/editor"');
      expect(tool.js).not.toMatch(/\bGFS\b/);
      expect(tool.js).not.toMatch(/\bGF\?(?!\.)/);
      expect(tool.js).toContain("window.React.createElement");
    }

    const editorBundle = results.find((r) => r.key === "gui-editor");
    expect(editorBundle?.js).toContain(GFS_LOGO_SRC);
    expect(editorBundle?.js).toContain("inspector-props");
    expect(editorBundle?.js).toContain("inspector-empty");
    expect(editorBundle?.js).toContain('toolbar-auth');
    expect(editorBundle?.html).toContain('data-rgm-mount class="rgm-editor-mount"');
    expect(editorBundle?.html).toContain('class="rgm-ed-skel-d"');
    expect(editorBundle?.html).toContain('class="rgm-ed-skel-m"');
    expect(editorBundle?.html).toContain('class="rgm-ed-skel-side"');
    // Tool CSS must stay empty so GeFeiSites emits 0 render-blocking /_s/t-*.css stylesheets
    // (all mount skeletons live in theme/style.css under inline_css: "auto").
    expect(editorBundle?.css).toBe("");

    const proHubBundle = results.find((r) => r.key === "pro-hub");
    expect(proHubBundle?.js).toContain("USD 4.90");
    expect(proHubBundle?.js).toContain("USD 14.90");
    expect(proHubBundle?.js).toContain("pricing-login");
    expect(proHubBundle?.html).toContain('data-rgm-mount class="rgm-pro-hub-mount"');
    expect(proHubBundle?.html).toContain('class="rgm-pro-skel"');
    expect(proHubBundle?.css).toBe("");

    for (const key of [
      "shirt-template-maker",
      "gamepass-icon-maker",
      "shirt-tester",
      "thumbnail-maker",
      "ui-sizer",
      "avatar-gallery",
    ]) {
      const b = results.find((r) => r.key === key);
      expect(b?.html).toContain('class="rgm-tool-skel"');
      expect(b?.css).toBe("");
    }
  }, 30_000);
});
