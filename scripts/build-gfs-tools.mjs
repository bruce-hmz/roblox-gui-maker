import esbuild from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = path.resolve(import.meta.dirname, "..");
const DEFAULT_SITE_DIR = path.resolve(ROOT, "../my-sites-src/sites/robloxguimaker.app");
export const GFS_LOGO_SRC = "/_a/rgm-mark-v2.291e05d5a2.svg";

const REACT_LIBS = [
  "https://cdn.jsdelivr.net/npm/react@18.3.1/umd/react.production.min.js",
  "https://cdn.jsdelivr.net/npm/react-dom@18.3.1/umd/react-dom.production.min.js",
];
const FFLATE_LIB = "https://cdn.jsdelivr.net/npm/fflate@0.8.2/umd/index.js";

const PAID_NOTICES_HTML =
  '<div data-gf-if-paid hidden class="mb-4 rounded-xl border border-success/40 bg-success/10 px-4 py-3 text-xs text-success">Payment confirmed! Your Studio Pro access and credits are unlocked.</div>\n' +
  '<div data-gf-if-pending hidden class="mb-4 rounded-xl border border-focus/40 bg-primary/10 px-4 py-3 text-xs text-focus">Payment confirmation in progress — unlock activates automatically once confirmed.</div>\n' +
  '<div data-gf-if-failed hidden class="mb-4 rounded-xl border border-danger/40 bg-danger/10 px-4 py-3 text-xs text-danger">Checkout was not completed — no credits were charged.</div>';

const SHARED_EXTRA_CSS = [
  "",
  ".min-w-\\[200px\\]{min-width:200px}",
  ".min-w-\\[210px\\]{min-width:210px}",
  ".min-w-\\[180px\\]{min-width:180px}",
  ".gap-3\\.5{gap:0.875rem}",
  ".disabled\\:opacity-45:disabled{opacity:0.45}",
  ".accent-\\[\\#00a2ff\\]{accent-color:#00a2ff}",
  "@media (min-width:640px){.sm\\:w-48{width:12rem}}",
  "@media (min-width:768px){.md\\:col-span-6{grid-column:span 6 / span 6}}",
].join("");

