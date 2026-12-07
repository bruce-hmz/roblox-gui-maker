#!/usr/bin/env node
/**
 * Automated Real-User CLS & Tool Smoke Verification Suite for robloxguimaker.app.
 *
 * Simulates the four real-user conditions that vanilla fast headless runs miss:
 *   1. normal            — cold-cache load + idle settle
 *   2. delayed-font      — delays .woff2 webfonts (~350ms) to force fallback -> webfont swap CLS
 *   3. delayed-hydration — delays tool JS (~400ms) + 4x CPU throttle to measure skeleton -> React mount CLS
 *   4. async-auth        — simulates async logged-in Pro member responses resolving at ~600ms
 *                          (hadRecentInput = false) on /editor and /pricing
 *
 * Usage:
 *   node scripts/verify-cls.mjs --base-url https://robloxguimaker.app --screenshot-dir /tmp/rgm-v18-cls-verify
 */

import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
let chromium;
try {
  ({ chromium } = require("playwright"));
} catch {
  try {
    ({ chromium } = require("@playwright/test"));
  } catch {
    ({ chromium } = require("/usr/lib/node_modules/playwright/index.js"));
  }
}

function parseArgs(argv) {
  const opts = {
    baseUrl: "https://robloxguimaker.app",
    screenshotDir: "",
    maxCls: 0.05,
    concurrency: 4,
  };
  for (let i = 2; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--base-url" && argv[i + 1]) opts.baseUrl = argv[++i].replace(/\/+$/, "");
    else if (arg === "--screenshot-dir" && argv[i + 1]) opts.screenshotDir = argv[++i];
    else if (arg === "--max-cls" && argv[i + 1]) opts.maxCls = Number(argv[++i]);
    else if (arg === "--concurrency" && argv[i + 1]) opts.concurrency = Math.max(1, Number(argv[++i]));
  }
  return opts;
}

function getProxyOption() {
  const raw =
    process.env.HTTPS_PROXY ||
    process.env.HTTP_PROXY ||
    process.env.https_proxy ||
    process.env.http_proxy;
  if (!raw) return undefined;
  try {
    const u = new URL(raw);
    return {
      server: `${u.protocol}//${u.host}`,
      username: u.username ? decodeURIComponent(u.username) : undefined,
      password: u.password ? decodeURIComponent(u.password) : undefined,
    };
  } catch {
    return undefined;
  }
}

const CORE_ROUTES = [
  "/",
  "/editor",
  "/editor?template=shop",
  "/editor?template=settings",
  "/editor?example=simulator-shop",
  "/editor?prompt=create%20a%20medieval%20shop%20ui",
  "/pricing",
  "/roblox-shirt-template-maker",
  "/gamepass-icon-maker",
  "/studio-plugin",
  "/templates/admin-panel",
  "/kits/tower-defense-kit",
  "/zh/kits/tower-defense-kit",
];

const EXTRA_TOOL_ROUTES = [
  "/roblox-shirt-tester",
  "/roblox-thumbnail-maker",
  "/roblox-ui-sizer",
  "/avatar",
];

const VIEWPORTS = [
  { name: "desktop-1440", width: 1440, height: 900 },
  { name: "desktop-1280", width: 1280, height: 800 },
  { name: "mobile-390", width: 390, height: 844 },
];

