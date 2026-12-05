import esbuild from "esbuild";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const SITE_DIR = path.resolve(ROOT, "../my-sites-src/sites/robloxguimaker.app");
const GAMES_DIR = path.join(SITE_DIR, "games");

const REACT_LIBS = [
  "https://cdn.jsdelivr.net/npm/react@18.3.1/umd/react.production.min.js",
  "https://cdn.jsdelivr.net/npm/react-dom@18.3.1/umd/react-dom.production.min.js",
];
const FFLATE_LIB = "https://cdn.jsdelivr.net/npm/fflate@0.8.2/umd/index.js";

const PAID_NOTICES_HTML =
  '<div data-gf-if-paid hidden class="mb-4 rounded-xl border border-success/40 bg-success/10 px-4 py-3 text-xs text-success">Payment confirmed! Your Studio Pro access and credits are unlocked.</div>\n' +
  '<div data-gf-if-pending hidden class="mb-4 rounded-xl border border-focus/40 bg-primary/10 px-4 py-3 text-xs text-focus">Payment confirmation in progress — unlock activates automatically once confirmed.</div>';

const TOOLS = [
  {
    key: "gui-editor",
    title: "Roblox GUI Editor — Drag, Drop & Export Clean Luau",
    libs: [...REACT_LIBS, FFLATE_LIB],
    html: `${PAID_NOTICES_HTML}\n<div data-rgm-mount class="min-h-[640px]"></div>`,
    css: "",
    entryCode: `
import { Editor } from "./app/editor/Editor";
const el = root.querySelector("[data-rgm-mount]");
if (el) window.ReactDOM.createRoot(el).render(window.React.createElement(Editor, {}));
`,
  },
  {
    key: "ui-sizer",
    title: "Roblox UDim2 UI Sizer & Asset ID Previewer",
    libs: REACT_LIBS,
    html: `<div data-rgm-mount></div>`,
    css: "",
    entryCode: `
import { UiSizerTool } from "./app/tools/ui-sizer/UiSizerTool";
const el = root.querySelector("[data-rgm-mount]");
const locale = root.dataset.locale === "zh" ? "zh" : "en";
if (el) window.ReactDOM.createRoot(el).render(window.React.createElement(UiSizerTool, { locale }));
`,
  },
  {
    key: "thumbnail-maker",
    title: "Roblox Game Thumbnail & Icon Maker",
    libs: REACT_LIBS,
    html: `${PAID_NOTICES_HTML}\n<div data-rgm-mount></div>`,
    css: "",
    entryCode: `
import { ThumbnailMaker } from "./app/tools/thumbnail/ThumbnailMaker";
const el = root.querySelector("[data-rgm-mount]");
const locale = root.dataset.locale === "zh" ? "zh" : "en";
if (el) window.ReactDOM.createRoot(el).render(window.React.createElement(ThumbnailMaker, { locale }));
`,
  },
  {
    key: "shirt-template-maker",
    title: "Roblox Shirt & Pants Template Maker (585x559)",
    libs: REACT_LIBS,
    html: `<div data-rgm-mount></div>`,
    css: "",
    entryCode: `
import { ShirtStudio } from "./app/tools/shirt/ShirtStudio";
const el = root.querySelector("[data-rgm-mount]");
const locale = root.dataset.locale === "zh" ? "zh" : "en";
if (el) window.ReactDOM.createRoot(el).render(window.React.createElement(ShirtStudio, { defaultMode: "maker", locale }));
`,
  },
  {
    key: "shirt-tester",
    title: "Roblox 3D R6 Shirt & Pants Tester",
    libs: REACT_LIBS,
    html: `<div data-rgm-mount></div>`,
    css: "",
    entryCode: `
import { ShirtStudio } from "./app/tools/shirt/ShirtStudio";
const el = root.querySelector("[data-rgm-mount]");
const locale = root.dataset.locale === "zh" ? "zh" : "en";
if (el) window.ReactDOM.createRoot(el).render(window.React.createElement(ShirtStudio, { defaultMode: "tester", locale }));
`,
  },
  {
    key: "gamepass-icon-maker",
    title: "Roblox Gamepass & Shop Badge Icon Maker (512x512)",
    libs: [...REACT_LIBS, FFLATE_LIB],
    html: `${PAID_NOTICES_HTML}\n<div data-rgm-mount></div>`,
    css: "",
    entryCode: `
import { GamepassIconMaker } from "./app/gamepass-icon-maker/GamepassIconMaker";
const el = root.querySelector("[data-rgm-mount]");
const locale = root.dataset.locale === "zh" ? "zh" : "en";
if (el) window.ReactDOM.createRoot(el).render(window.React.createElement(GamepassIconMaker, { locale }));
`,
  },
  {
    key: "avatar-gallery",
    title: "Roblox Avatar Outfit Ideas & Catalog IDs",
    libs: REACT_LIBS,
    html: `<div data-rgm-mount></div>`,
    css: "",
    entryCode: `
import { AvatarGallery } from "./app/avatar/AvatarGallery";
import { looksForSpoke } from "./app/avatar/data";
const el = root.querySelector("[data-rgm-mount]");
const zh = root.dataset.locale === "zh";
const arg = (root.dataset.arg || "").trim();
const props = arg && arg !== "hub"
  ? { zh, looks: looksForSpoke(arg), trackLookSet: arg }
  : { zh, trackLookSet: "hub" };
if (el) window.ReactDOM.createRoot(el).render(window.React.createElement(AvatarGallery, props));
`,
  },
  {
    key: "pro-hub",
    title: "Studio Pro Pass & UI Kit Bundle Hub",
    libs: [...REACT_LIBS, FFLATE_LIB],
    html: `${PAID_NOTICES_HTML}\n<div data-rgm-mount></div>`,
    css: "",
    entryCode: `
import { GfsProHub } from "./app/gfs-tools/GfsProHub";
const el = root.querySelector("[data-rgm-mount]");
const locale = root.dataset.locale === "zh" ? "zh" : "en";
const arg = (root.dataset.arg || "pricing").trim();
const props = arg === "pricing"
  ? { mode: "pricing", locale }
  : { mode: "kit", kitSlug: arg, locale };
if (el) window.ReactDOM.createRoot(el).render(window.React.createElement(GfsProHub, props));
`,
  },
];