export const GUI_EDITOR_MOUNT_HTML =
  '<div data-rgm-mount class="rgm-editor-mount">' +
  '<div class="rgm-ed-skel-m" aria-hidden="true">' +
  '<div style="display:flex;align-items:center;justify-content:space-between;height:2rem">' +
  '<div style="display:flex;align-items:center;gap:0.5rem"><div class="rgm-skel-bar" style="width:2rem;height:2rem;border-radius:0.5rem"></div><div class="rgm-skel-bar" style="width:7.5rem;height:1rem"></div></div>' +
  '<div class="rgm-skel-bar" style="width:6.5rem;height:2rem"></div>' +
  "</div>" +
  '<div style="display:flex;gap:0.5rem"><div class="rgm-skel-bar" style="flex:1;height:2.125rem;border-radius:0.5rem"></div><div class="rgm-skel-bar" style="width:6rem;height:2.125rem;border-radius:0.5rem"></div></div>' +
  '<div class="rgm-skel-bar" style="height:2.25rem;border-radius:0.5rem"></div>' +
  '<div class="rgm-skel-bar" style="width:9.5rem;height:1.25rem;border-radius:0.375rem"></div>' +
  '<div class="rgm-skel-bar" style="width:100%;max-width:28rem;margin:0 auto;aspect-ratio:16/9;border-radius:0.75rem"></div>' +
  '<div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0.5rem"><div class="rgm-skel-bar" style="height:2.5rem;border-radius:0.5rem"></div><div class="rgm-skel-bar" style="height:2.5rem;border-radius:0.5rem"></div><div class="rgm-skel-bar" style="height:2.5rem;border-radius:0.5rem"></div><div class="rgm-skel-bar" style="height:2.5rem;border-radius:0.5rem"></div><div class="rgm-skel-bar" style="grid-column:span 2 / span 2;height:2.5rem;border-radius:0.5rem"></div></div>' +
  '<div class="rgm-skel-bar" style="height:2.375rem;border-radius:0.75rem"></div>' +
  "</div>" +
  '<div class="rgm-ed-skel-d" aria-hidden="true">' +
  '<div style="height:3rem;flex-shrink:0;display:flex;align-items:center;justify-content:space-between;padding:0 1rem;background:#1b1d23;border-bottom:1px solid #2e3139">' +
  '<div style="display:flex;align-items:center;gap:0.625rem"><div class="rgm-skel-bar" style="width:2.25rem;height:2.25rem;border-radius:0.5rem"></div><div class="rgm-skel-bar" style="width:8.5rem;height:1rem"></div></div>' +
  '<div class="rgm-skel-bar" style="width:6.25rem;height:2rem"></div>' +
  '<div style="display:flex;align-items:center;gap:0.5rem"><div class="rgm-skel-bar" style="width:6rem;height:2rem"></div><div class="rgm-skel-bar" style="width:7.5rem;height:2rem"></div></div>' +
  "</div>" +
  '<div style="height:1.75rem;flex-shrink:0;display:flex;align-items:center;justify-content:space-between;padding:0 0.75rem;background:#1b1d23;border-bottom:1px solid #2e3139">' +
  '<div style="display:flex;align-items:center;gap:0.5rem"><div class="rgm-skel-bar" style="width:5.5rem;height:1.125rem"></div><div class="rgm-skel-bar" style="width:6.5rem;height:1.125rem"></div></div>' +
  '<div class="rgm-skel-bar" style="width:9rem;height:0.875rem"></div>' +
  "</div>" +
  '<div style="flex:1;min-height:0;display:flex">' +
  '<div class="rgm-ed-skel-side" style="flex-shrink:0;background:#1b1d23;border-right:1px solid #2e3139;padding:0.75rem;flex-direction:column;gap:0.5rem"><div class="rgm-skel-bar" style="height:1.75rem"></div><div class="rgm-skel-bar" style="height:2rem"></div><div class="rgm-skel-bar" style="height:2rem"></div><div class="rgm-skel-bar" style="height:2rem"></div></div>' +
  '<div style="flex:1;min-width:0;display:flex;flex-direction:column;background:#131418"><div style="height:2.25rem;flex-shrink:0;border-bottom:1px solid #2e3139;background:#1b1d23"></div><div style="flex:1;display:grid;place-items:center;padding:1.5rem"><div style="width:100%;max-width:860px;aspect-ratio:16/9;border-radius:0.75rem;background:#131418;border:1px solid #3c404b"></div></div></div>' +
  '<div class="rgm-ed-skel-side" style="flex-shrink:0;background:#1b1d23;border-left:1px solid #2e3139;padding:0.75rem;flex-direction:column;gap:0.625rem"><div class="rgm-skel-bar" style="height:1.75rem"></div><div class="rgm-skel-bar" style="height:2.5rem"></div><div class="rgm-skel-bar" style="height:2.5rem"></div><div class="rgm-skel-bar" style="height:2.5rem"></div></div>' +
  "</div>" +
  '<div style="height:13rem;flex-shrink:0;background:#1b1d23;border-top:1px solid #2e3139;display:flex;flex-direction:column"><div style="height:2.25rem;flex-shrink:0;border-bottom:1px solid #2e3139"></div><div style="padding:1rem;display:flex;flex-direction:column;gap:0.5rem"><div class="rgm-skel-bar" style="width:45%;height:0.75rem"></div><div class="rgm-skel-bar" style="width:65%;height:0.75rem"></div><div class="rgm-skel-bar" style="width:55%;height:0.75rem"></div></div></div>' +
  "</div>" +
  "</div>";