async function measureRoute(browser, baseUrl, routePath, viewport, mode) {
  const ctx = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
  });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
  if (mode.cpuRate && mode.cpuRate > 1) {
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: mode.cpuRate });
  }

  await page.route("**/*", async (route) => {
    const url = route.request().url();
    const rtype = route.request().resourceType();
    if (/posthog\.com|googletagmanager\.com|google-analytics\.com/.test(url)) {
      return route.abort();
    }
    // Stub live AI calls on /editor?prompt= so we don't burn real AI credits while still testing prompt flow
    if (mode.stubAi && (/\/_gf\/ai\/|\/api\/generate-gui/.test(url))) {
      await new Promise((r) => setTimeout(r, 350));
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          ok: true,
          fallbackUsed: "template",
          screenType: "shop",
          scene: [],
        }),
      });
    }
    if (mode.fontDelay > 0 && (rtype === "font" || /\.woff2?(\?|$)/i.test(url))) {
      await new Promise((r) => setTimeout(r, mode.fontDelay));
    } else if (
      mode.jsDelay > 0 &&
      (rtype === "script" || /\.js(\?|$)/i.test(url)) &&
      /\/_s\/|cdn\.jsdelivr/.test(url)
    ) {
      await new Promise((r) => setTimeout(r, mode.jsDelay));
    }
    try {
      await route.continue();
    } catch {}
  });

  if (mode.mockAsyncAuth) {
    await page.addInitScript(() => {
      // Simulate delayed logged-in Pro member resolution at ~600ms (hadRecentInput = false)
      const patchGf = () => {
        const gf = window.GF;
        if (!gf || gf.__clsMocked) return false;
        gf.__clsMocked = true;
        gf.me = () =>
          new Promise((resolve) =>
            setTimeout(
              () =>
                resolve({
                  logged_in: true,
                  email: "qa-pro@robloxguimaker.app",
                  credits: { total: 150 },
                }),
              600
            )
          );
        if (gf.credits) {
          gf.credits.unlocked = () =>
            new Promise((resolve) =>
              setTimeout(
                () =>
                  resolve({
                    "pro:all-access": true,
                    "pro:starter:tower-defense-kit": true,
                  }),
                620
              )
            );
        }
        window.dispatchEvent(new CustomEvent("gf:me"));
        return true;
      };
      const timer = setInterval(() => {
        if (patchGf()) clearInterval(timer);
      }, 25);
      setTimeout(() => clearInterval(timer), 6000);
    });
  }

  await page.addInitScript(() => {
    window.__clsEntries = [];
    window.__clsTotal = 0;
    window.__fcp = null;
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        if (e.name === "first-contentful-paint") window.__fcp = Math.round(e.startTime);
      }
    }).observe({ type: "paint", buffered: true });

    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        if (!e.hadRecentInput) {
          window.__clsTotal += e.value;
          const sources = (e.sources || []).map((s) => {
            const el = s.node;
            let desc = "(detached)";
            if (el && el.nodeType === 1) {
              const cls =
                typeof el.className === "string"
                  ? el.className.split(/\s+/).slice(0, 3).join(".")
                  : "";
              const txt = (el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 36);
              desc = `<${el.tagName.toLowerCase()}${cls ? "." + cls : ""}> "${txt}"`;
            }
            const p = s.previousRect;
            const c = s.currentRect;
            return {
              desc,
              prev: p ? [Math.round(p.x), Math.round(p.y), Math.round(p.width), Math.round(p.height)] : null,
              curr: c ? [Math.round(c.x), Math.round(c.y), Math.round(c.width), Math.round(c.height)] : null,
            };
          });
          window.__clsEntries.push({
            t: Math.round(e.startTime),
            v: Number(e.value.toFixed(4)),
            sources,
          });
        }
      }
    }).observe({ type: "layout-shift", buffered: true });
  });

  const pageErrors = [];
  const preloadWarnings = [];
  page.on("pageerror", (err) => pageErrors.push(err.message));
  page.on("console", (msg) => {
    if (msg.type() === "warning" && /preloaded using link preload but not used/i.test(msg.text())) {
      preloadWarnings.push(msg.text());
    }
  });

  await page.goto(baseUrl + routePath, { waitUntil: "domcontentloaded", timeout: 30000 });
  const settleMs =
    Math.max(mode.fontDelay || 0, mode.jsDelay || 0) + (mode.mockAsyncAuth ? 1600 : 1200);
  await page.waitForTimeout(settleMs);
  await page.evaluate(() => document.fonts.ready).catch(() => {});
  await page.waitForTimeout(350);

  const metrics = await page.evaluate(() => {
    const entries = window.__clsEntries || [];
    let maxWin = 0;
    let curWin = 0;
    let winStart = 0;
    let prevT = -9999;
    for (const e of entries) {
      if (e.t - prevT > 1000 || e.t - winStart > 5000) {
        curWin = e.v;
        winStart = e.t;
      } else {
        curWin += e.v;
      }
      prevT = e.t;
      if (curWin > maxWin) maxWin = curWin;
    }
    const mount = document.querySelector("[data-rgm-mount]");
    return {
      fcp: window.__fcp,
      cls: Number(maxWin.toFixed(4)),
      sum: Number((window.__clsTotal || 0).toFixed(4)),
      mountH: mount ? Math.round(mount.getBoundingClientRect().height) : null,
      entries: entries.filter((e) => e.v >= 0.002),
    };
  });

  await ctx.close();
  return {
    routePath,
    viewport: viewport.name,
    mode: mode.name,
    ...metrics,
    pageErrors,
    preloadWarnings,
  };
}