function createGfsAliasPlugin() {
  const gfsDir = path.join(ROOT, "app/gfs-tools");
  const nextLinkPath = path.join(gfsDir, "gfs-next-link.tsx");
  const gfsProPath = path.join(gfsDir, "gfs-pro.ts");
  const gfsAiPath = path.join(gfsDir, "gfs-ai.ts");
  const gfsThumbPath = path.join(gfsDir, "gfs-thumbnail.ts");

  const nextLibDir = path.join(ROOT, "app/lib");
  const nextEditorDir = path.join(ROOT, "app/editor");

  return {
    name: "gfs-shims",
    setup(build) {
      build.onResolve({ filter: /^react$/ }, () => ({ path: "react", namespace: "gfs-global" }));
      build.onResolve({ filter: /^react-dom(\/client)?$/ }, () => ({
        path: "react-dom",
        namespace: "gfs-global",
      }));
      build.onResolve({ filter: /^fflate$/ }, () => ({ path: "fflate", namespace: "gfs-global" }));
      build.onResolve({ filter: /^next\/link$/ }, () => ({ path: nextLinkPath }));

      build.onResolve({ filter: /.*/ }, (args) => {
        if (!args.path.startsWith(".")) return undefined;
        const resolved = path.resolve(args.resolveDir, args.path);
        const stripExt = resolved.replace(/\.(ts|tsx)$/, "");
        if (stripExt === path.join(nextLibDir, "pro-client")) return { path: gfsProPath };
        if (stripExt === path.join(nextLibDir, "ai-client")) return { path: gfsAiPath };
        if (stripExt === path.join(nextEditorDir, "image-assets")) return { path: gfsThumbPath };
        return undefined;
      });

      build.onLoad({ filter: /.*/, namespace: "gfs-global" }, (args) => {
        if (args.path === "react") return { contents: "module.exports = window.React;", loader: "js" };
        if (args.path === "react-dom")
          return { contents: "module.exports = window.ReactDOM;", loader: "js" };
        if (args.path === "fflate")
          return { contents: "module.exports = window.fflate;", loader: "js" };
        return null;
      });
    },
  };
}

async function main() {
  fs.mkdirSync(GAMES_DIR, { recursive: true });
  const sharedPlugin = createGfsAliasPlugin();

  const results = await Promise.all(
    TOOLS.map(async (tool) => {
      const res = await esbuild.build({
        stdin: {
          contents: tool.entryCode,
          resolveDir: ROOT,
          loader: "tsx",
        },
        bundle: true,
        format: "iife",
        target: ["es2020"],
        platform: "browser",
        jsx: "transform",
        jsxFactory: "window.React.createElement",
        jsxFragment: "window.React.Fragment",
        minify: true,
        write: false,
        define: {
          "process.env.NODE_ENV": '"production"',
        },
        plugins: [sharedPlugin],
      });

      const js = res.outputFiles[0]?.text ?? "";
      if (!js) throw new Error(`Empty bundle for tool ${tool.key}`);
      if (js.length >= 380000) {
        throw new Error(`Tool ${tool.key} JS length ${js.length} exceeds safe limit 380000 (GFS max 400000)`);
      }
      if (tool.html.length >= 55000) {
        throw new Error(`Tool ${tool.key} HTML length ${tool.html.length} exceeds safe limit 55000`);
      }

      const toolDir = path.join(GAMES_DIR, tool.key);
      fs.mkdirSync(toolDir, { recursive: true });
      fs.writeFileSync(
        path.join(toolDir, "tool.json"),
        JSON.stringify({ key: tool.key, title: tool.title, libs: tool.libs }, null, 2) + "\n",
        "utf8"
      );
      fs.writeFileSync(path.join(toolDir, "tool.html"), tool.html, "utf8");
      fs.writeFileSync(path.join(toolDir, "tool.js"), js, "utf8");
      fs.writeFileSync(path.join(toolDir, "tool.css"), tool.css, "utf8");

      return { key: tool.key, jsChars: js.length, htmlChars: tool.html.length };
    })
  );

  console.table(results);

  // Keep my-sites-src/sites/robloxguimaker.app/theme/script.js SYNC_LUA_SOURCE in sync
  const luaPath = path.join(ROOT, "public/studio-plugin/RobloxGuiMakerSync.lua");
  const scriptPath = path.join(SITE_DIR, "theme/script.js");
  if (fs.existsSync(luaPath) && fs.existsSync(scriptPath)) {
    const luaSource = fs.readFileSync(luaPath, "utf8");
    const themeScript = fs.readFileSync(scriptPath, "utf8");
    const pattern = /(var SYNC_LUA_SOURCE = )"(?:\\.|[^"\\])*"(;)/;
    if (!pattern.test(themeScript)) {
      throw new Error(`Could not find SYNC_LUA_SOURCE in ${scriptPath}`);
    }
    const updated = themeScript.replace(
      pattern,
      (_, prefix, suffix) => prefix + JSON.stringify(luaSource) + suffix
    );
    fs.writeFileSync(scriptPath, updated, "utf8");
    console.log(`Synced RobloxGuiMakerSync.lua (${luaSource.length} chars) -> theme/script.js`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
