// Custom-event analytics helper (GA4 + optional PVUV.ai). Safe to call
// anywhere: a no-op on the server, in dev, or when analytics scripts are absent
// (ad-blockers, missing IDs). Mirrors the page_view call in
// app/components/Analytics.tsx to measure funnels across template/tool/editor.
export type TrackParamValue = string | number | boolean | undefined;
export type TrackParams = Record<string, TrackParamValue>;
export type CleanTrackParams = Record<string, string | number | boolean>;

type Gtag = (...args: unknown[]) => void;
type PvuvFn = (
  command: "event",
  name: string,
  props?: CleanTrackParams
) => void;

function stripUndefinedParams(
  params?: TrackParams
): CleanTrackParams | undefined {
  if (!params) return undefined;
  const clean: CleanTrackParams = {};
  let hasEntry = false;
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) {
      clean[key] = value;
      hasEntry = true;
    }
  }
  return hasEntry ? clean : undefined;
}

type QueuedPvuvEvent = {
  name: string;
  params: CleanTrackParams | undefined;
  phForwarded: boolean;
};

const MAX_PVUV_QUEUE = 20;
const PVUV_POLL_INTERVAL_MS = 250;
const PVUV_MAX_POLL_ATTEMPTS = 20;

let pvuvQueue: QueuedPvuvEvent[] = [];
let pvuvPollTimer: ReturnType<typeof setInterval> | null = null;
let pvuvPollAttempts = 0;

function stopPvuvPolling(): void {
  if (pvuvPollTimer !== null) {
    clearInterval(pvuvPollTimer);
    pvuvPollTimer = null;
  }
  pvuvPollAttempts = 0;
}

function sendPvuvEvent(pvuv: PvuvFn, item: QueuedPvuvEvent): void {
  const win =
    typeof window !== "undefined"
      ? (window as unknown as { __phForwarded?: boolean })
      : undefined;
  const prev = win?.__phForwarded;
  if (win && item.phForwarded) {
    win.__phForwarded = true;
  }
  try {
    pvuv("event", item.name, item.params);
  } catch {
    /* analytics must not interrupt user flows */
  } finally {
    if (win && item.phForwarded) {
      win.__phForwarded = prev;
    }
  }
}

function flushPvuvQueue(pvuv: PvuvFn): void {
  if (pvuvQueue.length === 0) return;
  const pending = pvuvQueue;
  pvuvQueue = [];
  stopPvuvPolling();
  for (const item of pending) {
    sendPvuvEvent(pvuv, item);
  }
}

function schedulePvuvFlush(): void {
  if (pvuvPollTimer !== null || typeof setInterval !== "function") return;
  pvuvPollAttempts = 0;
  pvuvPollTimer = setInterval(() => {
    pvuvPollAttempts += 1;
    const win =
      typeof window !== "undefined"
        ? (window as unknown as { pvuv?: PvuvFn })
        : undefined;
    if (typeof win?.pvuv === "function") {
      flushPvuvQueue(win.pvuv);
      return;
    }
    if (pvuvPollAttempts >= PVUV_MAX_POLL_ATTEMPTS) {
      pvuvQueue = [];
      stopPvuvPolling();
    }
  }, PVUV_POLL_INTERVAL_MS);
}

/** @internal Clears any buffered PVUV events; intended for unit tests. */
export function resetPvuvQueueForTests(): void {
  pvuvQueue = [];
  stopPvuvPolling();
}

type PosthogCaptureOptions = {
  send_instantly: boolean;
  transport: "sendBeacon";
};

const POSTHOG_CAPTURE_OPTIONS: PosthogCaptureOptions = {
  send_instantly: true,
  transport: "sendBeacon",
};

export function trackEvent(name: string, params?: TrackParams): void {
  if (typeof window === "undefined") return;
  const win = window as unknown as {
    gtag?: Gtag;
    pvuv?: PvuvFn;
    __phCapture?: (event: string, props?: CleanTrackParams) => void;
    __phLoadScript?: () => void;
    posthog?: {
      capture?: (
        event: string,
        props?: CleanTrackParams,
        options?: PosthogCaptureOptions
      ) => void;
    };
  };
  try {
    win.gtag?.("event", name, params);
  } catch {
    /* analytics must not interrupt user flows */
  }
  const cleanParams = stripUndefinedParams(params);
  let phForwarded = false;
  try {
    if (typeof win.__phCapture === "function") {
      win.__phCapture(name, cleanParams);
      phForwarded = true;
    } else if (typeof win.posthog?.capture === "function") {
      win.__phLoadScript?.();
      win.posthog.capture(name, cleanParams, POSTHOG_CAPTURE_OPTIONS);
      phForwarded = true;
    }
  } catch {
    /* analytics must not interrupt user flows */
  }
  if (typeof win.pvuv === "function") {
    flushPvuvQueue(win.pvuv);
    sendPvuvEvent(win.pvuv, { name, params: cleanParams, phForwarded });
    return;
  }
  if (pvuvQueue.length >= MAX_PVUV_QUEUE) {
    pvuvQueue.shift();
  }
  pvuvQueue.push({ name, params: cleanParams, phForwarded });
  schedulePvuvFlush();
}