export const GUI_EDITOR_MOUNT_CSS = [
  '[data-gf-tool="gui-editor"]{position:relative}',
  '[data-gf-tool="gui-editor"]>[data-gf-if-paid],[data-gf-tool="gui-editor"]>[data-gf-if-pending]{position:fixed;top:3.5rem;left:50%;transform:translateX(-50%);z-index:45;margin-bottom:0;max-width:min(44rem,calc(100vw - 1.5rem));box-shadow:0 12px 32px rgba(0,0,0,.45)}',
  ".rgm-editor-mount,.rgm-editor-mobile{display:block;width:100%;box-sizing:border-box;min-height:max(75vh,680px)}",
  ".rgm-editor-mobile{display:flex}",
  ".rgm-ed-skel-d{display:none}",
  ".rgm-ed-skel-m{display:flex;flex-direction:column;gap:1rem;padding:1.25rem 1rem;min-height:max(75vh,680px);box-sizing:border-box;background:#131418}",
  '@media (min-width:768px){.rgm-editor-mount,[data-gf-tool="gui-editor"] [data-rgm-mount]{height:100vh;min-height:100vh;overflow:hidden}.rgm-editor-mobile,.rgm-ed-skel-m{display:none}.rgm-ed-skel-d{display:flex;flex-direction:column;height:100%;width:100%;overflow:hidden;background:#131418}}',
  ".rgm-editor-ai-overlay{position:absolute;top:2.625rem;left:18.5rem;right:18.5rem;z-index:20;display:flex;flex-direction:column;gap:.375rem;pointer-events:none}",
  ".rgm-editor-ai-overlay>*{pointer-events:auto}",
  ".rgm-skel-bar{background:#24262e;border-radius:.375rem}",
  ".col-span-2{grid-column:span 2 / span 2}",
].join("\n");

export const PRO_HUB_MOUNT_HTML =
  '<div data-rgm-mount class="rgm-pro-hub-mount">' +
  '<div class="rgm-pro-skel" aria-hidden="true">' +
  '<div class="rgm-skel-bar" style="width:14rem;height:1.5rem;margin-bottom:0.75rem"></div>' +
  '<div class="rgm-skel-bar" style="width:65%;height:1.75rem;margin-bottom:0.75rem"></div>' +
  '<div class="rgm-skel-bar" style="width:85%;height:1rem;margin-bottom:0.5rem"></div>' +
  '<div class="rgm-skel-bar" style="width:72%;height:1rem;margin-bottom:1.25rem"></div>' +
  '<div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:0.75rem;padding-top:1rem;border-top:1px solid #2e3139">' +
  '<div class="rgm-skel-bar" style="height:5.5rem;border-radius:0.75rem"></div>' +
  '<div class="rgm-skel-bar" style="height:5.5rem;border-radius:0.75rem"></div>' +
  '<div class="rgm-skel-bar" style="height:5.5rem;border-radius:0.75rem"></div>' +
  "</div>" +
  "</div>" +
  "</div>";

export const PRO_HUB_MOUNT_CSS = [
  '[data-gf-tool="pro-hub"]:not([data-arg="pricing"]) [data-rgm-mount]{display:block;min-height:460px}',
  '[data-gf-tool="pro-hub"][data-arg="pricing"] [data-rgm-mount]{display:block;min-height:1760px}',
  ".rgm-pro-skel{margin-bottom:2.5rem;border-radius:1rem;border:1px solid #2e3139;background:#1b1d23;padding:1.5rem;min-height:460px;box-sizing:border-box}",
  '[data-gf-tool="pro-hub"][data-arg="pricing"] .rgm-pro-skel{min-height:1760px}',
  ".rgm-pro-account-bar{min-height:7.5rem}",
  "@media (min-width:640px){.rgm-pro-account-bar{min-height:3.75rem}}",
  '@media (min-width:1024px){[data-gf-tool="pro-hub"][data-arg="pricing"] [data-rgm-mount],[data-gf-tool="pro-hub"][data-arg="pricing"] .rgm-pro-skel{min-height:700px}}',
  ".rgm-skel-bar{background:#24262e;border-radius:.375rem}",
].join("\n");

function makeToolMountHtml(toolClass) {
  return (
    `<div data-rgm-mount class="${toolClass}">` +
    '<div class="rgm-tool-skel" aria-hidden="true">' +
    '<div style="display:flex;align-items:center;justify-content:space-between;gap:1rem;margin-bottom:1.25rem">' +
    '<div class="rgm-skel-bar" style="width:12rem;height:1.5rem"></div>' +
    '<div class="rgm-skel-bar" style="width:8rem;height:2rem;border-radius:0.5rem"></div>' +
    "</div>" +
    '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:1.5rem">' +
    '<div style="display:flex;flex-direction:column;gap:0.75rem"><div class="rgm-skel-bar" style="height:2.5rem"></div><div class="rgm-skel-bar" style="height:2.5rem"></div><div class="rgm-skel-bar" style="height:7rem;border-radius:0.75rem"></div><div class="rgm-skel-bar" style="height:2.5rem"></div></div>' +
    '<div class="rgm-skel-bar" style="min-height:22rem;border-radius:0.75rem"></div>' +
    "</div>" +
    "</div>" +
    "</div>"
  );
}