async function runSmokeAndScreenshots(browser, baseUrl, screenshotDir) {
  const smokeResults = [];
  const savedScreenshots = [];
  if (screenshotDir) fs.mkdirSync(screenshotDir, { recursive: true });

  const captureTargets = [
    { path: "/", slug: "home" },
    { path: "/editor?template=shop", slug: "editor-shop" },
    { path: "/pricing", slug: "pricing" },
    { path: "/roblox-shirt-template-maker", slug: "shirt-template-maker" },
    { path: "/gamepass-icon-maker", slug: "gamepass-icon-maker" },
  ];

  // Desktop interactive smoke + screenshots
  for (const target of captureTargets) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route("**/*", (route) => {
      if (/posthog\.com|googletagmanager\.com|google-analytics\.com/.test(route.request().url())) {
        return route.abort();
      }
      return route.continue();
    });
    await page.goto(baseUrl + target.path, { waitUntil: "domcontentloaded", timeout: 30000 });
    await page.waitForTimeout(1600);
    await page.evaluate(() => document.fonts.ready).catch(() => {});

    let checkDetail = "rendered";
    if (target.slug === "editor-shop") {
      const luauBtn = page.locator('button[aria-label="Copy Luau"]');
      await luauBtn.waitFor({ state: "visible", timeout: 8000 });
      const codeVisible = await page.locator("pre, code").first().isVisible().catch(() => false);
      const authChipVisible = await page.locator('[data-rgm-injected="toolbar-auth"]').isVisible();
      checkDetail = `CopyLuau=visible, CodePanel=${codeVisible}, AuthChip=${authChipVisible}`;
      if (!authChipVisible) throw new Error("Editor toolbar auth chip missing");
    } else if (target.slug === "pricing") {
      const bodyText = await page.locator("[data-rgm-mount]").innerText();
      const has490 = bodyText.includes("4.90");
      const has1490 = bodyText.includes("14.90");
      const hasSelect = await page.locator("[data-rgm-mount] select").isVisible();
      const topBarInjected = await page.evaluate(() => {
        const firstBar = document.querySelector("[data-rgm-mount] > div > div");
        return firstBar ? Boolean(firstBar.querySelector('[data-rgm-injected="pricing-login"]')) : false;
      });
      checkDetail = `4.90=${has490}, 14.90=${has1490}, kitSelect=${hasSelect}, topBarBug=${topBarInjected}`;
      if (!has490 || !has1490 || !hasSelect || topBarInjected) {
        throw new Error(`Pricing smoke failed: ${checkDetail}`);
      }
    } else if (target.slug === "shirt-template-maker") {
      const imgLoaded = await page.evaluate(() => {
        const img = document.querySelector('[data-rgm-mount] img[alt*="585x559"]');
        return Boolean(img && img.complete && img.naturalWidth > 0);
      });
      checkDetail = `uvSheetImgLoaded=${imgLoaded}`;
      if (!imgLoaded) throw new Error("Shirt template maker UV preview image did not load");
    } else if (target.slug === "gamepass-icon-maker") {
      const imgLoaded = await page.evaluate(() => {
        const img = document.querySelector('[data-rgm-mount] img[alt*="Gamepass icon preview"]');
        return Boolean(img && img.complete && img.naturalWidth > 0);
      });
      checkDetail = `iconPreviewLoaded=${imgLoaded}`;
      if (!imgLoaded) throw new Error("Gamepass icon maker preview did not load");
    }

    if (screenshotDir) {
      const outPath = path.join(screenshotDir, `${target.slug}-desktop-1440.png`);
      await page.screenshot({ path: outPath, fullPage: false });
      savedScreenshots.push(outPath);
    }
    smokeResults.push({ target: target.path, viewport: "1440x900", ok: errors.length === 0, detail: checkDetail, errors });
    await ctx.close();
  }

  // Mobile screenshots
  if (screenshotDir) {
    for (const target of captureTargets) {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const page = await ctx.newPage();
      await page.route("**/*", (route) => {
        if (/posthog\.com|googletagmanager\.com|google-analytics\.com/.test(route.request().url())) {
          return route.abort();
        }
        return route.continue();
      });
      await page.goto(baseUrl + target.path, { waitUntil: "domcontentloaded", timeout: 30000 });
      await page.waitForTimeout(1600);
      await page.evaluate(() => document.fonts.ready).catch(() => {});
      const outPath = path.join(screenshotDir, `${target.slug}-mobile-390.png`);
      await page.screenshot({ path: outPath, fullPage: false });
      savedScreenshots.push(outPath);
      await ctx.close();
    }
  }

  return { smokeResults, savedScreenshots };
}

