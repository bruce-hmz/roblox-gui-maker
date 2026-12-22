"use client";

import Link from "next/link";
import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";
import { Toolbar } from "./Toolbar";
import { getSiteLogoSrc } from "../lib/site-assets";
import { Palette } from "./Palette";
import { Canvas } from "./Canvas";
import { PropertiesPanel } from "./PropertiesPanel";
import { CodePanel, type CodeOutput } from "./CodePanel";
import { ScenePreview } from "./ScenePreview";
import { SAMPLE_SCENE, type DeviceKind, type RobloxClass, type SceneNode } from "./catalog";
import { exampleScene, getAiExample } from "./ai/examples";
import { getTemplate } from "./templates";
import { applyTheme, getTheme } from "./themes";
import {
  parseSceneDocument,
  sanitizeScene,
  sceneDocumentFilename,
  serializeSceneDocument,
} from "./persistence";
import {
  applyPreviewAction,
  createNode,
  createPreviewVisibility,
  duplicateSubtree,
  generateLuau,
  reparentNode,
  reorderSibling,
  removeSubtree,
  previewActionNotice,
  shade,
  type PreviewVisibility,
} from "./scene";
import { generateServerLuau } from "./server-luau";
import { createProjectPackage } from "./project-package";
import { ProUpgradeModal } from "../components/ProUpgradeModal";
import { AiUiArtModal } from "./AiUiArtModal";
import { StudioSyncModal } from "./StudioSyncModal";
import {
  disconnectStudioSession,
  loadStoredSyncSession,
  pairStudioSession,
  pushStudioScene,
  saveStoredSyncSession,
  type StudioSyncMode,
  type StudioSyncSession,
} from "./studio-sync";
import { AI_HANDOFF_KEY, type AiHandoff } from "../lib/ai-handoff";
import { copyTextToClipboard, triggerBlobDownload } from "../lib/browser-io";
import { generateGuiScene } from "../lib/ai-client";
import { PROMPT_SUBMITTED_KEY } from "../lib/posthog-bootstrap";
import { loadClientProStatus, requestEditorRbxmxExport } from "../lib/pro-client";
import { trackEvent } from "../lib/track";
import {
  ONBOARDING_COPY,
  markOnboardingSeen,
  onboardingSeen,
  pickOnboardingNode,
} from "./onboarding";

const EDITOR_AI_CHIPS = [
  "Simulator shop with 6 game passes",
  "Anime battleground HUD",
  "RPG inventory with 20 slots",
];

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));
const cloneScene = (s: SceneNode[]): SceneNode[] =>
  s.map((n) => ({
    ...n,
    pos: { ...n.pos },
    size: { ...n.size },
    ...(n.posOffset ? { posOffset: { ...n.posOffset } } : {}),
    ...(n.sizeOffset ? { sizeOffset: { ...n.sizeOffset } } : {}),
    ...(n.anchor ? { anchor: { ...n.anchor } } : {}),
    ...(n.minSize ? { minSize: { ...n.minSize } } : {}),
    ...(n.maxSize ? { maxSize: { ...n.maxSize } } : {}),
    ...(n.stroke ? { stroke: { ...n.stroke } } : {}),
    ...(n.gradient
      ? {
          gradient: {
            stops: n.gradient.stops.map((st) => ({ ...st })),
            ...(n.gradient.rotation !== undefined
              ? { rotation: n.gradient.rotation }
              : {}),
          },
        }
      : {}),
    ...(n.action
      ? {
          action: {
            ...n.action,
            ...("transition" in n.action && n.action.transition
              ? { transition: { ...n.action.transition } }
              : {}),
          },
        }
      : {}),
  }));

function vecEqual(
  a?: { x: number; y: number },
  b?: { x: number; y: number }
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.x === b.x && a.y === b.y;
}

function gradientsEqual(a?: SceneNode["gradient"], b?: SceneNode["gradient"]): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  if (a.rotation !== b.rotation || a.stops.length !== b.stops.length) return false;
  for (let i = 0; i < a.stops.length; i++) {
    if (a.stops[i]!.at !== b.stops[i]!.at || a.stops[i]!.color !== b.stops[i]!.color) {
      return false;
    }
  }
  return true;
}

function actionsEqual(a?: SceneNode["action"], b?: SceneNode["action"]): boolean {
  if (a === b) return true;
  if (!a || !b || a.type !== b.type) return false;
  if (a.type === "hideGui") return true;
  if (a.type === "remoteEvent" && b.type === "remoteEvent") {
    return a.eventName === b.eventName && a.argument === b.argument;
  }
  if (a.type === "teleport" && b.type === "teleport") {
    return a.placeId === b.placeId;
  }
  if (
    (a.type === "show" || a.type === "hide" || a.type === "toggle") &&
    (b.type === "show" || b.type === "hide" || b.type === "toggle")
  ) {
    if (a.targetId !== b.targetId) return false;
    const ta = "transition" in a ? a.transition : undefined;
    const tb = "transition" in b ? b.transition : undefined;
    if (ta === tb) return true;
    if (!ta || !tb) return false;
    return (
      ta.style === tb.style &&
      ta.direction === tb.direction &&
      ta.duration === tb.duration
    );
  }
  return false;
}

function nodesEqual(a: SceneNode, b: SceneNode): boolean {
  if (a === b) return true;
  if (
    a.id !== b.id ||
    a.cls !== b.cls ||
    a.name !== b.name ||
    a.parentId !== b.parentId ||
    a.color !== b.color ||
    a.transparency !== b.transparency ||
    a.cornerRadius !== b.cornerRadius ||
    a.zindex !== b.zindex ||
    a.layoutOrder !== b.layoutOrder ||
    a.text !== b.text ||
    a.textColor !== b.textColor ||
    a.textSize !== b.textSize ||
    a.textScaled !== b.textScaled ||
    a.textWrapped !== b.textWrapped ||
    a.font !== b.font ||
    a.layout !== b.layout ||
    a.padding !== b.padding ||
    a.rotation !== b.rotation ||
    a.aspectRatio !== b.aspectRatio ||
    a.initialVisible !== b.initialVisible ||
    a.image !== b.image ||
    a.imageColor !== b.imageColor ||
    !vecEqual(a.pos, b.pos) ||
    !vecEqual(a.size, b.size) ||
    !vecEqual(a.posOffset, b.posOffset) ||
    !vecEqual(a.sizeOffset, b.sizeOffset) ||
    !vecEqual(a.anchor, b.anchor) ||
    !vecEqual(a.minSize, b.minSize) ||
    !vecEqual(a.maxSize, b.maxSize)
  ) {
    return false;
  }
  if (a.stroke !== b.stroke) {
    if (
      !a.stroke ||
      !b.stroke ||
      a.stroke.color !== b.stroke.color ||
      a.stroke.transparency !== b.stroke.transparency ||
      a.stroke.thickness !== b.stroke.thickness
    ) {
      return false;
    }
  }
  if (!gradientsEqual(a.gradient, b.gradient)) return false;
  if (!actionsEqual(a.action, b.action)) return false;
  return true;
}

const scenesEqual = (left: SceneNode[], right: SceneNode[]) => {
  if (left === right) return true;
  if (left.length !== right.length) return false;
  for (let i = 0; i < left.length; i++) {
    if (!nodesEqual(left[i]!, right[i]!)) return false;
  }
  return true;
};

// ---- persistence (localStorage) -------------------------------------------
const STORAGE_KEY = "rgm:scene:v1";
type Saved = { scene: SceneNode[]; selectedId: string | null };

function loadSaved(): Saved | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, unknown> | null;
    if (!parsed || typeof parsed !== "object") return null;
    const scene = sanitizeScene(parsed.scene);
    if (!scene) return null;
    const ids = new Set(scene.map((n) => n.id));
    const selectedId =
      typeof parsed.selectedId === "string" && ids.has(parsed.selectedId)
        ? parsed.selectedId
        : null;
    return { scene, selectedId };
  } catch {
    return null;
  }
}

// Strip funnel params (?template / ?example / ?generated / ?prompt) after the
// scene is in hand so a refresh restores the autosaved scene instead of
// reloading or re-generating the entry scene.
function stripFunnelParams() {
  try {
    const currentUrl = new URL(window.location.href);
    let changed = false;
    for (const param of ["template", "example", "generated", "theme", "prompt", "lang"]) {
      if (currentUrl.searchParams.has(param)) {
        currentUrl.searchParams.delete(param);
        changed = true;
      }
    }
    if (!changed) return;
    window.history.replaceState(
      window.history.state,
      "",
      `${currentUrl.pathname}${currentUrl.search}${currentUrl.hash}`
    );
  } catch {
    // Sandboxed/restricted history environments must not break editing.
  }
}

