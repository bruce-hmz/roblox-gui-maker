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
    products?: () => Promise<Array<{ key: string; name: string; price: number; currency: string; credits?: number }>>;
  };
  ai?: {
    run?: (
      toolKey: string,
      inputs: Record<string, string>,
      onProgress?: (job: { status?: string }) => void,
      options?: { variant?: string }
    ) => Promise<GfAiRunResult>;
  };
}

export function getGF(): GfRuntime | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { GF?: GfRuntime };
  return w.GF ?? null;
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
