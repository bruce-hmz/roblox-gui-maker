#!/usr/bin/env node
// Post-build asset stager & invariant check for the slim Cloudflare Worker.
// 1. Verifies every /api/* route is handled by app/lib/worker-api-router.ts.
// 2. Verifies every non-API Next.js route is statically prerendered (no dynamic SSR).
// 3. Stages .open-next/cache -> .open-next/assets/cdn-cgi/_next_cache.
// 4. Stages .next/server/app/_not-found.html -> .open-next/assets/cdn-cgi/_rgm_not_found.html.
// 5. Pre-builds all Pro Kit & Icon Pack ZIPs into .open-next/assets/cdn-cgi/_rgm_pro_bundles/.

import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const NEXT_DIR = join(ROOT, ".next");
const OPEN_NEXT_DIR = join(ROOT, ".open-next");
const ASSETS_DIR = join(OPEN_NEXT_DIR, "assets");
const require = createRequire(import.meta.url);

function loadBundledModule(entryCode) {
  const result = buildSync({
    stdin: {
      contents: entryCode,
      resolveDir: ROOT,
      loader: "ts",
    },
    bundle: true,
    format: "cjs",
    platform: "node",
    write: false,
  });
  const mod = { exports: {} };
  const fn = new Function("exports", "require", "module", result.outputFiles[0].text);
  fn(mod.exports, require, mod);
  return mod.exports;
}

const { WORKER_API_PATHS } = loadBundledModule(
  `export { WORKER_API_PATHS } from "./app/lib/worker-api-router";`
);

const appPathsManifest = JSON.parse(
  readFileSync(join(NEXT_DIR, "app-path-routes-manifest.json"), "utf8")
);
const prerenderManifest = JSON.parse(
  readFileSync(join(NEXT_DIR, "prerender-manifest.json"), "utf8")
);

const apiPathSet = new Set(WORKER_API_PATHS);
const prerenderedRoutes = prerenderManifest.routes ?? {};
const prerenderedDynamicRoutes = prerenderManifest.dynamicRoutes ?? {};

const missingApiRoutes = [];
const unprerenderedPages = [];

for (const route of Object.values(appPathsManifest)) {
  if (route === "/_not-found" || route === "/_global-error") {
    continue;
  }
  if (route === "/api" || route.startsWith("/api/")) {
    if (!apiPathSet.has(route)) {
      missingApiRoutes.push(route);
    }
    continue;
  }

  const isStatic = Object.hasOwn(prerenderedRoutes, route);
  const dynamicMeta = Object.hasOwn(prerenderedDynamicRoutes, route)
    ? prerenderedDynamicRoutes[route]
    : undefined;
  const isClosedDynamic = Boolean(dynamicMeta && dynamicMeta.fallback === null);
  if (!isStatic && !isClosedDynamic) {
    unprerenderedPages.push(route);
  }
}

assert.equal(
  missingApiRoutes.length,
  0,
  `API routes missing from WORKER_API_PATHS in app/lib/worker-api-router.ts: ${missingApiRoutes.join(", ")}`
);
assert.equal(
  unprerenderedPages.length,
  0,
  `Non-API routes are not statically prerendered (would require server-functions/default/handler.mjs): ${unprerenderedPages.join(", ")}`
);

const cacheSourceDir = join(OPEN_NEXT_DIR, "cache");
assert(existsSync(cacheSourceDir), `Missing OpenNext cache directory: ${cacheSourceDir}`);
const staticCacheDir = join(ASSETS_DIR, "cdn-cgi", "_next_cache");
rmSync(staticCacheDir, { recursive: true, force: true });
mkdirSync(dirname(staticCacheDir), { recursive: true });
cpSync(cacheSourceDir, staticCacheDir, { recursive: true });

const notFoundSource = join(NEXT_DIR, "server", "app", "_not-found.html");
assert(existsSync(notFoundSource), `Missing Next.js 404 page: ${notFoundSource}`);
const notFoundDest = join(ASSETS_DIR, "cdn-cgi", "_rgm_not_found.html");
mkdirSync(dirname(notFoundDest), { recursive: true });
cpSync(notFoundSource, notFoundDest);

const { KITS, createAllIconsPackZip, createKitProPackage } = loadBundledModule(`
  export { KITS } from "./app/editor/kits";
  export { createAllIconsPackZip, createKitProPackage } from "./app/editor/kit-package";
`);

const bundlesDir = join(ASSETS_DIR, "cdn-cgi", "_rgm_pro_bundles");
rmSync(bundlesDir, { recursive: true, force: true });
mkdirSync(bundlesDir, { recursive: true });

for (const kit of KITS) {
  const pkg = createKitProPackage(kit);
  writeFileSync(join(bundlesDir, `${kit.slug}.zip`), pkg.bytes);
}
const allIconsPkg = createAllIconsPackZip();
writeFileSync(join(bundlesDir, "all-icons.zip"), allIconsPkg.bytes);

console.log(
  `Prepared Worker assets: ${Object.keys(prerenderedRoutes).length} static routes, ${apiPathSet.size} API routes, 404 shell, and ${KITS.length + 1} Pro ZIP bundles.`
);