type AiInfo = { prompt: string; screenType: string; locale: "en" | "zh"; fallbackUsed?: boolean };

const EDITOR_AI_MAX_CHARS = 2000;

export function Editor({
  initialScene,
  templateSlug,
  exampleSlug,
}: {
  initialScene?: SceneNode[];
  templateSlug?: string;
  exampleSlug?: string;
}) {
  const start = initialScene ?? SAMPLE_SCENE;
  const [device, setDevice] = useState<DeviceKind>("desktop");
  const [scene, setScene] = useState<SceneNode[]>(start);
  const [selectedId, setSelectedId] = useState<string | null>("play");
  const [copied, setCopied] = useState<CodeOutput | null>(null);
  const [pluginJsonCopied, setPluginJsonCopied] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [proModalOpen, setProModalOpen] = useState(false);
  const [proModalPurpose, setProModalPurpose] = useState<"kit_unlock" | "credits_only">(
    "kit_unlock"
  );
  const [aiArtModalOpen, setAiArtModalOpen] = useState(false);
  const [backdropArtUrl, setBackdropArtUrl] = useState<string | null>(null);
  const [backdropArtOpacity, setBackdropArtOpacity] = useState<number>(0.45);
  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [syncSession, setSyncSession] = useState<StudioSyncSession | null>(null);
  const [syncPairing, setSyncPairing] = useState(false);
  const [syncPushing, setSyncPushing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [exportingRbxmx, setExportingRbxmx] = useState(false);
  const [rbxmxExportError, setRbxmxExportError] = useState<string | null>(null);
  const [aiPromptOpen, setAiPromptOpen] = useState(false);
  const [aiPromptInput, setAiPromptInput] = useState("");
  const [mobileCodeOpen, setMobileCodeOpen] = useState(false);
  const [previewVisibility, setPreviewVisibility] = useState<PreviewVisibility | null>(null);
  const [previewNotice, setPreviewNotice] = useState<string | null>(null);
  const [paletteNotice, setPaletteNotice] = useState<string | null>(null);
  // AI funnel: the bar shown when the scene arrived from /api/generate-gui.
  const [aiInfo, setAiInfo] = useState<AiInfo | null>(null);
  // Activation onboarding: one-time "this is editable" strip + properties
  // micro-hint, retired by the user's first real edit (see mutate).
  const [aiOnboarding, setAiOnboarding] = useState(false);
  const [aiRegenerating, setAiRegenerating] = useState(false);
  const [aiRegenerateError, setAiRegenerateError] = useState<string | null>(null);
  const [aiUpgradeSuggested, setAiUpgradeSuggested] = useState(false);
  const aiInfoRef = useRef<AiInfo | null>(null);
  const lastAiAttemptRef = useRef<{ prompt: string; locale: "en" | "zh" } | null>(null);
  const aiFirstEditFired = useRef(false);
  const aiPromptInputRef = useRef<HTMLInputElement | null>(null);
  const paletteNoticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sceneRef = useRef(scene);
  const selectedIdRef = useRef(selectedId);
  selectedIdRef.current = selectedId;
  const autosaveDirty = useRef(false);
  const importRequest = useRef(0);
  const copyRequest = useRef(0);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pluginJsonTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const syncSessionRef = useRef<StudioSyncSession | null>(null);
  syncSessionRef.current = syncSession;
  const syncInFlightRef = useRef(false);
  const lastAutoPushedDocRef = useRef<string | null>(null);
  const autoSyncTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Undo/redo: snapshot stack + pointer. Discrete ops commit immediately;
  // continuous edits (drag/typing/nudge) commit on a debounced timer so a
  // whole gesture becomes a single undo step.
  const history = useRef<{ stack: SceneNode[][]; index: number }>({
    stack: [cloneScene(start)],
    index: 0,
  });
  const commitTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [, force] = useReducer((x) => x + 1, 0);

  const selected = useMemo(
    () => scene.find((n) => n.id === selectedId) ?? null,
    [scene, selectedId]
  );
  // Defer full Luau string generation so node selection, dragging, and
  // property typing stay responsive (INP). Export actions read sceneRef.current
  // synchronously so copied/downloaded code is always exact.
  const deferredScene = useDeferredValue(scene);
  const clientCode = useMemo(() => generateLuau(deferredScene), [deferredScene]);
  const serverCode = useMemo(() => generateServerLuau(deferredScene), [deferredScene]);
  const canUndo = history.current.index > 0;
  const canRedo = history.current.index < history.current.stack.length - 1;

  const commit = useCallback((scene: SceneNode[], ...scenes: SceneNode[][]) => {
    const h = history.current;
    const stack = h.stack.slice(0, h.index + 1);
    stack.push(...[scene, ...scenes].map(cloneScene));
    while (stack.length > 100) stack.shift();
    history.current = { stack, index: stack.length - 1 };
    force();
  }, []);

  const scheduleCommit = useCallback(
    (next: SceneNode[]) => {
      if (commitTimer.current) clearTimeout(commitTimer.current);
      commitTimer.current = setTimeout(() => {
        commitTimer.current = null;
        commit(next);
      }, 350);
    },
    [commit]
  );

  // immediate=true commits now (discrete); otherwise debounced (continuous).
  const mutate = useCallback(
    (updater: (prev: SceneNode[]) => SceneNode[], immediate = false) => {
      const currentScene = sceneRef.current;
      const next = updater(currentScene);
      if (scenesEqual(currentScene, next)) return;
      // any new edit invalidates the redo branch — drop it now (not after the
      // 350ms debounce) so a redo before the timer fires can't restore stale state.
      const h = history.current;
      if (h.index < h.stack.length - 1) h.stack = h.stack.slice(0, h.index + 1);
      stripFunnelParams();
      if (aiInfoRef.current && !aiFirstEditFired.current) {
        aiFirstEditFired.current = true;
        trackEvent("ai_scene_first_edit", {
          screenType: aiInfoRef.current.screenType,
        });
        // The user has started editing — retire the onboarding hint.
        setAiOnboarding(false);
      }
      sceneRef.current = next;
      setScene(next);
      if (immediate) {
        if (commitTimer.current) {
          // Record the pending edit and immediate change atomically so one undo
          // restores the exact pre-mutation scene.
          clearTimeout(commitTimer.current);
          commitTimer.current = null;
          commit(currentScene, next);
        } else {
          commit(next);
        }
      } else {
        scheduleCommit(next);
      }
    },
    [commit, scheduleCommit]
  );

  const undo = useCallback(() => {
    if (commitTimer.current) {
      clearTimeout(commitTimer.current);
      commitTimer.current = null;
      commit(sceneRef.current);
    }
    const h = history.current;
    if (h.index > 0) {
      h.index--;
      const previous = cloneScene(h.stack[h.index]);
      sceneRef.current = previous;
      setScene(previous);
      force();
    }
  }, [commit]);

  const redo = useCallback(() => {
    const h = history.current;
    if (h.index < h.stack.length - 1) {
      h.index++;
      const next = cloneScene(h.stack[h.index]);
      sceneRef.current = next;
      setScene(next);
      force();
    }
  }, []);

  const flashPaletteNotice = useCallback((message: string) => {
    setPaletteNotice(message);
    if (paletteNoticeTimer.current) clearTimeout(paletteNoticeTimer.current);
    paletteNoticeTimer.current = setTimeout(() => {
      paletteNoticeTimer.current = null;
      setPaletteNotice(null);
    }, 2400);
  }, []);

  const addNode = useCallback(
    (cls: RobloxClass) => {
      const existingScreenGui =
        cls === "ScreenGui"
          ? sceneRef.current.find((n) => n.cls === "ScreenGui")
          : undefined;
      if (existingScreenGui) {
        setSelectedId(existingScreenGui.id);
        flashPaletteNotice(`Selected ${existingScreenGui.name} (1 ScreenGui per scene)`);
        return;
      }
      const curSelected =
        sceneRef.current.find((n) => n.id === selectedIdRef.current) ?? null;
      const parentId =
        curSelected &&
        (curSelected.cls === "Frame" || curSelected.cls === "ScrollingFrame")
          ? curSelected.id
          : null;
      const node = createNode(cls, sceneRef.current, parentId);
      mutate((s) => [...s, node], true);
      setSelectedId(node.id);
      flashPaletteNotice(`Added ${node.name}`);
    },
    [mutate, flashPaletteNotice]
  );

  const applyDecorator = useCallback(
    (cls: RobloxClass) => {
      let targetId = selectedIdRef.current;
      let targetNode = sceneRef.current.find((n) => n.id === targetId && n.cls !== "ScreenGui");
      if (!targetNode) {
        const fallbackNode = sceneRef.current.find((n) => n.cls !== "ScreenGui");
        if (!fallbackNode) {
          flashPaletteNotice(`Add a Frame or Button first to apply ${cls}`);
          return;
        }
        targetNode = fallbackNode;
        targetId = fallbackNode.id;
        setSelectedId(targetId);
      }
      const activeTargetId = targetNode.id;
      const activeTargetName = targetNode.name;
      mutate((s) => {
        const map = (fn: (n: SceneNode) => SceneNode) =>
          s.map((n) => (n.id === activeTargetId ? fn(n) : n));
        if (cls === "UICorner")
          return map((n) => ({ ...n, cornerRadius: n.cornerRadius > 0 ? 0 : 12 }));
        if (cls === "UIGradient")
          return map((n) =>
            n.gradient
              ? { ...n, gradient: undefined }
              : {
                  ...n,
                  gradient: {
                    stops: [
                      { at: 0, color: shade(n.color, 22) },
                      { at: 1, color: shade(n.color, -22) },
                    ],
                  },
                }
          );
        if (cls === "UIListLayout")
          return map((n) => ({
            ...n,
            layout: n.layout === "list" ? undefined : "list",
          }));
        if (cls === "UIGridLayout")
          return map((n) => ({
            ...n,
            layout: n.layout === "grid" ? undefined : "grid",
          }));
        if (cls === "UIPadding")
          return map((n) => ({ ...n, padding: n.padding ? undefined : 12 }));
        return s;
      }, true);
      flashPaletteNotice(`Toggled ${cls} on ${activeTargetName}`);
    },
    [mutate, flashPaletteNotice]
  );

  const updateNode = useCallback(
    (id: string, patch: Partial<SceneNode>) => {
      mutate((s) => s.map((n) => (n.id === id ? { ...n, ...patch } : n)));
    },
    [mutate]
  );

  const renameNode = useCallback(
    (id: string, name: string) => {
      updateNode(id, { name });
    },
    [updateNode]
  );

  const deleteNode = useCallback(
    (id: string) => {
      const next = removeSubtree(sceneRef.current, id);
      mutate(() => next, true);
      setSelectedId((cur) =>
        cur && next.some((node) => node.id === cur) ? cur : null
      );
    },
    [mutate]
  );

  const duplicateSelected = useCallback(() => {
    const curSelectedId = selectedIdRef.current;
    if (!curSelectedId) return;
    const result = duplicateSubtree(sceneRef.current, curSelectedId);
    if (!result) return;
    mutate((s) => [...s, ...result.nodes], true);
    setSelectedId(result.newId);
  }, [mutate]);

  const moveInside = useCallback(
    (id: string, parentId: string) => {
      const currentScene = sceneRef.current;
      const next = reparentNode(currentScene, id, parentId);
      if (next === currentScene) return;
      mutate(() => next, true);
      setSelectedId(id);
    },
    [mutate]
  );

  const moveRelative = useCallback(
    (id: string, targetId: string, position: "before" | "after") => {
      const currentScene = sceneRef.current;
      const moving = currentScene.find((node) => node.id === id);
      const target = currentScene.find((node) => node.id === targetId);
      if (!moving || !target || target.cls === "ScreenGui") return;

      let next = currentScene;
      if ((moving.parentId ?? null) !== (target.parentId ?? null)) {
        if (!target.parentId) return;
        next = reparentNode(next, id, target.parentId);
        if (next === currentScene) return;
      }
      const reordered = reorderSibling(next, id, targetId, position);
      if (reordered === next && next === currentScene) return;
      mutate(() => reordered, true);
      setSelectedId(id);
    },
    [mutate]
  );

  // Resolve entry scene on mount: explicit initialScene prop wins; otherwise
  // inspect ?template= / ?example= (+ optional ?theme=), then ?generated=1
  // (sessionStorage AI handoff), then localStorage autosave. Runs after mount
  // (client-only) so /editor stays statically prerendered without hydration
  // mismatches.
  useEffect(() => {
    if (initialScene) {
      if (templateSlug) trackEvent("open_template", { template: templateSlug });
      if (exampleSlug) trackEvent("open_example", { example: exampleSlug });
      return;
    }

    const params = new URLSearchParams(window.location.search);
    const templateParam = params.get("template");
    const exampleParam = params.get("example");
    const themeParam = params.get("theme");

    let entryScene = templateParam
      ? getTemplate(templateParam)?.scene
      : undefined;
    const resolvedTemplate =
      entryScene && templateParam ? templateParam : undefined;
    let resolvedExample: string | undefined;

    if (!entryScene && exampleParam) {
      const aiExample = getAiExample(exampleParam);
      if (aiExample) {
        entryScene = exampleScene(aiExample);
        resolvedExample = exampleParam;
      }
    }

    if (entryScene && themeParam) {
      const palette = getTheme(themeParam);
      if (palette) entryScene = applyTheme(entryScene, palette);
    }

    if (entryScene) {
      const cloned = cloneScene(entryScene);
      sceneRef.current = cloned;
      setScene(cloned);
      setSelectedId("play");
      history.current = { stack: [cloneScene(cloned)], index: 0 };
      if (resolvedTemplate) {
        trackEvent("open_template", { template: resolvedTemplate });
      } else if (resolvedExample) {
        trackEvent("open_example", { example: resolvedExample });
      }
      return;
    }

    const promptParam = params.get("prompt")?.trim();
    if (promptParam) {
      const promptLocale = params.get("lang") === "zh" ? "zh" : "en";
      setAiPromptInput(promptParam);
      let alreadySubmitted = false;
      try {
        const rawSubmitted = window.sessionStorage.getItem(PROMPT_SUBMITTED_KEY);
        if (rawSubmitted) {
          window.sessionStorage.removeItem(PROMPT_SUBMITTED_KEY);
          const parsed = JSON.parse(rawSubmitted) as {
            prompt?: string;
            ts?: number;
          } | null;
          if (
            parsed &&
            parsed.prompt === promptParam &&
            typeof parsed.ts === "number" &&
            Date.now() - parsed.ts < 60_000
          ) {
            alreadySubmitted = true;
          }
        }
        const drained = (
          window as unknown as { __phDrainedEvents?: Record<string, boolean> }
        ).__phDrainedEvents;
        if (drained?.ai_prompt_submit) {
          alreadySubmitted = true;
        }
      } catch {
        // ignore storage errors
      }
      stripFunnelParams();
      void generateAiScene(promptParam, promptLocale, {
        isRegenerate: false,
        emitSubmit: !alreadySubmitted,
        submitRegenerate: false,
      });
      return;
    }

    if (params.get("generated") === "1") {
      stripFunnelParams();
      try {
        const raw = window.sessionStorage.getItem(AI_HANDOFF_KEY);
        if (raw) {
          const handoff = JSON.parse(raw) as Partial<AiHandoff> | null;
          const handoffScene =
            handoff && typeof handoff === "object" ? sanitizeScene(handoff.scene) : null;
          window.sessionStorage.removeItem(AI_HANDOFF_KEY);
          if (
            handoff &&
            handoffScene &&
            handoff.meta &&
            typeof handoff.meta.screenType === "string"
          ) {
            sceneRef.current = handoffScene;
            setScene(handoffScene);
            // Pre-select a safe, easy-to-understand node so the properties panel is
            // immediately live (selection alone never counts as an edit).
            setSelectedId(pickOnboardingNode(handoffScene)?.id ?? null);
            history.current = { stack: [cloneScene(handoffScene)], index: 0 };
            const info: AiInfo = {
              prompt: typeof handoff.prompt === "string" ? handoff.prompt : "",
              screenType: handoff.meta.screenType,
              locale: handoff.locale === "zh" ? "zh" : "en",
              fallbackUsed: handoff.meta.fallbackUsed === "template",
            };
            aiInfoRef.current = info;
            setAiInfo(info);
            // One-time activation hint per browser session.
            const showOnboarding = !onboardingSeen();
            if (showOnboarding) markOnboardingSeen();
            setAiOnboarding(showOnboarding);
            trackEvent("ai_scene_loaded", {
              screenType: handoff.meta.screenType,
              fallbackUsed: handoff.meta.fallbackUsed === "template",
            });
            return;
          }
        }
      } catch {
        // malformed handoff — fall through to the normal blank/restored state
      }
    }

    const saved = loadSaved();
    if (!saved) return;
    sceneRef.current = saved.scene;
    setScene(saved.scene);
    setSelectedId(saved.selectedId);
    history.current = { stack: [cloneScene(saved.scene)], index: 0 };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Autosave (debounced + idle-scheduled, with pagehide flush) so refresh
  // doesn't lose work and JSON.stringify never blocks interactive frames.
  useEffect(() => {
    autosaveDirty.current = true;
    let idleHandle: number | null = null;
    const persist = () => {
      autosaveDirty.current = false;
      try {
        window.localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({ scene: sceneRef.current, selectedId: selectedIdRef.current })
        );
      } catch {
        // storage full / blocked — ignore, the tool still works in-session
      }
    };
    const timerId = setTimeout(() => {
      if (typeof window.requestIdleCallback === "function") {
        idleHandle = window.requestIdleCallback(persist, { timeout: 60 });
      } else {
        persist();
      }
    }, 350);
    return () => {
      clearTimeout(timerId);
      if (idleHandle !== null && typeof window.cancelIdleCallback === "function") {
        window.cancelIdleCallback(idleHandle);
      }
    };
  }, [scene, selectedId]);

  useEffect(() => {
    const flushOnLeave = () => {
      if (!autosaveDirty.current) return;
      autosaveDirty.current = false;
      try {
        window.localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({ scene: sceneRef.current, selectedId: selectedIdRef.current })
        );
      } catch {
        /* ignore storage block */
      }
    };
    window.addEventListener("pagehide", flushOnLeave);
    window.addEventListener("beforeunload", flushOnLeave);
    return () => {
      window.removeEventListener("pagehide", flushOnLeave);
      window.removeEventListener("beforeunload", flushOnLeave);
    };
  }, []);

  function newWorkspace() {
    if (typeof window !== "undefined" && !window.confirm("Start a new GUI? Your current one will be cleared.")) return;
    if (commitTimer.current) {
      clearTimeout(commitTimer.current);
      commitTimer.current = null;
    }
    sceneRef.current = SAMPLE_SCENE;
    setScene(SAMPLE_SCENE);
    setSelectedId("play");
    setPreviewNotice(null);
    history.current = { stack: [cloneScene(SAMPLE_SCENE)], index: 0 };
    aiInfoRef.current = null;
    lastAiAttemptRef.current = null;
    setAiInfo(null);
    setAiRegenerateError(null);
    setAiUpgradeSuggested(false);
    aiFirstEditFired.current = false;
    setAiOnboarding(false);
    stripFunnelParams();
    force();
  }

  // AI funnel helpers -----------------------------------------------------------

  // User-initiated selection (canvas click / component tree). Distinct from
  // the programmatic auto-select in the handoff effect, which must stay
  // silent so ai_editor_node_selected means a real user action.
  const handleUserSelect = useCallback(
    (id: string | null) => {
      const info = aiInfoRef.current;
      if (id && info) {
        const node = sceneRef.current.find((n) => n.id === id);
        if (node && node.id !== selectedId) {
          trackEvent("ai_editor_node_selected", {
            nodeClass: node.cls,
            screenType: info.screenType,
          });
        }
      }
      setSelectedId(id);
    },
    [selectedId]
  );

  // Track exports that came from an AI session with an ai_export event on top
  // of the existing export_code / download_project events.
  function trackAiExport(method: string) {
    if (!aiInfoRef.current) return;
    trackEvent("ai_export", {
      method,
      screenType: aiInfoRef.current.screenType,
    });
  }

  async function generateAiScene(
    promptText: string,
    locale: "en" | "zh" = "en",
    options:
      | boolean
      | {
          isRegenerate?: boolean;
          emitSubmit?: boolean;
          submitRegenerate?: boolean;
        } = false
  ) {
    const isRegenerate =
      typeof options === "boolean" ? options : Boolean(options.isRegenerate);
    const emitSubmit =
      typeof options === "boolean" ? true : options.emitSubmit !== false;
    const submitRegenerate =
      typeof options === "boolean" ? true : options.submitRegenerate !== false;
    const trimmed = promptText.trim();
    if (!trimmed || aiRegenerating) return;
    lastAiAttemptRef.current = { prompt: trimmed, locale };
    setAiPromptInput((cur) => (cur.trim() ? cur : trimmed));
    setAiRegenerating(true);
    setAiRegenerateError(null);
    setAiUpgradeSuggested(false);
    if (emitSubmit) {
      trackEvent("ai_prompt_submit", {
        promptLength: trimmed.length,
        locale,
        regenerate: submitRegenerate,
      });
    }
    try {
      const outcome = await generateGuiScene({ prompt: trimmed, locale });
      if (!outcome.ok) {
        if (outcome.rateLimited) {
          trackEvent("ai_generate_failure", {
            reason: "rate_limited",
            code: outcome.reason || "rate_limited",
            regenerate: isRegenerate,
          });
          setAiUpgradeSuggested(true);
          setAiRegenerateError(
            outcome.error && outcome.error !== "rate_limited" && outcome.error !== "free_quota_used"
              ? outcome.error
              : "Free daily AI run used (1/day). Sign in with Google for +5 free AI runs or unlock Studio Pro."
          );
          return;
        }
        const detail =
          outcome.error && outcome.error !== "generate failed"
            ? outcome.error
            : "The AI service is temporarily busy (not counted — your current GUI is unchanged). Click Retry to try again.";
        trackEvent("ai_generate_failure", {
          reason: outcome.reason || "upstream_error",
          regenerate: isRegenerate,
        });
        setAiRegenerateError(detail);
        return;
      }
      const generated = sanitizeScene(outcome.scene);
      if (!generated) throw new Error("generate failed");
      const fallbackUsed = outcome.meta.fallbackUsed === "template";
      trackEvent("ai_generate_success", {
        screenType: outcome.meta.screenType,
        fallbackUsed,
        latencyMs: outcome.meta.latencyMs,
        regenerate: isRegenerate,
      });
      if (fallbackUsed) {
        trackEvent("ai_generate_fallback", {
          screenType: outcome.meta.screenType,
          regenerate: isRegenerate,
        });
      }
      sceneRef.current = generated;
      setScene(generated);
      setSelectedId(pickOnboardingNode(generated)?.id ?? null);
      setPreviewVisibility(null);
      setPreviewNotice(null);
      history.current = { stack: [cloneScene(generated)], index: 0 };
      const next: AiInfo = {
        prompt: trimmed,
        screenType: outcome.meta.screenType,
        locale,
        fallbackUsed,
      };
      aiInfoRef.current = next;
      setAiInfo(next);
      setAiPromptOpen(false);
      if (!isRegenerate) {
        const showOnboarding = !onboardingSeen();
        if (showOnboarding) markOnboardingSeen();
        setAiOnboarding(showOnboarding);
        trackEvent("ai_scene_loaded", {
          screenType: outcome.meta.screenType,
          fallbackUsed,
        });
      }
      force();
    } catch {
      trackEvent("ai_generate_failure", { reason: isRegenerate ? "regenerate" : "inline_prompt" });
      setAiRegenerateError("AI generation failed — your current GUI is unchanged.");
    } finally {
      setAiRegenerating(false);
    }
  }

  function regenerateAiScene() {
    const info = aiInfoRef.current;
    if (!info) return;
    return generateAiScene(info.prompt, info.locale, true);
  }

  function retryLastAiPrompt() {
    const last = lastAiAttemptRef.current;
    const fallbackInfo = aiInfoRef.current;
    const promptToRun = (last?.prompt || aiPromptInput || fallbackInfo?.prompt || "").trim();
    if (!promptToRun || aiRegenerating) return;
    const loc = last?.locale ?? fallbackInfo?.locale ?? "en";
    return generateAiScene(promptToRun, loc, {
      isRegenerate: true,
      emitSubmit: true,
      submitRegenerate: true,
    });
  }

  const copyPluginJson = useCallback(async () => {
    const currentScene = sceneRef.current;
    const payload = serializeSceneDocument(currentScene);
    const ok = await copyTextToClipboard(payload);
    if (!ok) {
      setRbxmxExportError(
        "Clipboard unavailable — use Export JSON instead and paste it into Roblox Studio."
      );
      return;
    }
    setRbxmxExportError(null);
    setPluginJsonCopied(true);
    if (pluginJsonTimer.current) clearTimeout(pluginJsonTimer.current);
    pluginJsonTimer.current = setTimeout(() => setPluginJsonCopied(false), 3200);
    trackEvent("copy_plugin_json", { nodeCount: currentScene.length });
  }, []);

  const triggerCopyPluginJson = useCallback(() => {
    void copyPluginJson();
  }, [copyPluginJson]);

  const openStudioSyncModal = useCallback(() => {
    setSyncError(null);
    setSyncModalOpen(true);
  }, []);

  const pushCurrentSceneToStudio = useCallback(
    async (opts?: { auto?: boolean; serializedDocument?: string }) => {
      const currentSession = syncSessionRef.current;
      if (!currentSession || syncInFlightRef.current) return;
      const currentScene = sceneRef.current;
      const serialized = opts?.serializedDocument ?? serializeSceneDocument(currentScene);
      syncInFlightRef.current = true;
      setSyncPushing(true);
      setSyncError(null);
      try {
        const res = await pushStudioScene(currentSession, currentScene, {
          serializedDocument: serialized,
        });
        if (!res.ok) {
          setSyncError(res.error);
          if (res.expired) {
            syncSessionRef.current = null;
            setSyncSession(null);
            saveStoredSyncSession(null);
            setSyncModalOpen(true);
          }
          return;
        }
        lastAutoPushedDocRef.current = serialized;
        const latest = syncSessionRef.current;
        if (latest && latest.code === currentSession.code) {
          const updated: StudioSyncSession = {
            ...latest,
            rev: res.rev,
            lastPushedAt: res.pushedAt,
            studioConnected: res.studioConnected,
          };
          syncSessionRef.current = updated;
          setSyncSession(updated);
          saveStoredSyncSession(updated);
        }
        trackEvent("studio_sync_push", {
          nodeCount: currentScene.length,
          mode: currentSession.mode,
          auto: opts?.auto === true,
          rev: res.rev,
        });
      } finally {
        syncInFlightRef.current = false;
        setSyncPushing(false);
      }
    },
    []
  );

  const handlePairStudio = useCallback(
    async (rawCode: string) => {
      if (syncPairing) return;
      setSyncPairing(true);
      setSyncError(null);
      try {
        const res = await pairStudioSession(rawCode);
        if (!res.ok) {
          setSyncError(res.error);
          return;
        }
        syncSessionRef.current = res.session;
        setSyncSession(res.session);
        saveStoredSyncSession(res.session);
        lastAutoPushedDocRef.current = null;
        trackEvent("studio_sync_pair", { studioConnected: res.session.studioConnected });
        // Push the current scene immediately on connect for instant 1-click magic.
        void pushCurrentSceneToStudio();
      } finally {
        setSyncPairing(false);
      }
    },
    [syncPairing, pushCurrentSceneToStudio]
  );

  const handleDisconnectStudio = useCallback(() => {
    const current = syncSessionRef.current;
    syncSessionRef.current = null;
    setSyncSession(null);
    setSyncError(null);
    lastAutoPushedDocRef.current = null;
    saveStoredSyncSession(null);
    if (autoSyncTimer.current) {
      clearTimeout(autoSyncTimer.current);
      autoSyncTimer.current = null;
    }
    if (current) {
      void disconnectStudioSession(current);
    }
  }, []);

  const handleSyncModeChange = useCallback((mode: StudioSyncMode) => {
    setSyncSession((prev) => {
      if (!prev) return prev;
      const next = { ...prev, mode };
      syncSessionRef.current = next;
      saveStoredSyncSession(next);
      return next;
    });
  }, []);

  const handleToggleAutoSync = useCallback((enabled: boolean) => {
    setSyncSession((prev) => {
      if (!prev) return prev;
      const next = { ...prev, autoSync: enabled };
      syncSessionRef.current = next;
      saveStoredSyncSession(next);
      return next;
    });
  }, []);

  const triggerPushStudioSync = useCallback(() => {
    void pushCurrentSceneToStudio();
  }, [pushCurrentSceneToStudio]);

  useEffect(() => {
    const restored = loadStoredSyncSession();
    if (restored) {
      syncSessionRef.current = restored;
      setSyncSession(restored);
    }
  }, []);

  useEffect(() => {
    if (!syncSession?.autoSync) return;
    const serialized = serializeSceneDocument(scene);
    if (serialized === lastAutoPushedDocRef.current) return;
    if (autoSyncTimer.current) clearTimeout(autoSyncTimer.current);
    autoSyncTimer.current = setTimeout(() => {
      autoSyncTimer.current = null;
      void pushCurrentSceneToStudio({ auto: true, serializedDocument: serialized });
    }, 350);
    return () => {
      if (autoSyncTimer.current) {
        clearTimeout(autoSyncTimer.current);
        autoSyncTimer.current = null;
      }
    };
  }, [scene, syncSession?.autoSync, syncSession?.code, pushCurrentSceneToStudio]);

  // keyboard shortcuts (⌘/Ctrl + Z/Y/D, Delete, Esc, arrows)
  const keyHandlerRef = useRef<(e: KeyboardEvent) => void>(() => {});
  keyHandlerRef.current = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement | null;
    if (t?.closest('[data-editor-shortcuts="ignore"]')) return;
    const typing =
      !!t &&
      (t.tagName === "INPUT" ||
        t.tagName === "TEXTAREA" ||
        t.tagName === "SELECT" ||
        t.isContentEditable);
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === "z") {
      e.preventDefault();
      e.shiftKey ? redo() : undo();
      return;
    }
    if (mod && e.key.toLowerCase() === "y") {
      e.preventDefault();
      redo();
      return;
    }
    if (mod && e.shiftKey && e.key.toLowerCase() === "s") {
      e.preventDefault();
      if (syncSessionRef.current) {
        void pushCurrentSceneToStudio();
      } else {
        setSyncModalOpen(true);
      }
      return;
    }
    if (mod && e.key.toLowerCase() === "d") {
      e.preventDefault();
      duplicateSelected();
      return;
    }
    if (typing) return;
    if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      if (selectedId) deleteNode(selectedId);
      return;
    }
    if (e.key === "Escape") {
      setSelectedId(null);
      return;
    }
    if (selectedId && e.key.startsWith("Arrow")) {
      e.preventDefault();
      const node = sceneRef.current.find((n) => n.id === selectedId);
      if (!node) return;
      const step = e.shiftKey ? 0.05 : 0.01;
      const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
      const dy = e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
      updateNode(selectedId, {
        pos: { x: clamp01(node.pos.x + dx), y: clamp01(node.pos.y + dy) },
      });
    }
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => keyHandlerRef.current(e);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    return () => {
      copyRequest.current++;
      if (copyTimer.current) clearTimeout(copyTimer.current);
      if (pluginJsonTimer.current) clearTimeout(pluginJsonTimer.current);
      if (autoSyncTimer.current) clearTimeout(autoSyncTimer.current);
      if (paletteNoticeTimer.current) clearTimeout(paletteNoticeTimer.current);
    };
  }, []);

  useEffect(() => {
    copyRequest.current++;
    if (copyTimer.current) {
      clearTimeout(copyTimer.current);
      copyTimer.current = null;
    }
    setCopied(null);
  }, [clientCode, serverCode]);

  const handlePreviewAction = useCallback((id: string) => {
    const currentScene = sceneRef.current;
    const notice = previewActionNotice(currentScene, id);
    if (notice) {
      setPreviewNotice(notice);
      return;
    }
    setPreviewNotice(null);
    setPreviewVisibility((current) =>
      current ? applyPreviewAction(currentScene, current, id) : current
    );
  }, []);

  const toggleAiPrompt = useCallback(() => {
    setAiPromptOpen((open) => !open);
  }, []);

  const copyCode = useCallback(async (output: CodeOutput) => {
    const code =
      output === "client"
        ? generateLuau(sceneRef.current)
        : generateServerLuau(sceneRef.current);
    if (code === null) return;

    const request = ++copyRequest.current;
    const ok = await copyTextToClipboard(code);
    if (request !== copyRequest.current) return;
    if (!ok) {
      if (copyTimer.current) {
        clearTimeout(copyTimer.current);
        copyTimer.current = null;
      }
      setCopied(null);
      setRbxmxExportError(
        "Clipboard unavailable — select the code below and press Ctrl+C / ⌘C, or click Download .lua."
      );
      return;
    }
    setRbxmxExportError(null);
    trackEvent("export_code", { method: "copy", output });
    trackAiExport(output === "client" ? "copy_client" : "copy_server");
    if (copyTimer.current) clearTimeout(copyTimer.current);
    setCopied(output);
    copyTimer.current = setTimeout(() => {
      copyTimer.current = null;
      setCopied((current) => (current === output ? null : current));
    }, 3200);
  }, []);

  const copyClientCode = useCallback(() => {
    void copyCode("client");
  }, [copyCode]);

  const downloadCode = useCallback((output: CodeOutput) => {
    const code =
      output === "client"
        ? generateLuau(sceneRef.current)
        : generateServerLuau(sceneRef.current);
    if (code === null) return;

    trackEvent("export_code", { method: output === "client" ? "lua" : "server_lua", output });
    trackAiExport(output === "client" ? "download_lua" : "download_server_lua");
    triggerBlobDownload(
      new Blob([code], { type: "text/plain;charset=utf-8" }),
      output === "client" ? "roblox-gui.lua" : "roblox-gui.server.lua"
    );
  }, []);

  const exportProject = useCallback(() => {
    const currentScene = sceneRef.current;
    trackEvent("download_project", { format: "json" });
    trackAiExport("download_json");
    triggerBlobDownload(
      new Blob([serializeSceneDocument(currentScene)], {
        type: "application/json;charset=utf-8",
      }),
      sceneDocumentFilename(currentScene)
    );
  }, []);

  const downloadProjectPackage = useCallback(() => {
    const currentScene = sceneRef.current;
    const projectPackage = createProjectPackage(
      currentScene,
      generateLuau(currentScene),
      generateServerLuau(currentScene)
    );
    trackEvent("download_project", { format: "zip" });
    trackAiExport("download_zip");
    triggerBlobDownload(
      new Blob([new Uint8Array(projectPackage.bytes)], {
        type: "application/zip",
      }),
      projectPackage.filename
    );
  }, []);

  const exportRbxmxRef = useRef(false);
  const exportRbxmxModel = useCallback(async () => {
    if (exportRbxmxRef.current) return;
    exportRbxmxRef.current = true;
    setExportingRbxmx(true);
    setRbxmxExportError(null);
    trackEvent("export_rbxmx_click");
    try {
      const outcome = await requestEditorRbxmxExport(sceneRef.current, "rbxmx");
      if (!outcome.ok) {
        if (outcome.unauthorized) {
          setProModalPurpose("kit_unlock");
          setProModalOpen(true);
        } else {
          setRbxmxExportError(outcome.message);
        }
        return;
      }
      trackEvent("download_project", { format: "rbxmx" });
      trackAiExport("download_rbxmx");
      triggerBlobDownload(outcome.blob, outcome.filename);
    } catch (error) {
      setRbxmxExportError(
        error instanceof Error && error.message
          ? error.message
          : "Could not export .rbxmx model."
      );
    } finally {
      exportRbxmxRef.current = false;
      setExportingRbxmx(false);
    }
  }, []);

  const triggerExportRbxmx = useCallback(() => {
    void exportRbxmxModel();
  }, [exportRbxmxModel]);

  const insertArtBackdropNode = useCallback(() => {
    let insertedId = "";
    mutate((prev) => {
      const rootScreen = prev.find((n) => n.cls === "ScreenGui" && !n.parentId);
      const node = createNode("ImageLabel", prev, rootScreen?.id ?? null);
      const backdropNode: SceneNode = {
        ...node,
        name: "ArtSkinBackdrop",
        pos: { x: 0, y: 0 },
        size: { x: 1, y: 1 },
        transparency: 1,
        zindex: 0,
        image: "rbxassetid://0",
      };
      insertedId = backdropNode.id;
      return [...prev, backdropNode];
    }, true);
    if (insertedId) {
      setSelectedId(insertedId);
      setPreviewNotice(
        "Added ArtSkinBackdrop ImageLabel — upload your Clean 2K PNG as a Roblox Decal and paste rbxassetid://ID."
      );
    }
    setAiArtModalOpen(false);
  }, [mutate]);

  const importProject = useCallback(
    async (file: File) => {
      const request = ++importRequest.current;
      setImportError(null);
      try {
        const text = await file.text();
        if (request !== importRequest.current) return;
        const imported = parseSceneDocument(text);
        mutate(() => imported, true);
        setSelectedId(
          imported.find((node) => node.cls === "ScreenGui" && !node.parentId)?.id ??
            imported[0]?.id ??
            null
        );
        setPreviewVisibility(null);
        setPreviewNotice(null);
      } catch (error) {
        if (request !== importRequest.current) return;
        setImportError(
          error instanceof Error && error.message
            ? error.message
            : "Could not import this project."
        );
      }
    },
    [mutate]
  );

  const togglePreview = useCallback(() => {
    setPreviewNotice(null);
    setPreviewVisibility((current) =>
      current ? null : createPreviewVisibility(sceneRef.current)
    );
    setSelectedId(null);
  }, []);

  return (
    <>
      <div className="rgm-editor-mobile flex flex-col gap-4 px-4 py-5 md:hidden">
        <div className="flex items-center justify-between gap-2">
          <Link href="/" className="flex items-center gap-2">
            <span className="grid h-8 w-8 place-items-center">
              <img
                src={getSiteLogoSrc()}
                alt="Roblox GUI Maker"
                width={32}
                height={32}
                decoding="async"
                className="h-full w-full object-contain"
              />
            </span>
            <span className="text-sm rgm-wordmark text-ink">Roblox GUI Editor</span>
          </Link>
          <div className="flex items-center gap-1 rounded-md bg-input p-1 text-xs">
            <button
              type="button"
              onClick={() => setDevice("desktop")}
              className={`rounded px-2 py-1 font-medium ${device === "desktop" ? "bg-raised text-ink" : "text-ink-dim"}`}
            >
              16:9
            </button>
            <button
              type="button"
              onClick={() => setDevice("mobile")}
              className={`rounded px-2 py-1 font-medium ${device === "mobile" ? "bg-raised text-ink" : "text-ink-dim"}`}
            >
              Mobile
            </button>
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void generateAiScene(aiPromptInput, aiInfo?.locale ?? "en");
          }}
          className="flex gap-2"
        >
          <input
            type="text"
            value={aiPromptInput}
            maxLength={EDITOR_AI_MAX_CHARS}
            onChange={(e) => {
              setAiPromptInput(e.target.value);
              if (aiRegenerateError) setAiRegenerateError(null);
            }}
            placeholder="Describe a GUI (e.g. simulator shop, RPG inventory)..."
            className="min-w-0 flex-1 rounded-lg border border-line bg-input px-3 py-2 text-xs text-ink placeholder:text-ink-mute focus:border-focus focus:outline-none"
          />
          <button
            type="submit"
            disabled={aiRegenerating || !aiPromptInput.trim()}
            className="w-24 shrink-0 rounded-lg bg-primary px-3 py-2 text-center text-xs font-semibold text-on-primary disabled:opacity-50"
          >
            {aiRegenerating ? "Generating…" : "AI Build"}
          </button>
          <button
            type="button"
            onClick={() => setAiArtModalOpen(true)}
            className="shrink-0 rounded-lg border border-focus/50 bg-panel px-2.5 py-2 text-xs font-semibold text-focus"
          >
            AI UI Art
          </button>
        </form>

        <div className="flex h-9 shrink-0 items-center justify-between gap-2 overflow-hidden rounded-lg border border-line bg-panel px-3 text-xs">
          {aiRegenerating ? (
            <span role="status" className="min-w-0 flex-1 truncate font-medium text-focus">
              Generating your Roblox GUI with AI…
            </span>
          ) : aiRegenerateError ? (
            <>
              <span
                role="alert"
                title={aiRegenerateError}
                className="min-w-0 flex-1 truncate text-danger"
              >
                {aiRegenerateError}
              </span>
              {aiUpgradeSuggested ? (
                <button
                  type="button"
                  onClick={() => setProModalOpen(true)}
                  className="shrink-0 whitespace-nowrap rounded border border-focus/60 bg-raised px-2 py-0.5 text-[11px] font-semibold text-ink"
                >
                  Pro →
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void retryLastAiPrompt()}
                  disabled={aiRegenerating}
                  className="shrink-0 whitespace-nowrap rounded border border-focus/60 bg-raised px-2 py-0.5 text-[11px] font-semibold text-ink"
                >
                  Retry
                </button>
              )}
              <button
                type="button"
                onClick={() => setAiRegenerateError(null)}
                aria-label="Dismiss error"
                className="shrink-0 rounded px-1.5 py-0.5 text-ink-mute hover:text-ink"
              >
                ×
              </button>
            </>
          ) : aiInfo ? (
            <>
              <span className="shrink-0 whitespace-nowrap font-semibold text-focus">
                AI · {aiInfo.screenType}
              </span>
              {aiInfo.fallbackUsed && (
                <span className="shrink-0 whitespace-nowrap rounded bg-raised px-1.5 py-0.5 text-[10px] font-medium text-ink-dim">
                  Starter template fallback
                </span>
              )}
              <span className="min-w-0 flex-1 truncate text-ink-mute" title={aiInfo.prompt}>
                &ldquo;{aiInfo.prompt}&rdquo;
              </span>
              <button
                type="button"
                onClick={() => void regenerateAiScene()}
                disabled={aiRegenerating}
                className="shrink-0 rounded border border-line px-2 py-0.5 text-[11px] font-medium text-ink"
              >
                Regenerate
              </button>
            </>
          ) : (
            <>
              <span className="min-w-0 flex-1 truncate text-ink-mute">
                Preview &amp; export clean Luau · full drag canvas on desktop
              </span>
              <Link
                href="/templates"
                className="shrink-0 whitespace-nowrap text-[11px] font-medium text-focus hover:underline"
              >
                13 Templates
              </Link>
            </>
          )}
        </div>

        <div className="mx-auto w-full max-w-md">
          <ScenePreview scene={scene} device={device} />
        </div>

        {rbxmxExportError && (
          <p role="alert" className="text-xs text-danger">
            {rbxmxExportError}
          </p>
        )}

        {copied === "client" && (
          <p role="status" className="rounded-lg border border-success/40 bg-success/10 px-3 py-2 text-xs font-medium text-success">
            ✓ Copied Luau! Paste into StarterGui → LocalScript
          </p>
        )}

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => copyCode("client")}
            className="flex h-10 items-center justify-center whitespace-nowrap rounded-lg bg-primary px-3 text-xs font-semibold text-on-primary transition hover:brightness-110"
          >
            {copied === "client" ? "✓ Copied Client Luau!" : "Copy Client Luau"}
          </button>
          <button
            type="button"
            onClick={exportProject}
            className="flex h-10 items-center justify-center whitespace-nowrap rounded-lg border border-line bg-panel px-3 text-xs font-semibold text-ink transition hover:border-focus"
          >
            Save JSON for Desktop
          </button>
          <Link
            href="/templates"
            className="flex h-10 items-center justify-center whitespace-nowrap rounded-lg border border-line bg-panel px-3 text-center text-xs font-medium text-ink-dim transition hover:text-ink"
          >
            Browse Templates
          </Link>
          <button
            type="button"
            onClick={() => void exportRbxmxModel()}
            disabled={exportingRbxmx}
            className="flex h-10 items-center justify-center whitespace-nowrap rounded-lg border border-line bg-panel px-3 text-xs font-medium text-ink-dim transition hover:border-focus hover:text-ink disabled:opacity-50"
          >
            {exportingRbxmx ? "Exporting…" : "Export .rbxmx (Pro)"}
          </button>
          <button
            type="button"
            onClick={syncSession ? triggerPushStudioSync : openStudioSyncModal}
            disabled={syncPushing}
            className={`col-span-2 flex h-10 items-center justify-center whitespace-nowrap rounded-lg border px-3 text-xs font-semibold transition disabled:opacity-50 ${
              syncSession
                ? "border-success/60 bg-success/15 text-success"
                : "border-focus/50 bg-panel text-focus hover:border-focus"
            }`}
          >
            {syncSession
              ? syncPushing
                ? "Pushing to Roblox Studio…"
                : `Push to Studio (${syncSession.code} · Rev #${syncSession.rev})`
              : "Live Sync to Roblox Studio (6-char code)"}
          </button>
        </div>

        <div className="rounded-xl border border-line bg-panel">
          <button
            type="button"
            onClick={() => setMobileCodeOpen((o) => !o)}
            className="flex w-full items-center justify-between px-4 py-2.5 text-xs font-semibold text-ink"
          >
            <span>Generated Luau Code ({scene.length} nodes)</span>
            <span className="text-focus">{mobileCodeOpen ? "Hide" : "View"}</span>
          </button>
          {mobileCodeOpen && (
            <pre className="max-h-64 overflow-auto border-t border-line p-3 font-mono text-[11px] text-ink-dim">
              {clientCode}
            </pre>
          )}
        </div>

        <p className="text-center text-[11px] text-ink-mute">
          Copy Luau or save JSON here to continue on desktop. Drag-and-drop canvas, properties
          inspector, and Studio .rbxmx import work best on screens ≥768px.
        </p>
      </div>
      <div className="hidden h-screen w-full flex-col overflow-hidden md:flex">
      <Toolbar
        device={device}
        onDevice={setDevice}
        onExport={copyClientCode}
        copied={copied === "client"}
        onUndo={undo}
        onRedo={redo}
        canUndo={canUndo}
        canRedo={canRedo}
        onNew={newWorkspace}
        previewing={previewVisibility !== null}
        onPreview={togglePreview}
        onImportProject={importProject}
        onExportProject={exportProject}
        importError={importError}
        onToggleAiPrompt={toggleAiPrompt}
        aiPromptOpen={aiPromptOpen}
        onToggleAiArt={() => setAiArtModalOpen((o) => !o)}
        aiArtActive={aiArtModalOpen || Boolean(backdropArtUrl)}
        onExportRbxmx={triggerExportRbxmx}
        exportingRbxmx={exportingRbxmx}
        onOpenStudioSync={openStudioSyncModal}
        studioSyncConnected={syncSession !== null}
        studioSyncPushing={syncPushing}
      />
      <div className="relative flex-1 min-h-0 flex">
        {(aiPromptOpen ||
          aiInfo ||
          aiRegenerating ||
          aiRegenerateError) && (
          <div className="rgm-editor-ai-overlay">
            {aiPromptOpen && (
              <div className="rounded-xl border border-line bg-panel-raised px-4 py-2.5 text-xs shadow-xl shadow-black/40 backdrop-blur space-y-1.5">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void generateAiScene(aiPromptInput, aiInfo?.locale ?? "en");
                  }}
                  className="flex items-center gap-2"
                >
                  <span className="shrink-0 font-semibold text-focus">AI Prompt</span>
                  <input
                    ref={aiPromptInputRef}
                    type="text"
                    value={aiPromptInput}
                    maxLength={EDITOR_AI_MAX_CHARS}
                    onChange={(e) => {
                      setAiPromptInput(e.target.value);
                      if (aiRegenerateError) setAiRegenerateError(null);
                    }}
                    placeholder="Describe a Roblox GUI to generate (e.g. simulator shop with 6 game passes, RPG inventory, horror menu)..."
                    className="min-w-0 flex-1 rounded-md border border-line bg-input px-3 py-1.5 text-xs text-ink placeholder:text-ink-mute focus:border-focus focus:outline-none"
                  />
                  {aiPromptInput.length > 1200 && (
                    <span className="shrink-0 text-[11px] tabular-nums text-ink-mute">
                      {aiPromptInput.length}/{EDITOR_AI_MAX_CHARS}
                    </span>
                  )}
                  <button
                    type="submit"
                    disabled={aiRegenerating || !aiPromptInput.trim()}
                    className="shrink-0 rounded-md bg-primary px-3 py-1.5 font-semibold text-on-primary transition hover:brightness-110 disabled:opacity-50"
                  >
                    {aiRegenerating ? "Generating…" : "Generate GUI"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setAiPromptOpen(false)}
                    className="rounded-md border border-line px-2.5 py-1.5 text-ink-dim hover:text-ink"
                  >
                    Cancel
                  </button>
                </form>
                <div className="flex flex-wrap items-center gap-1.5 pl-16">
                  <span className="text-[11px] text-ink-mute">Try:</span>
                  {EDITOR_AI_CHIPS.map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      disabled={aiRegenerating}
                      onClick={() => {
                        const locale = aiInfo?.locale ?? "en";
                        trackEvent("ai_prompt_chip_click", { chip, locale });
                        setAiPromptInput(chip);
                        setAiRegenerateError(null);
                        aiPromptInputRef.current?.focus();
                      }}
                      className="rounded-full border border-line bg-panel px-2.5 py-0.5 text-[11px] text-ink-dim transition hover:border-focus hover:text-ink disabled:opacity-50"
                    >
                      {chip}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setAiArtModalOpen(true)}
                    className="rounded-full border border-focus/50 bg-panel px-2.5 py-0.5 text-[11px] font-semibold text-focus transition hover:border-focus"
                  >
                    Illustrated AI UI Art Skin (Kie.ai) →
                  </button>
                </div>
                {aiRegenerateError && (
                  <div className="flex items-center gap-2 pl-16">
                    <span role="alert" className="text-danger">
                      {aiRegenerateError}
                    </span>
                    {aiUpgradeSuggested ? (
                      <button
                        type="button"
                        onClick={() => setProModalOpen(true)}
                        className="rounded-md border border-focus/60 bg-raised px-2 py-0.5 font-semibold text-ink transition hover:border-focus hover:bg-raised-hi"
                      >
                        Unlock Studio Pro →
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void retryLastAiPrompt()}
                        disabled={aiRegenerating}
                        className="rounded-md border border-focus/60 bg-raised px-2 py-0.5 font-semibold text-ink transition hover:border-focus hover:bg-raised-hi disabled:opacity-50"
                      >
                        Retry
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
            {!aiPromptOpen && !aiInfo && (aiRegenerating || aiRegenerateError) && (
              <div className="flex h-9 shrink-0 items-center gap-3 rounded-lg border border-line bg-panel-raised px-4 text-xs shadow-lg shadow-black/40 backdrop-blur select-none">
                {aiRegenerating ? (
                  <span role="status" className="font-medium text-focus">
                    Generating your Roblox GUI with AI…
                  </span>
                ) : (
                  <>
                    <span role="alert" title={aiRegenerateError ?? undefined} className="min-w-0 flex-1 truncate text-danger">
                      {aiRegenerateError}
                    </span>
                    {aiUpgradeSuggested ? (
                      <button
                        type="button"
                        onClick={() => setProModalOpen(true)}
                        className="shrink-0 rounded-md border border-focus/60 bg-raised px-2.5 py-1 font-semibold text-ink transition hover:border-focus hover:bg-raised-hi"
                      >
                        Unlock Studio Pro →
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void retryLastAiPrompt()}
                        disabled={aiRegenerating}
                        className="shrink-0 rounded-md bg-primary px-2.5 py-1 font-semibold text-on-primary transition hover:brightness-110 disabled:opacity-50"
                      >
                        Retry
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setAiPromptOpen(true)}
                      className="shrink-0 rounded-md border border-line px-2.5 py-1 font-medium text-ink-dim hover:border-focus hover:text-ink"
                    >
                      Edit Prompt
                    </button>
                    <button
                      type="button"
                      onClick={() => setAiRegenerateError(null)}
                      aria-label="Dismiss error"
                      className="ml-auto grid h-6 w-6 shrink-0 place-items-center rounded-md text-ink-mute hover:bg-raised hover:text-ink"
                    >
                      ×
                    </button>
                  </>
                )}
              </div>
            )}
            {aiInfo && (
              <div className="flex h-9 shrink-0 items-center gap-3 rounded-lg border border-line bg-panel/95 px-4 text-xs shadow-lg shadow-black/40 backdrop-blur select-none">
                <span className="shrink-0 rounded-full bg-primary/15 px-2.5 py-0.5 font-semibold text-focus">
                  AI-generated · {aiInfo.screenType}
                </span>
                {aiInfo.fallbackUsed && (
                  <span
                    className="shrink-0 rounded-full border border-line bg-raised px-2 py-0.5 text-[11px] font-medium text-ink-dim"
                    title="AI model was busy, so a matching starter template was loaded. Click Regenerate to retry."
                  >
                    Starter template fallback
                  </span>
                )}
                <span className="min-w-0 flex-1 truncate text-ink-mute" title={aiInfo.prompt}>
                  &ldquo;{aiInfo.prompt}&rdquo;
                </span>
                {aiRegenerateError && (
                  <span role="alert" className="text-danger">
                    {aiRegenerateError}
                  </span>
                )}
                {aiUpgradeSuggested && (
                  <button
                    type="button"
                    onClick={() => setProModalOpen(true)}
                    className="shrink-0 rounded-md border border-focus/60 bg-raised px-2.5 py-1 font-semibold text-ink transition hover:border-focus hover:bg-raised-hi"
                  >
                    Unlock 10× AI Quota →
                  </button>
                )}
                <button
                  onClick={() => void (aiRegenerateError ? retryLastAiPrompt() : regenerateAiScene())}
                  disabled={aiRegenerating}
                  className="shrink-0 rounded-md border border-line px-2.5 py-1 font-medium text-ink-dim transition hover:border-focus hover:text-ink disabled:opacity-50"
                >
                  {aiRegenerating ? "Regenerating…" : aiRegenerateError ? "Retry" : "Regenerate"}
                </button>
                <button
                  onClick={() => {
                    aiInfoRef.current = null;
                    aiFirstEditFired.current = false;
                    setAiInfo(null);
                    setAiRegenerateError(null);
                    setAiOnboarding(false);
                  }}
                  aria-label="Dismiss AI bar"
                  className="grid h-6 w-6 shrink-0 place-items-center rounded-md text-ink-mute transition hover:bg-raised hover:text-ink"
                >
                  ×
                </button>
              </div>
            )}
            {aiInfo && aiOnboarding && (
              <div className="flex h-9 shrink-0 items-center gap-3 rounded-lg border border-focus/30 bg-panel/95 px-4 text-xs shadow-lg shadow-black/40 backdrop-blur select-none">
                <span className="shrink-0 font-semibold text-focus">
                  {ONBOARDING_COPY[aiInfo.locale].title}
                </span>
                <span className="min-w-0 flex-1 truncate text-ink-dim">
                  {ONBOARDING_COPY[aiInfo.locale].body}
                </span>
                <button
                  onClick={() => setAiOnboarding(false)}
                  aria-label={ONBOARDING_COPY[aiInfo.locale].dismissLabel}
                  className="grid h-6 w-6 shrink-0 place-items-center rounded-md text-ink-mute transition hover:bg-raised hover:text-ink"
                >
                  ×
                </button>
              </div>
            )}
          </div>
        )}
        <Palette
          onAdd={addNode}
          onApply={applyDecorator}
          scene={scene}
          selectedId={selectedId}
          onSelect={handleUserSelect}
          onRename={renameNode}
          onMoveInside={moveInside}
          onMoveRelative={moveRelative}
          notice={paletteNotice}
        />
        <Canvas
          scene={scene}
          selectedId={selectedId}
          device={device}
          onSelect={handleUserSelect}
          onChange={updateNode}
          previewVisibility={previewVisibility}
          previewNotice={previewNotice}
          onPreviewAction={handlePreviewAction}
          backdropArtUrl={backdropArtUrl}
          backdropArtOpacity={backdropArtOpacity}
        />
        <PropertiesPanel
          node={selected}
          scene={scene}
          onChange={updateNode}
          onDelete={deleteNode}
          onDuplicate={duplicateSelected}
          hint={
            aiInfo && aiOnboarding ? ONBOARDING_COPY[aiInfo.locale].hint : null
          }
        />
      </div>
      <CodePanel
        clientCode={clientCode}
        serverCode={serverCode}
        copied={copied}
        onCopy={copyCode}
        onDownload={downloadCode}
        onDownloadPackage={downloadProjectPackage}
        onExportRbxmx={triggerExportRbxmx}
        exportingRbxmx={exportingRbxmx}
        exportError={rbxmxExportError}
        onCopyPluginJson={triggerCopyPluginJson}
        pluginJsonCopied={pluginJsonCopied}
        onOpenStudioSync={openStudioSyncModal}
        onPushStudioSync={triggerPushStudioSync}
        studioSyncConnected={syncSession !== null}
        studioSyncPushing={syncPushing}
        studioSyncRev={syncSession?.rev ?? 0}
      />
      </div>
      <StudioSyncModal
        open={syncModalOpen}
        onClose={() => setSyncModalOpen(false)}
        session={syncSession}
        pairing={syncPairing}
        pushing={syncPushing}
        error={syncError}
        onPair={(code) => void handlePairStudio(code)}
        onPushNow={triggerPushStudioSync}
        onDisconnect={handleDisconnectStudio}
        onChangeMode={handleSyncModeChange}
        onToggleAutoSync={handleToggleAutoSync}
        onCopyPluginJson={triggerCopyPluginJson}
        pluginJsonCopied={pluginJsonCopied}
        nodeCount={scene.length}
      />
      <AiUiArtModal
        open={aiArtModalOpen}
        onClose={() => setAiArtModalOpen(false)}
        locale={aiInfo?.locale ?? "en"}
        backdropUrl={backdropArtUrl}
        backdropOpacity={backdropArtOpacity}
        onSetBackdrop={setBackdropArtUrl}
        onSetBackdropOpacity={setBackdropArtOpacity}
        onInsertBackdropLayer={insertArtBackdropNode}
        onExportRbxmx={triggerExportRbxmx}
        onOpenCreditsUpgrade={() => {
          setProModalPurpose("credits_only");
          setProModalOpen(true);
        }}
      />
      <ProUpgradeModal
        open={proModalOpen}
        onClose={() => setProModalOpen(false)}
        contextTitle={
          proModalPurpose === "credits_only"
            ? "Get Permanent Credits — Clean 2K UI Art & .rbxmx (From USD 4.90)"
            : aiUpgradeSuggested
              ? "Unlock 50+ AI Runs, Clean 2K UI Art & Studio .rbxmx (USD 4.90)"
              : "Export Native .rbxmx + 1-Click Live Sync (USD 4.90)"
        }
        defaultPlan="starter_rbxmx"
        purpose={proModalPurpose}
        returnPath="/editor"
        onContinueFree={copyClientCode}
        onContinuePluginFree={triggerCopyPluginJson}
      />
    </>
  );
}