async function runPool(items, concurrency, fn) {
  const out = new Array(items.length);
  let idx = 0;
  async function worker() {
    while (idx < items.length) {
      const cur = idx++;
      out[cur] = await fn(items[cur]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker));
  return out;
}

async function main() {
  const opts = parseArgs(process.argv);
  const browser = await chromium.launch({ headless: true, proxy: getProxyOption() });

  const jobs = [];
  for (const vp of VIEWPORTS) {
    // 1. Normal cold-cache across all core routes
    for (const r of CORE_ROUTES) {
      jobs.push({
        routePath: r,
        viewport: vp,
        mode: { name: "normal", fontDelay: 0, jsDelay: 0, cpuRate: 1, stubAi: r.includes("prompt=") },
      });
    }
    // 2. Delayed webfont swap (350ms) across key routes
    for (const r of ["/", "/editor?template=shop", "/pricing", "/roblox-shirt-template-maker", "/gamepass-icon-maker", "/studio-plugin", "/templates/admin-panel"]) {
      jobs.push({
        routePath: r,
        viewport: vp,
        mode: { name: "delayed-font", fontDelay: 350, jsDelay: 0, cpuRate: 1 },
      });
    }
    // 3. Delayed tool hydration (400ms + 4x CPU) across all tool routes
    for (const r of [
      "/editor",
      "/editor?template=shop",
      "/editor?template=settings",
      "/editor?example=simulator-shop",
      "/pricing",
      "/roblox-shirt-template-maker",
      "/gamepass-icon-maker",
      "/kits/tower-defense-kit",
      "/zh/kits/tower-defense-kit",
      ...EXTRA_TOOL_ROUTES,
    ]) {
      jobs.push({
        routePath: r,
        viewport: vp,
        mode: { name: "delayed-hydration", fontDelay: 0, jsDelay: 400, cpuRate: 4 },
      });
    }
    // 4. Async logged-in Pro member API resolving at 600ms on /editor & /pricing
    for (const r of ["/editor", "/editor?template=shop", "/pricing"]) {
      jobs.push({
        routePath: r,
        viewport: vp,
        mode: { name: "async-auth", fontDelay: 350, jsDelay: 400, cpuRate: 4, mockAsyncAuth: true },
      });
    }
  }

  console.log(`Running ${jobs.length} CLS verification checks against ${opts.baseUrl} (max CLS=${opts.maxCls})...`);
  const results = await runPool(jobs, opts.concurrency, (job) =>
    measureRoute(browser, opts.baseUrl, job.routePath, job.viewport, job.mode)
  );

  let failures = 0;
  for (const r of results) {
    const pass = r.cls <= opts.maxCls && r.pageErrors.length === 0;
    if (!pass) failures += 1;
    const tag = pass ? "PASS" : "FAIL";
    console.log(
      `[${tag}] ${r.viewport.padEnd(12)} | ${r.mode.padEnd(17)} | ${r.routePath.padEnd(46)} | CLS=${r.cls.toFixed(4)} | errs=${r.pageErrors.length} | preloadWarn=${r.preloadWarnings.length}`
    );
    if (!pass || r.cls > 0.01) {
      for (const e of r.entries) {
        console.log(
          `   @${e.t}ms +${e.v}: ` +
            e.sources.map((s) => `${s.desc} ${JSON.stringify(s.prev)}->${JSON.stringify(s.curr)}`).join(" ; ")
        );
      }
      if (r.pageErrors.length) console.log("   pageErrors:", r.pageErrors);
    }
  }

  const { smokeResults, savedScreenshots } = await runSmokeAndScreenshots(
    browser,
    opts.baseUrl,
    opts.screenshotDir
  );
  console.log("\n=== Interactive Tool Smoke Checks ===");
  for (const s of smokeResults) {
    console.log(`[${s.ok ? "PASS" : "FAIL"}] ${s.target} (${s.viewport}) — ${s.detail}`);
    if (!s.ok) failures += 1;
  }
  if (savedScreenshots.length) {
    console.log("\n=== Saved Screenshots ===");
    for (const p of savedScreenshots) console.log(" ", p);
  }

  await browser.close();
  console.log(`\nSummary: ${results.length - failures}/${results.length} passed, ${failures} failed.`);
  if (failures > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
