export interface GfAiOutput {
  type?: string;
  url?: string;
  text?: string;
  data?: unknown;
}

export interface GfAiRunResult {
  status?: string;
  outputs?: GfAiOutput[];
  data?: unknown;
  text?: string;
}

export interface GfMemberInfo {
  id?: string;
  guest?: boolean;
  name?: string | null;
  email?: string | null;
  credits?: {
    total?: number;
    gift?: number;
    paid?: number;
    sub?: number;
  } | number;
}

export interface GfMePayload {
  logged_in?: boolean;
  member?: GfMemberInfo | null;
  credits?: number | { total?: number; gift?: number; paid?: number; sub?: number };
}

export interface GfAiProgressJob {
  id?: string;
  status?: string;
  lane?: string;
  stage?: string;
  stage_seconds_left?: number;
  skip_cost?: number;
  error?: string;
  message?: string;
}

export interface GfAiVariantInfo {
  key: string;
  cost: number;
  min_level?: number;
  available: boolean;
  free_left: number | null;
  maintenance?: { until?: number; note?: string };
}

export interface GfPayProductInfo {
  key: string;
  name: string;
  price: number;
  currency: string;
  credits?: number;
  buyable?: boolean;
  providers?: string[];
}

export interface GfRuntime {
  login?: () => void | Promise<void>;
  logout?: () => void | Promise<void>;
  me?: () => Promise<GfMePayload | null>;
  refresh?: () => Promise<GfMePayload | null>;
  restore?: (email: string) => Promise<{ ok: boolean }>;
  credits?: {
    (): Promise<Array<{ delta: number; label: string; at: number; ref?: string }>>;
    spend?: (
      key: string,
      amount: number,
      note?: string
    ) => Promise<{ key: string; amount: number; already?: boolean; at?: number; credits?: number }>;
    unlocked?: (
      keys?: string[] | string
    ) => Promise<Record<string, { amount: number; at: number }>>;
  };
  pay?: {
    buy?: (
      productKey: string,
      provider?: string,
      options?: { newTab?: boolean }
    ) => Promise<unknown>;
    products?: (options?: { all?: boolean }) => Promise<GfPayProductInfo[]>;
  };
  ai?: {
    run?: (
      toolKey: string,
      inputs: Record<string, unknown>,
      onProgress?: (job: GfAiProgressJob) => void,
      options?: { variant?: string }
    ) => Promise<GfAiRunResult>;
    upload?: (
      file: File | Blob,
      options?: { pair?: string }
    ) => Promise<{ url: string; width?: number; height?: number }>;
    variants?: (toolKey: string) => Promise<GfAiVariantInfo[]>;
    skip?: (jobId: string) => Promise<GfAiRunResult>;
  };
}

export function getGF(): GfRuntime | null {
  if (typeof window === "undefined") return null;
  const api = (window as unknown as { GF?: GfRuntime }).GF;
  if (!api) return null;
  return api;
}

export function extractCreditsTotal(me: GfMePayload | null | undefined): number {
  if (!me) return 0;
  if (typeof me.credits === "number") return me.credits;
  if (me.credits && typeof me.credits.total === "number") return me.credits.total;
  const mc = me.member?.credits;
  if (typeof mc === "number") return mc;
  if (mc && typeof mc.total === "number") return mc.total;
  return 0;
}
