"use client";

import { memo, useEffect, useMemo, useState } from "react";
import type { DeviceKind, SceneNode, Transition } from "./catalog";
import { canvasGeometryStyle } from "./geometry";
import { assetIdNumber, resolveThumbnail } from "./image-assets";
import { indexScene, type PreviewVisibility } from "./scene";
import { useInteraction, type Corner } from "./useInteraction";

const FRAME_CLASS: Record<DeviceKind, string> = {
  desktop: "w-full max-w-[860px] aspect-video",
  tablet: "w-full max-w-[600px] aspect-[4/3]",
  mobile: "h-full max-h-[540px] aspect-[9/19.5]",
};

const DEVICE_LABEL: Record<DeviceKind, string> = {
  desktop: "Desktop · 1920×1080",
  tablet: "Tablet · 1024×768",
  mobile: "Mobile · 375×812",
};

const HANDLES: { corner: Corner; pos: string; cursor: string }[] = [
  { corner: "nw", pos: "-top-1 -left-1", cursor: "cursor-nwse-resize" },
  { corner: "ne", pos: "-top-1 -right-1", cursor: "cursor-nesw-resize" },
  { corner: "sw", pos: "-bottom-1 -left-1", cursor: "cursor-nesw-resize" },
  { corner: "se", pos: "-bottom-1 -right-1", cursor: "cursor-nwse-resize" },
];

type Props = {
  scene: SceneNode[];
  selectedId: string | null;
  device: DeviceKind;
  onSelect: (id: string | null) => void;
  onChange: (id: string, patch: Partial<SceneNode>) => void;
  previewVisibility: PreviewVisibility | null;
  previewNotice: string | null;
  onPreviewAction: (id: string) => void;
  backdropArtUrl?: string | null;
  backdropArtOpacity?: number;
};

const EMPTY_ANCESTORS: ReadonlySet<string> = new Set();

export const Canvas = memo(function Canvas({
  scene,
  selectedId,
  device,
  onSelect,
  onChange,
  previewVisibility,
  previewNotice,
  onPreviewAction,
  backdropArtUrl = null,
  backdropArtOpacity = 0.5,
}: Props) {
  const { startMove, startResize } = useInteraction(onChange);

  const sceneIndex = useMemo(() => indexScene(scene), [scene]);
  const selectedAncestors = useMemo(
    () => (selectedId ? sceneIndex.ancestorsOf(selectedId) : EMPTY_ANCESTORS),
    [sceneIndex, selectedId]
  );
  const getChild = sceneIndex.childrenOf;

  // Map target id -> the first show/hide transition that animates it, so the
  // preview can fade panels in/out instead of popping them instantly.
  const transitionByTarget = useMemo(() => {
    const map = new Map<string, Transition>();
    for (const n of scene) {
      const a = n.action;
      if (
        a &&
        (a.type === "show" || a.type === "hide") &&
        a.transition &&
        a.targetId &&
        !map.has(a.targetId)
      ) {
        map.set(a.targetId, a.transition);
      }
    }
    return map;
  }, [scene]);

  return (
    <div className="flex-1 min-w-0 flex flex-col bg-surface">
      <div className="h-9 shrink-0 flex items-center justify-between px-4 border-b border-line">
        <span className="text-[11px] font-bold uppercase tracking-wider text-ink-dim">
          Canvas
        </span>
        <span className="text-[11px] text-ink-mute font-mono">
          {DEVICE_LABEL[device]}
        </span>
      </div>

      <div
        className="flex-1 canvas-grid grid place-items-center p-8 overflow-hidden"
        onPointerDown={() => onSelect(null)}
      >
        <div
          className={`relative rounded-xl overflow-hidden bg-page ring-1 ring-line-soft shadow-2xl shadow-black/50 ${FRAME_CLASS[device]}`}
        >
          {backdropArtUrl && (
            <img
              src={backdropArtUrl}
              alt=""
              aria-hidden="true"
              style={{
                position: "absolute",
                inset: 0,
                width: "100%",
                height: "100%",
                objectFit: "cover",
                opacity: backdropArtOpacity,
                pointerEvents: "none",
              }}
            />
          )}
          {previewNotice && (
            <div
              role="status"
              className="pointer-events-none absolute left-1/2 top-3 z-[100] -translate-x-1/2 rounded-md border border-line bg-panel/95 px-3 py-2 text-xs text-ink shadow-lg"
            >
              {previewNotice}
            </div>
          )}
          {getChild(null).map((node) => (
            <NodeView
              key={node.id}
              node={node}
              containerLayout="none"
              getChild={getChild}
              selectedId={selectedId}
              selectedAncestors={selectedAncestors}
              onSelect={onSelect}
              startMove={startMove}
              startResize={startResize}
              previewVisibility={previewVisibility}
              onPreviewAction={onPreviewAction}
              transitionByTarget={transitionByTarget}
            />
          ))}
        </div>
      </div>
    </div>
  );
});

