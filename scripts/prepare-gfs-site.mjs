import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const SITE_DIR = path.resolve(ROOT, "../my-sites-src/sites/robloxguimaker.app");
const PAGES_DIR = path.join(SITE_DIR, "pages");
const THEME_DIR = path.join(SITE_DIR, "theme");
const ASSETS_DIR = path.join(SITE_DIR, "assets");
const ASSET_MAP_PATH = path.resolve(
  process.env.ASSET_MAP_PATH ||
    "/Users/bruce/.gemini/antigravity/brain/ac2fe3f2-a6df-4dcb-a59a-5bc1597b7ba5/scratch/asset_map.json"
);

function walkMd(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkMd(full));
    else if (entry.name.endsWith(".md")) out.push(full);
  }
  return out.sort();
}

function findBalancedEnd(html, startIdx, tag) {
  const openRe = new RegExp(`<${tag}(?=[\\s>/])[^>]*>`, "gi");
  const closeRe = new RegExp(`</${tag}\\s*>`, "gi");
  let depth = 0;
  let i = startIdx;
  while (i < html.length) {
    openRe.lastIndex = i;
    closeRe.lastIndex = i;
    const mo = openRe.exec(html);
    const mc = closeRe.exec(html);
    if (!mc) return -1;
    if (mo && mo.index < mc.index) {
      depth += 1;
      i = mo.index + mo[0].length;
    } else {
      depth -= 1;
      i = mc.index + mc[0].length;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function parsePageMd(filePath) {
  const raw = fs.readFileSync(filePath, "utf8");
  const match = /^---\s*\n([\s\S]*?)\n---\s*\n?([\s\S]*)$/.exec(raw);
  if (!match) throw new Error(`Invalid frontmatter in ${filePath}`);
  return {
    fm: JSON.parse(match[1]),
    body: match[2],
  };
}

function writePageMd(filePath, fm, body = "") {
  const serialized = `---\n${JSON.stringify(fm, null, 2)}\n---\n${body}`;
  fs.writeFileSync(filePath, serialized, "utf8");
}

function resolveToolSpec(pagePath) {
  if (pagePath === "/editor") return { tool: "gui-editor", arg: "" };
  if (pagePath === "/pricing" || pagePath === "/zh/pricing") {
    return { tool: "pro-hub", arg: "pricing" };
  }
  const kitMatch = /^(?:\/zh)?\/kits\/([^/]+)$/.exec(pagePath);
  if (kitMatch) return { tool: "pro-hub", arg: kitMatch[1] };
  if (pagePath === "/roblox-ui-sizer" || pagePath === "/zh/roblox-ui-sizer") {
    return { tool: "ui-sizer", arg: "" };
  }
  if (pagePath === "/roblox-thumbnail-maker" || pagePath === "/zh/roblox-thumbnail-maker") {
    return { tool: "thumbnail-maker", arg: "" };
  }
  if (
    pagePath === "/roblox-shirt-template-maker" ||
    pagePath === "/zh/roblox-shirt-template-maker"
  ) {
    return { tool: "shirt-template-maker", arg: "" };
  }
  if (pagePath === "/roblox-shirt-tester" || pagePath === "/zh/roblox-shirt-tester") {
    return { tool: "shirt-tester", arg: "" };
  }
  if (pagePath === "/gamepass-icon-maker" || pagePath === "/zh/gamepass-icon-maker") {
    return { tool: "gamepass-icon-maker", arg: "" };
  }
  if (pagePath === "/avatar" || pagePath === "/zh/avatar") {
    return { tool: "avatar-gallery", arg: "" };
  }
  const avatarSpoke = /^(?:\/zh)?\/avatar\/(cheap|matching|preppy|y2k)$/.exec(pagePath);
  if (avatarSpoke) {
    return { tool: "avatar-gallery", arg: avatarSpoke[1] };
  }
  return null;
}

function splitToolHtml(pagePath, html, standardFooter) {
  if (pagePath === "/editor") {
    return {
      before: "",
      after: `${html}${standardFooter}`,
    };
  }

  const h1Idx = html.indexOf("</h1>");
  if (h1Idx < 0) throw new Error(`Missing </h1> in ${pagePath}`);

  let start = -1;
  let tag = "div";

  if (pagePath === "/pricing" || pagePath === "/zh/pricing") {
    start = html.indexOf('<div><div class="grid gap-6 lg:grid-cols-3">', h1Idx);
    tag = "div";
  } else if (/^(?:\/zh)?\/kits\//.test(pagePath)) {
    start = html.indexOf('<section class="mb-10 rounded-2xl border border-line bg-panel', h1Idx);
    tag = "section";
  } else if (/^(?:\/zh)?\/avatar(?:\/|$)/.test(pagePath)) {
    start = html.indexOf('<div><div class="flex flex-wrap gap-2 mb-8"', h1Idx);
    tag = "div";
  } else {
    const m = html.slice(h1Idx).match(/<div class="space-y-(?:8|10)">/);
    if (m && m.index !== undefined) {
      start = h1Idx + m.index;
      tag = "div";
    }
  }

  if (start < 0) {
    throw new Error(`Could not locate interactive start marker in ${pagePath}`);
  }

  const end = findBalancedEnd(html, start, tag);
  if (end < 0) {
    throw new Error(`Unbalanced <${tag}> in ${pagePath}`);
  }

  return {
    before: html.slice(0, start),
    after: html.slice(end),
  };
}

function cleanTextLegacyRefs(str, assetMap) {
  let out = str;
  const logoUrl = assetMap["/logo.png"];
  if (!logoUrl) throw new Error("Missing /logo.png in asset map");

  out = out.replace(/<link rel="manifest" href="\/manifest\.webmanifest"\s*\/?>\n?/g, "");
  out = out.replace(/https:\/\/robloxguimaker\.app\/logo\.png/g, `https://robloxguimaker.app${logoUrl}`);
  out = out.replace(/"\/logo\.png"/g, `"${logoUrl}"`);
  out = out.replace(/\/gallery\/previews\/([a-z0-9._-]+\.webp)/gi, (_, fname) => {
    const mapped = assetMap[`/gallery/previews/${fname}`];
    if (!mapped) throw new Error(`Missing preview asset map entry for ${fname}`);
    return mapped;
  });

  // Studio plugin inline Blob downloader
  out = out.replace(
    /data-download-url="\/studio-plugin\/RobloxGuiMakerSync\.lua"/g,
    'data-download-plugin="RobloxGuiMakerSync.lua"'
  );
  out = out.replace(
    /https:\/\/robloxguimaker\.app\/studio-plugin\/RobloxGuiMakerSync\.lua/g,
    "https://robloxguimaker.app/studio-plugin"
  );

  // Neutral cloud AI wording instead of /api/generate-gui
  out = out.replace(/sent to \/api\/generate-gui/g, "sent to our cloud AI generator");
  out = out.replace(/发往 \/api\/generate-gui/g, "发往云端 AI 生成服务");

  // Update Stripe & /pro/success copy to Waffo & GFS guest/member checkout
  out = out.replace(/Stripe session ID, or Waffo order ID/g, "or Waffo order ID");
  out = out.replace(/one-time Stripe buyouts/g, "one-time Waffo buyouts");
  out = out.replace(
    /We don&#x27;t force accounts or passwords\. After checkout, bookmark your \/pro\/success\?session_id=\.\.\. confirmation URL and download your kit ZIPs immediately\. Reopening that confirmation link on another browser or device re-verifies your paid Stripe session and restores the Pro Pass cookie cleanly\./g,
    "We don&#x27;t force accounts or passwords for one-time checkout. After Waffo confirms payment, this browser unlocks immediately — or enter your checkout email anytime on /pricing to receive a restore link (or sign in with Google to sync purchases across devices)."
  );
  out = out.replace(
    /We don't force accounts or passwords\. After checkout, bookmark your \/pro\/success\?session_id=\.\.\. confirmation URL and download your kit ZIPs immediately\. Reopening that confirmation link on another browser or device re-verifies your paid Stripe session and restores the Pro Pass cookie cleanly\./g,
    "We don't force accounts or passwords for one-time checkout. After Waffo confirms payment, this browser unlocks immediately — or enter your checkout email anytime on /pricing to receive a restore link (or sign in with Google to sync purchases across devices)."
  );
  out = out.replace(
    /为避免丢失，购买后无需强行注册即可自动跳回 \/pro\/success\?session_id=\.\.\. 恢复凭证页面（建议收藏该确认链接，随时重新验证激活 Pro Cookie）并直接下载各套 ZIP。/g,
    "购买时无需强行注册账号，Waffo 确认付款后当前浏览器会立即解锁；你也可以随时在定价页通过付款邮箱找回授权链接，或登录谷歌账号跨设备同步所有已购资产包。"
  );
  out = out.replace(
    /为了免去注册和记密码的麻烦，本站采用无账号 HMAC 授权 Cookie。完成付款跳回 \/pro\/success\?session_id=\.\.\. 后，请及时下载所需 UI Kit 压缩包并收藏该确认页网址；之后在其他设备或清过缓存时重新打开同一链接，即可免登录重新校验 (?:Stripe|Waffo) 订单并恢复授权。/g,
    "无需强制注册即可直接通过 Waffo 结账；付款确认后当前浏览器会立即解锁对应权限，也可随时在 /zh/pricing 输入付款邮箱找回授权链接，或登录谷歌账号跨设备同步所有已购资产包。"
  );
  out = out.replace(/通过 Stripe 安全结账。/g, "通过 Waffo 安全结账。");
  out = out.replace(/Stripe Checkout/gi, "Waffo Checkout");
  out = out.replace(/paid Stripe session/gi, "confirmed Waffo order");
  out = out.replace(/Stripe/gi, "Waffo");

  return out;
}

function writeThemeToolHtml() {
  const html = `<!DOCTYPE html>
<html lang="{{ content.lang | default 'en' }}" class="h-full antialiased">
<head>
{{@head}}
{{{ content.head_extra }}}
</head>
<body class="min-h-full">
{{{ content.before_html }}}
<div data-gf-tool="{{ tool.key }}" data-locale="{{ content.lang | default 'en' }}" data-arg="{{ content.tool_arg | default '' }}">{{{ tool.html }}}</div>
{{{ content.after_html }}}
<div class="bg-panel border-t border-line py-2.5 text-center text-xs text-ink-mute">Customer Support: <a class="text-focus hover:underline" href="mailto:support@robloxguimaker.app">support@robloxguimaker.app</a></div>
{{@body_end}}
</body>
</html>
`;
  fs.writeFileSync(path.join(THEME_DIR, "tool.html"), html, "utf8");
}

function updateThemeCss(assetMap) {
  const cssPath = path.join(THEME_DIR, "style.css");
  let css = fs.readFileSync(cssPath, "utf8");
  // Remove all @font-face rules referencing /_next/static/media/...
  css = css.replace(/@font-face\{[^}]*\/_next\/static\/media\/[^}]*\}\n?/g, "");

  const fontEntries = [
    ["Inter", 400, assetMap["font:inter-latin-400-normal"]],
    ["Inter", 500, assetMap["font:inter-latin-500-normal"]],
    ["Inter", 600, assetMap["font:inter-latin-600-normal"]],
    ["Inter", 700, assetMap["font:inter-latin-700-normal"]],
    ["JetBrains Mono", 400, assetMap["font:jetbrains-mono-latin-400-normal"]],
    ["JetBrains Mono", 600, assetMap["font:jetbrains-mono-latin-600-normal"]],
  ].filter(([, , url]) => Boolean(url));

  const fontHeader = fontEntries
    .map(
      ([family, weight, url]) =>
        `@font-face{font-family:${family};font-style:normal;font-display:swap;font-weight:${weight};src:url(${url}) format("woff2");}`
    )
    .join("\n");

  const hiddenGuard = "[hidden]{display:none!important}";
  css = `${fontHeader ? `${fontHeader}\n` : ""}${css.trimStart()}`;
  if (!css.includes(hiddenGuard)) {
    css = `${css.trimEnd()}\n${hiddenGuard}\n`;
  }
  if (css.includes("/_next/")) {
    throw new Error("style.css still contains /_next/ reference");
  }
  fs.writeFileSync(cssPath, css, "utf8");
  return fontEntries.length;
}

function updateThemeScript() {
  const luaPath = path.join(ROOT, "public/studio-plugin/RobloxGuiMakerSync.lua");
  const luaSource = fs.readFileSync(luaPath, "utf8");
  const scriptPath = path.join(THEME_DIR, "script.js");

  const newScript = `(function () {
  "use strict";

  var AI_HANDOFF_KEY = "rgm:ai-handoff:v1";
  var SYNC_LUA_SOURCE = ${JSON.stringify(luaSource)};

  var pvuvQueue = [];
  var pvuvPollTimer = null;
  var pvuvPollAttempts = 0;

  function flushPvuvQueue() {
    if (typeof window.pvuv !== "function") return false;
    if (pvuvPollTimer !== null) {
      clearInterval(pvuvPollTimer);
      pvuvPollTimer = null;
    }
    pvuvPollAttempts = 0;
    var pending = pvuvQueue;
    pvuvQueue = [];
    for (var i = 0; i < pending.length; i += 1) {
      try {
        window.pvuv("event", pending[i].name, pending[i].props);
      } catch (_) {}
    }
    return true;
  }

  function track(name, params, gaOnly) {
    try {
      if (typeof window.gtag === "function") {
        window.gtag("event", name, params);
      }
    } catch (_) {}
    if (gaOnly) return;
    var clean = {};
    var has = false;
    if (params) {
      Object.keys(params).forEach(function (k) {
        if (params[k] !== undefined) {
          clean[k] = params[k];
          has = true;
        }
      });
    }
    var props = has ? clean : undefined;
    try {
      if (typeof window.pvuv === "function") {
        flushPvuvQueue();
        window.pvuv("event", name, props);
        return;
      }
    } catch (_) {
      return;
    }
    if (pvuvQueue.length >= 20) pvuvQueue.shift();
    pvuvQueue.push({ name: name, props: props });
    if (pvuvPollTimer === null) {
      pvuvPollAttempts = 0;
      pvuvPollTimer = setInterval(function () {
        pvuvPollAttempts += 1;
        if (flushPvuvQueue() || pvuvPollAttempts >= 20) {
          pvuvQueue = [];
          if (pvuvPollTimer !== null) {
            clearInterval(pvuvPollTimer);
            pvuvPollTimer = null;
          }
        }
      }, 250);
    }
  }

  // 1. Offline Studio plugin Blob downloader (zero origin fetch needed)
  document.addEventListener("click", function (ev) {
    var btn =
      ev.target && ev.target.closest
        ? ev.target.closest("[data-download-plugin], [data-download-name='RobloxGuiMakerSync.lua']")
        : null;
    if (!btn) return;
    ev.preventDefault();
    var name = btn.getAttribute("data-download-name") || "RobloxGuiMakerSync.lua";
    var blob = new Blob([SYNC_LUA_SOURCE], { type: "text/plain;charset=utf-8" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 1500);
    track("studio_plugin_download", { file: name });
  });

  // 2. Homepage PromptBox (/ and /zh) -> /editor?prompt=...&lang=...
  function initPromptBox() {
    var textarea = document.querySelector('textarea[data-editor-shortcuts="ignore"]');
    if (!textarea) return;
    var form = textarea.closest("form");
    if (!form) return;
    var wrapper = form.parentElement;
    var submitBtn = form.querySelector('button[type="submit"]');
    if (!submitBtn) return;

    var zh = document.documentElement.lang === "zh" || window.location.pathname.indexOf("/zh") === 0;
    var copy = zh
      ? { submit: "生成 GUI", submitting: "正在打开编辑器…" }
      : { submit: "Generate GUI", submitting: "Opening Editor…" };

    try {
      window.sessionStorage.removeItem(AI_HANDOFF_KEY);
    } catch (_) {}

    var loading = false;

    function syncButton() {
      submitBtn.disabled = loading || textarea.value.trim().length === 0;
      submitBtn.textContent = loading ? copy.submitting : copy.submit;
      textarea.disabled = loading;
    }

    function runSubmit() {
      var trimmed = textarea.value.trim();
      if (!trimmed || loading) return;
      loading = true;
      syncButton();
      var locale = zh ? "zh" : "en";
      track("ai_prompt_submit", { promptLength: trimmed.length, locale: locale });
      var dest = "/editor?prompt=" + encodeURIComponent(trimmed) + (zh ? "&lang=zh" : "");
      window.location.href = dest;
    }

    textarea.addEventListener("input", syncButton);
    textarea.addEventListener("keydown", function (ev) {
      if (ev.key === "Enter" && !ev.shiftKey) {
        ev.preventDefault();
        runSubmit();
      }
    });
    form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      runSubmit();
    });

    if (wrapper) {
      var chips = wrapper.querySelectorAll('button[type="button"]');
      chips.forEach(function (chip) {
        chip.addEventListener("click", function () {
          if (loading) return;
          var chipText = (chip.textContent || "").trim();
          track("ai_prompt_chip_click", { chip: chipText, locale: zh ? "zh" : "en" }, true);
          textarea.value = chipText;
          syncButton();
          textarea.focus();
        });
      });
    }
    syncButton();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initPromptBox, { once: true });
  } else {
    initPromptBox();
  }
})();
`;

  fs.writeFileSync(scriptPath, newScript, "utf8");
}

function updateSiteAndRedirects(assetMap) {
  const sitePath = path.join(SITE_DIR, "site.json");
  const site = JSON.parse(fs.readFileSync(sitePath, "utf8"));
  site.brief =
    "Free browser-based Roblox GUI visual builder, creator tools (UDim2 UI Sizer, Thumbnail Maker, 3D Shirt Tester, Shirt Template Maker, Gamepass Icon Maker), 6 UI Kits, and Studio Luau guides. 100% natively hosted on GeFeiSites.";
  site.settings = {
    ...site.settings,
    inline_css: "auto",
    pwa: {
      name: "Roblox GUI Maker",
      short_name: "GUI Maker",
      display: "standalone",
      theme_color: "#00a2ff",
      background_color: "#0f1117",
    },
    accounts: true,
    payments: ["waffo"],
    tax_code: "txcd_10105001",
    credits: {
      signup_bonus: 5,
      daily_bonus: 0,
      checkin_bonus: 0,
      gift_expire_days: 30,
      paid_expire_days: 0,
      spend_order: ["gift", "paid", "sub"],
      sub_rollover: false,
      free_per_ip: 3,
      free_site_cap: 500,
      free_concurrency: 2,
      spend_max: 300,
    },
    products: [
      {
        key: "starter-pass",
        name: "Studio .rbxmx + Single UI Kit Pass",
        price: 990,
        currency: "usd",
        credits: 150,
        guest: true,
      },
      {
        key: "all-access-pass",
        name: "All-Access Studio Pro (6 Kits + 48 Icons)",
        price: 1990,
        currency: "usd",
        credits: 450,
        guest: true,
      },
    ],
  };
  fs.writeFileSync(sitePath, JSON.stringify(site, null, 2) + "\n", "utf8");

  const redirectsPath = path.join(SITE_DIR, "redirects.json");
  const redirects = JSON.parse(fs.readFileSync(redirectsPath, "utf8"));
  redirects["/pro/success"] = "/pricing";
  fs.writeFileSync(redirectsPath, JSON.stringify(redirects, null, 2) + "\n", "utf8");

  // Keep assets/_index.json aligned (object keyed by asset basename)
  const indexPath = path.join(ASSETS_DIR, "_index.json");
  if (fs.existsSync(indexPath)) {
    const idx = JSON.parse(fs.readFileSync(indexPath, "utf8"));
    const nextIdx = idx && typeof idx === "object" && !Array.isArray(idx) ? { ...idx } : {};
    for (const [key, url] of Object.entries(assetMap)) {
      const p = url.replace(/^\/_a\//, "");
      if (!nextIdx[p]) {
        const ext = path.extname(p).slice(1);
        const contentType =
          ext === "png"
            ? "image/png"
            : ext === "webp"
              ? "image/webp"
              : ext === "woff2"
                ? "font/woff2"
                : "application/octet-stream";
        const fileBytes = fs.existsSync(path.join(ASSETS_DIR, p))
          ? fs.statSync(path.join(ASSETS_DIR, p)).size
          : 0;
        nextIdx[p] = {
          url,
          content_type: contentType,
          bytes: fileBytes,
          source: "ai",
          note: key,
        };
      }
    }
    fs.writeFileSync(indexPath, JSON.stringify(nextIdx, null, 2) + "\n", "utf8");
  }
}

function main() {
  if (!fs.existsSync(ASSET_MAP_PATH)) {
    throw new Error(`Asset map not found at ${ASSET_MAP_PATH}`);
  }
  const { map: assetMap } = JSON.parse(fs.readFileSync(ASSET_MAP_PATH, "utf8"));

  writeThemeToolHtml();
  const fontsLinked = updateThemeCss(assetMap);
  updateThemeScript();
  updateSiteAndRedirects(assetMap);

  const indexMd = parsePageMd(path.join(PAGES_DIR, "index.md"));
  const indexBody = cleanTextLegacyRefs(indexMd.fm.content.body_html || "", assetMap);
  const footerIdx = indexBody.lastIndexOf("<footer ");
  if (footerIdx < 0) throw new Error("Missing <footer in index.md");
  const standardFooter = indexBody.slice(footerIdx);

  const pageFiles = walkMd(PAGES_DIR);
  let toolCount = 0;

  for (const file of pageFiles) {
    const { fm, body } = parsePageMd(file);
    const content = { ...(fm.content || {}) };

    if (typeof content.head_extra === "string") {
      content.head_extra = cleanTextLegacyRefs(content.head_extra, assetMap).trim();
    }
    if (typeof content.body_html === "string") {
      content.body_html = cleanTextLegacyRefs(content.body_html, assetMap);
    }
    if (typeof content.before_html === "string") {
      content.before_html = cleanTextLegacyRefs(content.before_html, assetMap);
    }
    if (typeof content.after_html === "string") {
      content.after_html = cleanTextLegacyRefs(content.after_html, assetMap);
    }
    if (typeof fm.description === "string") {
      fm.description = cleanTextLegacyRefs(fm.description, assetMap);
    }

    const toolSpec = resolveToolSpec(fm.path);
    if (toolSpec) {
      fm.kind = "tool";
      fm.template = "tool.html";
      fm.tool = toolSpec.tool;
      content.tool_jsonld = "off";
      content.tool_arg = toolSpec.arg;
      if (typeof content.body_html === "string") {
        const { before, after } = splitToolHtml(fm.path, content.body_html, standardFooter);
        delete content.body_html;
        content.before_html = before;
        content.after_html = after;
      }
      toolCount += 1;
    }

    fm.content = content;
    writePageMd(file, fm, body);
  }

  // Final audit across pages/ and theme/
  const forbidden = [
    "/_next/",
    "/logo.png",
    "/gallery/previews/",
    "/api/",
    "/studio-plugin/RobloxGuiMakerSync.lua",
    "/manifest.webmanifest",
    "/pro/success",
  ];
  const violations = [];
  for (const dir of [PAGES_DIR, THEME_DIR]) {
    for (const entry of walkAny(dir)) {
      const text = fs.readFileSync(entry, "utf8");
      for (const needle of forbidden) {
        if (text.includes(needle)) {
          violations.push(`${path.relative(SITE_DIR, entry)} contains ${needle}`);
        }
      }
    }
  }
  if (violations.length > 0) {
    throw new Error(`Audit failed:\n${violations.slice(0, 20).join("\n")}`);
  }

  console.log({
    pagesProcessed: pageFiles.length,
    toolPagesConverted: toolCount,
    fontsLinked,
    forbiddenMatches: 0,
  });
}

function walkAny(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkAny(full));
    else out.push(full);
  }
  return out.sort();
}

main();