function makeToolMountCss(toolKey, mobileMinH, desktopMinH) {
  return [
    `[data-gf-tool="${toolKey}"] [data-rgm-mount],[data-gf-tool="${toolKey}"] .rgm-tool-skel{display:block;min-height:${mobileMinH}px}`,
    ".rgm-tool-skel{border-radius:1rem;border:1px solid #2e3139;background:#1b1d23;padding:1.5rem;box-sizing:border-box}",
    `@media (min-width:1024px){[data-gf-tool="${toolKey}"] [data-rgm-mount],[data-gf-tool="${toolKey}"] .rgm-tool-skel{min-height:${desktopMinH}px}}`,
    ".rgm-skel-bar{background:#24262e;border-radius:.375rem}",
  ].join("\n");
}

// All tool mount skeletons & utility classes are consolidated in theme/style.css
// (under inline_css: "auto" < 14KB gzip) so tool.css stays "" and GeFeiSites
// emits zero render-blocking /_s/t-*.css external stylesheets.
export const TOOLS = [
  {
    key: "gui-editor",
    title: "Roblox GUI Editor — Drag, Drop & Export Clean Luau",
    libs: [...REACT_LIBS, FFLATE_LIB],
    html: `${PAID_NOTICES_HTML}\n${GUI_EDITOR_MOUNT_HTML}`,
    css: "",
    mountCss: GUI_EDITOR_MOUNT_CSS,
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
    html: makeToolMountHtml("rgm-ui-sizer-mount"),
    css: "",
    mountCss: makeToolMountCss("ui-sizer", 1950, 840),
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
    html: `${PAID_NOTICES_HTML}\n${makeToolMountHtml("rgm-thumbnail-mount")}`,
    css: "",
    mountCss: makeToolMountCss("thumbnail-maker", 1950, 940),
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
    html: makeToolMountHtml("rgm-shirt-maker-mount"),
    css: "",
    mountCss: makeToolMountCss("shirt-template-maker", 2200, 1280),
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
    html: makeToolMountHtml("rgm-shirt-tester-mount"),
    css: "",
    mountCss: makeToolMountCss("shirt-tester", 1850, 1060),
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
    html: `${PAID_NOTICES_HTML}\n${makeToolMountHtml("rgm-icon-maker-mount")}`,
    css: "",
    mountCss: makeToolMountCss("gamepass-icon-maker", 2100, 960),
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
    html: makeToolMountHtml("rgm-avatar-mount"),
    css: "",
    mountCss: makeToolMountCss("avatar-gallery", 1200, 920),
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
    html: `${PAID_NOTICES_HTML}\n${PRO_HUB_MOUNT_HTML}`,
    css: "",
    mountCss: PRO_HUB_MOUNT_CSS,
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

const JSX_RUNTIME_SHIM = `
function jsx(type, config, maybeKey) {
  var R = window.React;
  if (!config) {
    return maybeKey !== undefined
      ? R.createElement(type, { key: maybeKey })
      : R.createElement(type, null);
  }
  if (maybeKey === undefined) return R.createElement(type, config);
  var props = Object.assign({}, config, { key: maybeKey });
  return R.createElement(type, props);
}
module.exports = {
  get Fragment() {
    return window.React.Fragment;
  },
  jsx: jsx,
  jsxs: jsx,
  jsxDEV: jsx,
};
`.trim();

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
      build.onResolve({ filter: /^react\/jsx-(dev-)?runtime$/ }, () => ({
        path: "react-jsx-runtime",
        namespace: "gfs-global",
      }));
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
        if (args.path === "react-jsx-runtime")
          return { contents: JSX_RUNTIME_SHIM, loader: "js" };
        if (args.path === "react-dom")
          return { contents: "module.exports = window.ReactDOM;", loader: "js" };
        if (args.path === "fflate")
          return { contents: "module.exports = window.fflate;", loader: "js" };
        return null;
      });
    },
  };
}