function NodeView({
  node,
  containerLayout,
  getChild,
  selectedId,
  selectedAncestors,
  onSelect,
  startMove,
  startResize,
  previewVisibility,
  onPreviewAction,
  transitionByTarget,
}: {
  node: SceneNode;
  containerLayout: "none" | "list" | "grid";
  getChild: (parentId: string | null) => SceneNode[];
  selectedId: string | null;
  selectedAncestors: ReadonlySet<string>;
  onSelect: (id: string) => void;
  startMove: (e: React.PointerEvent, node: SceneNode) => void;
  startResize: (e: React.PointerEvent, node: SceneNode, corner: Corner) => void;
  previewVisibility: PreviewVisibility | null;
  onPreviewAction: (id: string) => void;
  transitionByTarget: Map<string, Transition>;
}) {
  const thumbnail = useRobloxThumbnail(
    node.cls === "ImageLabel" ? node.image : undefined
  );
  // a flowed child (its parent has a layout) is arranged by the layout,
  // so we don't absolute-position or allow dragging it.
  const isFlow = containerLayout !== "none";
  const kids = getChild(node.id);
  const visible =
    node.transparency < 1 || node.text != null || !!node.gradient || kids.length > 0;
  if (!visible) return null;
  const transition = previewVisibility ? transitionByTarget.get(node.id) : undefined;
  const previewHidden = !!(previewVisibility && previewVisibility[node.id] === false);
  // Without a transition a hidden node unmounts instantly; with one it stays
  // mounted so its opacity can animate in/out.
  if (previewHidden && !transition) return null;

  const selected = node.id === selectedId;
  const startsHidden = !previewVisibility && node.initialVisible === false;
  const selectedInside = selectedAncestors.has(node.id);
  if (startsHidden && !selectedInside) return null;
  const background = node.gradient
    ? `linear-gradient(${(node.gradient.rotation ?? 0) + 90}deg, ${node.gradient.stops
        .map((s) => `${s.color} ${Math.round(s.at * 100)}%`)
        .join(", ")})`
    : node.transparency >= 1
      ? "transparent"
      : hexToRgba(node.color, 1 - node.transparency);
  const geometryStyle = canvasGeometryStyle(node);

  return (
    <div
      data-node-id={node.id}
      data-image-state={node.cls === "ImageLabel" ? thumbnail.state : undefined}
      onPointerDown={(e) => {
        e.stopPropagation();
        if (previewVisibility) {
          if (node.cls === "TextButton") onPreviewAction(node.id);
          return;
        }
        onSelect(node.id);
        if (!isFlow) startMove(e, node);
      }}
      className={
        isFlow
          ? "relative select-none touch-none"
          : "absolute select-none touch-none cursor-move"
      }
      style={{
        ...geometryStyle,
        ...(isFlow
          ? {
              left: undefined,
              top: undefined,
              transform: node.rotation
                ? `rotate(${node.rotation}deg)`
                : undefined,
            }
          : {}),
        background,
        borderRadius: node.cornerRadius,
        boxShadow: node.stroke
          ? `inset 0 0 0 ${node.stroke.thickness}px ${hexToRgba(
              node.stroke.color,
              1 - node.stroke.transparency
            )}`
          : undefined,
        containerType: "inline-size",
        zIndex: node.zindex,
        opacity:
          previewHidden && transition
            ? 0
            : !previewVisibility && node.initialVisible === false
              ? 0.45
              : 1,
        transition: transition ? `opacity ${transition.duration}s ease` : undefined,
        cursor: previewVisibility && node.cls === "TextButton" ? "pointer" : undefined,
        pointerEvents:
          (startsHidden && !selected) || (previewHidden && !!transition)
            ? "none"
            : undefined,
      }}
    >
      {node.cls === "ImageLabel" && node.image && (
        thumbnail.state === "loaded" && thumbnail.url ? (
          <>
            {/* Roblox thumbnails resolve at runtime and already have a bounded editor box. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={thumbnail.url}
              alt=""
              onError={thumbnail.markUnavailable}
              className="pointer-events-none absolute inset-0 h-full w-full object-contain"
            />
            {node.imageColor && node.imageColor !== "#ffffff" && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 mix-blend-multiply"
                style={{ backgroundColor: node.imageColor }}
              />
            )}
          </>
        ) : (
          <span className="pointer-events-none absolute inset-0 grid place-items-center px-2 text-center font-mono text-[10px] text-ink-mute">
            Asset {assetIdNumber(node.image)}
          </span>
        )
      )}
      {node.text != null && (
        <span
          className="absolute inset-0 grid place-items-center px-2 text-center leading-none pointer-events-none"
          style={{
            color: node.textColor,
            fontSize: node.textScaled
              ? `clamp(10px, 8cqw, ${node.textSize ?? 14}px)`
              : node.textSize,
            whiteSpace: node.textWrapped ? "normal" : "nowrap",
            overflowWrap: node.textWrapped ? "anywhere" : undefined,
            overflow: "hidden",
            textShadow: node.stroke
              ? textStrokeShadow(node.stroke)
              : undefined,
            fontWeight: node.font?.includes("Black")
              ? 800
              : node.font?.includes("Bold")
                ? 700
                : 500,
          }}
        >
          {node.text}
        </span>
      )}

      {selected && !isFlow && (
        <>
          <span className="absolute -inset-px rounded-[inherit] ring-2 ring-focus pointer-events-none" />
          {HANDLES.map((h) => (
            <span
              key={h.corner}
              onPointerDown={(e) => startResize(e, node, h.corner)}
              className={`absolute ${h.pos} w-2.5 h-2.5 rounded-sm bg-focus border-2 border-page ${h.cursor}`}
            />
          ))}
        </>
      )}

      {startsHidden && (
        <button
          type="button"
          onPointerDown={(event) => {
            event.stopPropagation();
            onSelect(node.id);
          }}
          className="absolute right-1 top-1 z-50 rounded bg-page/90 px-1.5 py-0.5 text-[9px] font-semibold text-warning pointer-events-auto cursor-pointer"
        >
          Starts hidden
        </button>
      )}

      {kids.length > 0 && (
        <ChildrenWrapper node={node}>
          {kids.map((c) => (
            <NodeView
              key={c.id}
              node={c}
              containerLayout={node.layout ?? "none"}
              getChild={getChild}
              selectedId={selectedId}
              selectedAncestors={selectedAncestors}
              onSelect={onSelect}
              startMove={startMove}
              startResize={startResize}
              previewVisibility={previewVisibility}
              onPreviewAction={onPreviewAction}
              transitionByTarget={transitionByTarget}
            />
          ))}
        </ChildrenWrapper>
      )}
    </div>
  );
}

type ThumbnailPreview = {
  state: "idle" | "loading" | "loaded" | "unavailable";
  url?: string;
  markUnavailable: () => void;
};

function useRobloxThumbnail(image?: string): ThumbnailPreview {
  const [preview, setPreview] = useState<
    Pick<ThumbnailPreview, "state" | "url">
  >({ state: "idle" });

  useEffect(() => {
    let active = true;
    if (!image) {
      setPreview({ state: "idle" });
      return () => {
        active = false;
      };
    }

    setPreview({ state: "loading" });
    void resolveThumbnail(image).then((url) => {
      if (!active) return;
      setPreview(
        url ? { state: "loaded", url } : { state: "unavailable" }
      );
    });

    return () => {
      active = false;
    };
  }, [image]);

  return {
    ...preview,
    markUnavailable: () => setPreview({ state: "unavailable" }),
  };
}

function ChildrenWrapper({
  node,
  children,
}: {
  node: SceneNode;
  children: React.ReactNode;
}) {
  const pad = node.padding ? `${node.padding}px` : undefined;
  if (node.layout === "list") {
    return (
      <div
        className="absolute inset-0 flex flex-col gap-2 overflow-hidden"
        style={{ padding: pad }}
      >
        {children}
      </div>
    );
  }
  if (node.layout === "grid") {
    return (
      <div
        className="absolute inset-0 grid grid-cols-3 gap-2 overflow-hidden"
        style={{ padding: pad }}
      >
        {children}
      </div>
    );
  }
  return <div className="absolute inset-0" style={{ padding: pad }}>{children}</div>;
}

function hexToRgba(hex: string, alpha: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec((hex ?? "").trim());
  if (!m) return `rgba(40, 41, 51, ${alpha})`;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

function textStrokeShadow(stroke: NonNullable<SceneNode["stroke"]>): string {
  const width = Math.max(0, stroke.thickness);
  const color = hexToRgba(stroke.color, 1 - stroke.transparency);
  return [
    `${width}px 0 ${color}`,
    `-${width}px 0 ${color}`,
    `0 ${width}px ${color}`,
    `0 -${width}px ${color}`,
  ].join(", ");
}
