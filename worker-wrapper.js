// Outer wrapper around OpenNext's edge middleware + static-asset cache.
// Handles www → apex 308, dispatches /api/* directly to route handlers, serves
// prerendered pages via OpenNext's StaticAssetsIncrementalCache without loading
// the 6.5 MB monolithic server-function bundle, and returns a static 404 shell.
import { runWithCloudflareRequestContext } from "./.open-next/cloudflare/init.js";
import { handler as middlewareHandler } from "./.open-next/middleware/handler.mjs";
import {
  buildWorkerFallbackResponse,
  dispatchWorkerApiRequest,
  populateWorkerProcessEnv,
} from "./app/lib/worker-api-router";
import { reportCrawlerHit } from "./app/lib/pvuv-crawler";

const APEX = "robloxguimaker.app";

export default {
  async fetch(request, env, ctx) {
    const host = (
      request.headers.get("x-forwarded-host") ??
      request.headers.get("host") ??
      ""
    ).replace(/:\d+$/, "");
    const url = new URL(request.url);

    let response;
    if (host === `www.${APEX}`) {
      response = new Response(null, {
        status: 308,
        headers: { Location: `https://${APEX}${url.pathname}${url.search}` },
      });
    } else if (
      url.pathname === "/api" ||
      url.pathname.startsWith("/api/")
    ) {
      populateWorkerProcessEnv(url, env);
      response = await dispatchWorkerApiRequest(request, env);
    } else {
      response = await runWithCloudflareRequestContext(
        request,
        env,
        ctx,
        async () => {
          const reqOrResp = await middlewareHandler(request, env, ctx);
          if (reqOrResp instanceof Response) {
            return reqOrResp;
          }
          return buildWorkerFallbackResponse(request, env);
        }
      );
    }

    reportCrawlerHit(request, response, env, ctx);
    return response;
  },
};