export function assertGfsBundleSafety(toolKey, js, html = "") {
  if (!js) throw new Error(`Empty bundle for tool ${toolKey}`);
  if (js.length >= 380000) {
    throw new Error(`Tool ${toolKey} JS length ${js.length} exceeds safe limit 380000 (GFS max 400000)`);
  }
  if (html.length >= 55000) {
    throw new Error(`Tool ${toolKey} HTML length ${html.length} exceeds safe limit 55000`);
  }
  const transitionalMatches = js.match(/react\.transitional\.element/g) ?? [];
  if (transitionalMatches.length > 0) {
    throw new Error(
      `Tool ${toolKey} leaked React 19 symbol "react.transitional.element" (${transitionalMatches.length}x); React 18 UMD runtime would crash with Error #31`
    );
  }
  const urlNullMatches = js.match(/url\s*:\s*null/g) ?? [];
  if (urlNullMatches.length > 0) {
    throw new Error(`Tool ${toolKey} contains forbidden "url:null" (${urlNullMatches.length}x)`);
  }
  const srcNullMatches = js.match(/src\s*:\s*null/g) ?? [];
  if (srcNullMatches.length > 0) {
    throw new Error(`Tool ${toolKey} contains forbidden "src:null" (${srcNullMatches.length}x)`);
  }
  if (js.includes('"/logo.png"') || js.includes("'/logo.png'")) {
    throw new Error(
      `Tool ${toolKey} references Next.js-only "/logo.png"; GFS bundles must use "${GFS_LOGO_SRC}"`
    );
  }
  if (js.includes('"/zh/editor"') || js.includes("'/zh/editor'")) {
    throw new Error(`Tool ${toolKey} references nonexistent route "/zh/editor"; use "/editor"`);
  }
  if (/\bGFS\b/.test(js) || /gefeisites/i.test(js)) {
    throw new Error(`Tool ${toolKey} leaked engine identifier GFS/GeFeiSites (triggers stealth_gf_name)`);
  }
  if (/\bGF\?(?!\.)/.test(js)) {
    throw new Error(
      `Tool ${toolKey} uses "GF?" / "GF??" syntax that stealth rewriter cannot rename; use "var api = window.GF;" instead`
    );
  }
  for (const m of js.matchAll(/window\.GF/g)) {
    const prev = m.index > 0 ? js[m.index - 1] : " ";
    const next = js[m.index + "window.GF".length] ?? ";";
    if (!/[=(\s]/.test(prev) || !/[;.\s)]/.test(next)) {
      throw new Error(
        `Tool ${toolKey} has unspaced "${prev}window.GF${next}" that stealth rewriter cannot rename; surround with whitespace/semicolon`
      );
    }
  }
}

