// Synchronous, zero-network PostHog bootstrap script for production HTML <head>.
// Shared between Next.js (layout.tsx) and GeFeiSites (settings.head_html) so
// cross-page navigations share the exact `rgm:ph-pending:v1` sessionStorage
// bridge, never drop early events before array.js finishes loading, and never
// double-report events across window.__phCapture and window.pvuv.

export const POSTHOG_PENDING_KEY = "rgm:ph-pending:v1";
export const POSTHOG_PENDING_TTL_MS = 60_000;
export const PROMPT_SUBMITTED_KEY = "rgm:prompt-submitted:v1";

export const GFS_PVUV_ALLOW_EVENTS = [
  "ai_prompt_submit",
  "ai_generate_success",
  "ai_scene_first_edit",
  "ai_export",
  "export_code",
  "export_rbxmx_click",
  "copy_plugin_json",
  "download_project",
  "studio_plugin_download",
  "shirt_template_export",
  "kit_pro_download_click",
  "icon_pack_pro_click",
  "begin_checkout",
  "avatar_shop_click",
  "share",
  "like",
  "comment",
  "signup",
  "purchase",
  "renewal",
  "refund",
] as const;

export type PosthogBootstrapOptions = {
  capturePageview?: true | "history_change";
  includeUiHost?: boolean;
};

export function buildPosthogBootstrapScript(
  posthogKey: string,
  options: PosthogBootstrapOptions = {}
): string {
  const keyJson = JSON.stringify(posthogKey);
  const pendingKeyJson = JSON.stringify(POSTHOG_PENDING_KEY);
  const capturePageview = options.capturePageview ?? "history_change";
  const includeUiHost = options.includeUiHost ?? true;
  const initConfig: Record<string, unknown> = {
    api_host: "https://us.i.posthog.com",
    ...(includeUiHost ? { ui_host: "https://us.posthog.com" } : {}),
    person_profiles: "identified_only",
    capture_pageview: capturePageview,
    capture_pageleave: true,
  };
  const initConfigJson = JSON.stringify(initConfig);

  return `(function(){if(window.__phLoaded||!/^https?:$/.test(location.protocol)||!/^(www\\.)?robloxguimaker\\.app$/i.test(location.hostname))return;window.__phLoaded=1;var PENDING_KEY=${pendingKeyJson},TTL=${POSTHOG_PENDING_TTL_MS},scriptLoaded=0,pending=[],recent=null;window.__phDrainedEvents=window.__phDrainedEvents||{};function sig(n,p){try{return n+"\\0"+JSON.stringify(p||{});}catch(_){return n;}}function loadPHScript(){if(scriptLoaded)return;scriptLoaded=1;var p=document.createElement("script");p.type="text/javascript";p.crossOrigin="anonymous";p.async=true;p.src="https://us-assets.i.posthog.com/static/array.js";var r=document.getElementsByTagName("script")[0];if(r&&r.parentNode){r.parentNode.insertBefore(p,r);}else{(document.head||document.documentElement).appendChild(p);}}window.__phLoadScript=loadPHScript;!function(e){var o,n,u;e.__SV||(window.posthog=e,e._i=[],e.init=function(i,s,a){function g(t,m){var d=m.split(".");2==d.length&&(t=t[d[0]],m=d[1]),t[m]=function(){t.push([m].concat(Array.prototype.slice.call(arguments,0)))}}u=e;for(void 0!==a?u=e[a]=[]:a="posthog",u.people=u.people||[],u.toString=function(t){var m="posthog";return"posthog"!==a&&(m+="."+a),t||(m+=" (stub)"),m},u.people.toString=function(){return u.toString(1)+".people (stub)"},o="init capture register register_once register_for_session unregister opt_out_capturing has_opted_out_capturing opt_in_capturing reset isFeatureEnabled getFeatureFlag getFeatureFlagPayload reloadFeatureFlags group updateEarlyAccessFeatureEnrollment getEarlyAccessFeatures on onFeatureFlags onSessionId getSurveys getActiveMatchingSurveys renderSurvey canRenderSurvey identify setPersonProperties".split(" "),n=0;n<o.length;n++)g(u,o[n]);e._i.push([i,s,a])},e.__SV=1)}(window.posthog||[]);window.posthog.init(${keyJson},${initConfigJson});window.__phConsumeRecent=function(name,props){if(!recent)return false;var now=Date.now();if(now-recent.ts>250){recent=null;return false;}if(recent.key===sig(name,props)){recent=null;return true;}return false;};window.__phCapture=function(name,props,fromPvuv){loadPHScript();var cleanProps=props||{};if(!fromPvuv){recent={key:sig(name,cleanProps),ts:Date.now()};}if(!window.posthog||!window.posthog.__loaded){pending.push({name:name,props:cleanProps,ts:Date.now()});}try{if(window.posthog&&typeof window.posthog.capture==="function"){window.posthog.capture(name,cleanProps,{send_instantly:true,transport:"sendBeacon"});}}catch(_){}};window.addEventListener("pagehide",function(){if(pending.length&&(!window.posthog||!window.posthog.__loaded)){try{sessionStorage.setItem(PENDING_KEY,JSON.stringify(pending));}catch(_){}}});try{var raw=sessionStorage.getItem(PENDING_KEY);if(raw){sessionStorage.removeItem(PENDING_KEY);var arr=JSON.parse(raw);if(Array.isArray(arr)){var now=Date.now();for(var i=0;i<arr.length;i++){var item=arr[i];if(item&&typeof item.name==="string"&&typeof item.ts==="number"&&now-item.ts<TTL){window.__phDrainedEvents[item.name]=true;window.__phCapture(item.name,item.props&&typeof item.props==="object"?item.props:{},true);}}}}}catch(_){}function scheduleLoad(){if(typeof window.requestIdleCallback==="function"){window.requestIdleCallback(loadPHScript,{timeout:1000});}else{setTimeout(loadPHScript,1000);}}if(document.readyState==="loading"){document.addEventListener("DOMContentLoaded",scheduleLoad,{once:true});}else{scheduleLoad();}})();`;
}

export function buildGfsPvuvWrapperScript(): string {
  const allowMap = Object.fromEntries(GFS_PVUV_ALLOW_EVENTS.map((e) => [e, 1]));
  return `(function(){var ALLOW=${JSON.stringify(allowMap)};function wrap(fn){if(typeof fn!=="function"||fn.__gfConvFiltered)return fn;if(!fn.q)fn.q=[];var w=function(cmd,name,props){if(cmd==="event"&&typeof name==="string"){if(!window.__phForwarded){try{var consumed=typeof window.__phConsumeRecent==="function"&&window.__phConsumeRecent(name,props||{});if(!consumed){if(typeof window.__phCapture==="function"){window.__phCapture(name,props||{},true);}else if(window.posthog&&typeof window.posthog.capture==="function"){window.posthog.capture(name,props||{},{send_instantly:true,transport:"sendBeacon"});}}}catch(_){}}if(!ALLOW[name])return;}return fn.apply(this,arguments);};try{Object.keys(fn).forEach(function(k){w[k]=fn[k];});w.q=fn.q;}catch(_){}w.__gfConvFiltered=true;return w;}var stub=function(){stub.q.push(arguments);};stub.q=[];var cur=wrap(window.pvuv||stub);try{Object.defineProperty(window,"pvuv",{configurable:true,enumerable:true,get:function(){return cur;},set:function(v){cur=wrap(v);}});}catch(_){window.pvuv=cur;}})();`;
}