export async function buildGfsTools({
  siteDir = DEFAULT_SITE_DIR,
  write = true,
  only,
} = {}) {
  const gamesDir = path.join(siteDir, "games");
  if (write) {
    const logoAssetPath = path.join(siteDir, "assets", GFS_LOGO_SRC.slice("/_a/".length));
    if (!fs.existsSync(logoAssetPath)) {
      throw new Error(`Expected GFS logo asset not found at ${logoAssetPath}`);
    }
    fs.mkdirSync(gamesDir, { recursive: true });
  }
  const onlySet =
    Array.isArray(only) && only.length > 0
      ? new Set(only.map((k) => String(k).trim()).filter(Boolean))
      : null;
  const targetTools = onlySet ? TOOLS.filter((t) => onlySet.has(t.key)) : TOOLS;
  if (onlySet && targetTools.length === 0) {
    throw new Error(`No matching tool keys found for --only: ${[...onlySet].join(",")}`);
  }
  const sharedPlugin = createGfsAliasPlugin();

  const results = await Promise.all(
    targetTools.map(async (tool) => {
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
        tsconfigRaw: {
          compilerOptions: {
            jsx: "react",
            jsxFactory: "window.React.createElement",
            jsxFragmentFactory: "window.React.Fragment",
          },
        },
        minify: true,
        write: false,
        define: {
          "process.env.NODE_ENV": '"production"',
          "process.env.NEXT_PUBLIC_SITE_LOGO_SRC": JSON.stringify(GFS_LOGO_SRC),
          "process.env.NEXT_PUBLIC_GFS_RUNTIME": '"1"',
        },
        plugins: [sharedPlugin],
      });

      const rawJs = res.outputFiles[0]?.text ?? "";
      // Preserve whitespace around "var api = window.GF;" so GeFeiSites stealth rewriter always recognizes window.GF.
      const js = rawJs.replace(
        /return typeof window>"u"\?null:window\.GF\|\|null/g,
        'if(typeof window>"u")return null;var api = window.GF;return api || null'
      );
      assertGfsBundleSafety(tool.key, js, tool.html);

      let finalHtml = tool.html;
      let finalCss = tool.css;

      if (write) {
        const toolDir = path.join(gamesDir, tool.key);
        fs.mkdirSync(toolDir, { recursive: true });
        const existingHtmlPath = path.join(toolDir, "tool.html");
        const existingCssPath = path.join(toolDir, "tool.css");
        // Preserve hand-tuned live CLS skeletons and CSS when present on disk.
        if (fs.existsSync(existingHtmlPath)) {
          const existingHtml = fs.readFileSync(existingHtmlPath, "utf8");
          if (existingHtml.includes("data-rgm-mount")) {
            finalHtml = existingHtml;
          }
        }
        if (fs.existsSync(existingCssPath)) {
          const existingCss = fs.readFileSync(existingCssPath, "utf8").trimEnd();
          finalCss = existingCss ? existingCss + "\n" : "";
        }
        if (
          finalHtml.includes("data-gf-if-pending") &&
          !finalHtml.includes("data-gf-if-failed")
        ) {
          finalHtml = finalHtml.replace(
            /(<div data-gf-if-pending[^>]*>[\s\S]*?<\/div>)/,
            '$1\n<div data-gf-if-failed hidden class="mb-4 rounded-xl border border-danger/40 bg-danger/10 px-4 py-3 text-xs text-danger">Checkout was not completed — no credits were charged.</div>'
          );
        }
        if (finalCss && !finalCss.includes("min-w-\\[200px\\]")) {
          finalCss = finalCss.trimEnd() + SHARED_EXTRA_CSS + "\n";
        }

        fs.writeFileSync(
          path.join(toolDir, "tool.json"),
          JSON.stringify({ key: tool.key, title: tool.title, libs: tool.libs }, null, 2) + "\n",
          "utf8"
        );
        fs.writeFileSync(existingHtmlPath, finalHtml, "utf8");
        fs.writeFileSync(path.join(toolDir, "tool.js"), js, "utf8");
        fs.writeFileSync(existingCssPath, finalCss, "utf8");
      }

      return {
        key: tool.key,
        title: tool.title,
        libs: tool.libs,
        html: finalHtml,
        css: finalCss,
        js,
        jsChars: js.length,
        htmlChars: finalHtml.length,
      };
    })
  );

  if (write) {
    // Keep my-sites-src/sites/robloxguimaker.app/theme/script.js SYNC_LUA_SOURCE in sync
    const luaPath = path.join(ROOT, "public/studio-plugin/RobloxGuiMakerSync.lua");
    const scriptPath = path.join(siteDir, "theme/script.js");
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

  return results;
}

async function main() {
  const outIdx = process.argv.indexOf("--out-dir");
  const outArg = outIdx !== -1 ? process.argv[outIdx + 1] : undefined;
  const onlyIdx = process.argv.indexOf("--only");
  const onlyArg = onlyIdx !== -1 ? process.argv[onlyIdx + 1] : undefined;
  const only = onlyArg
    ? onlyArg
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    : undefined;
  const siteDir = path.resolve(outArg || process.env.GFS_OUT_DIR || DEFAULT_SITE_DIR);
  const results = await buildGfsTools({ siteDir, write: true, only });
  console.table(results.map(({ key, jsChars, htmlChars }) => ({ key, jsChars, htmlChars })));
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
