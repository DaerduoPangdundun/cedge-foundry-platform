import { Button, Checkbox, Icon } from "@blueprintjs/core";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "../../../i18n/context";
import type { CadPreviewArtifact } from "./AgentRunToolResultModel";
import {
  cadRenderLocalLengthForPixels,
  cadViewPresentationTransform,
  cadZoomViewAtPoint,
  createCadSegmentVisibilityPolicy
} from "./CadViewerRenderPolicy";
import "./AgentRunCadPreview.css";

type Entity = [string, string, number, number, unknown[]];
type Block = [string, string, [number, number], Entity[]];
type Scene = {
  version: "cad-scene.v1";
  layers: string[];
  model: Entity[];
  blocks: Block[];
};
type Matrix = [number, number, number, number, number, number];
type Bounds = [number, number, number, number];
type View = { scale: number; x: number; y: number };
type Hit = { bounds: Bounds; entity: Entity; layer: string };
type DrawItem = { entity: Entity; matrix: Matrix; ancestorLayers: number[]; bounds: Bounds | null };
const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];
const COLORS = ["#111827", "#ef4444", "#eab308", "#22c55e", "#06b6d4", "#2563eb", "#a855f7", "#111827"];
const SCENE_CACHE_LIMIT = 4;
const sceneCache = new Map<string, Promise<Scene>>();
const defaultDrawItemsCache = new WeakMap<Scene, DrawItem[]>();

function multiply(l: Matrix, r: Matrix): Matrix {
  return [
    l[0] * r[0] + l[2] * r[1],
    l[1] * r[0] + l[3] * r[1],
    l[0] * r[2] + l[2] * r[3],
    l[1] * r[2] + l[3] * r[3],
    l[0] * r[4] + l[2] * r[5] + l[4],
    l[1] * r[4] + l[3] * r[5] + l[5]
  ];
}
function point(m: Matrix, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}
function include(b: Bounds | null, p: [number, number]): Bounds {
  return b
    ? [Math.min(b[0], p[0]), Math.min(b[1], p[1]), Math.max(b[2], p[0]), Math.max(b[3], p[1])]
    : [p[0], p[1], p[0], p[1]];
}
function primitivePoints(p: unknown[]): number[] {
  if (p[0] === "L") return p.slice(1, 5) as number[];
  if (p[0] === "S") return (p[1] as number[]) ?? [];
  if (p[0] === "P" || p[0] === "F") return (p[1] as number[]) ?? [];
  if (p[0] === "H") return ((p[1] as number[][]) ?? []).flat();
  if (p[0] === "D" || p[0] === "T") return p.slice(1, 3) as number[];
  if (p[0] === "C" || p[0] === "A") {
    const [x, y, r] = p.slice(1, 4) as number[];
    return [x - r, y - r, x + r, y + r];
  }
  return [];
}
function entityBounds(entity: Entity, matrix: Matrix): Bounds | null {
  const values = primitivePoints(entity[4]);
  let bounds: Bounds | null = null;
  for (let i = 0; i + 1 < values.length; i += 2) bounds = include(bounds, point(matrix, values[i]!, values[i + 1]!));
  return bounds;
}
function insertMatrices(p: unknown[], base: [number, number], parent: Matrix): Matrix[] {
  const x = Number(p[2]),
    y = Number(p[3]),
    sx = Number(p[4]) || 1,
    sy = Number(p[5]) || 1,
    rotation = Number(p[6]) || 0;
  const rows = Math.max(Number(p[7]) || 1, 1),
    columns = Math.max(Number(p[8]) || 1, 1),
    rs = Number(p[9]) || 0,
    cs = Number(p[10]) || 0;
  const c = Math.cos(rotation),
    s = Math.sin(rotation),
    result: Matrix[] = [];
  for (let row = 0; row < rows; row += 1)
    for (let column = 0; column < columns; column += 1)
      result.push(
        multiply(
          parent,
          multiply(
            [
              c * sx,
              s * sx,
              -s * sy,
              c * sy,
              x + c * sx * column * cs - s * sy * row * rs,
              y + s * sx * column * cs + c * sy * row * rs
            ],
            [1, 0, 0, 1, -base[0], -base[1]]
          )
        )
      );
  return result;
}
function walk(scene: Scene, visitor: (entity: Entity, matrix: Matrix, ancestorLayers: number[]) => void) {
  const blocks = new Map(scene.blocks.map((block) => [block[0], block]));
  const visit = (entities: Entity[], matrix: Matrix, stack: Set<string>, ancestorLayers: number[]) => {
    for (const entity of entities) {
      const primitive = entity[4];
      if (primitive[0] !== "I") {
        visitor(entity, matrix, ancestorLayers);
        continue;
      }
      const block = blocks.get(String(primitive[1]));
      if (!block || stack.has(block[0])) continue;
      const next = new Set(stack).add(block[0]);
      const nextLayers = [...ancestorLayers, entity[2]];
      for (const child of insertMatrices(primitive, block[2], matrix)) visit(block[3], child, next, nextLayers);
    }
  };
  visit(scene.model, IDENTITY, new Set(), []);
}
function sceneBounds(scene: Scene, hidden: Set<number>): Bounds {
  const candidates: Bounds[] = [];
  for (const entity of scene.model) {
    if (hidden.has(entity[2])) continue;
    const primitive = entity[4];
    if (primitive[0] === "I") {
      const x = Number(primitive[2]),
        y = Number(primitive[3]);
      if (Number.isFinite(x) && Number.isFinite(y)) candidates.push([x, y, x, y]);
      continue;
    }
    const bounds = entityBounds(entity, IDENTITY);
    if (bounds) candidates.push(bounds);
  }
  const centersX = candidates.map((bounds) => (bounds[0] + bounds[2]) / 2).sort((left, right) => left - right);
  const centersY = candidates.map((bounds) => (bounds[1] + bounds[3]) / 2).sort((left, right) => left - right);
  const quantile = (values: number[], fraction: number) =>
    values[Math.min(Math.floor(values.length * fraction), Math.max(values.length - 1, 0))] ?? 0;
  const focus =
    candidates.length > 200
      ? ([
          quantile(centersX, 0.25),
          quantile(centersY, 0.25),
          quantile(centersX, 0.75),
          quantile(centersY, 0.75)
        ] as Bounds)
      : null;
  if (focus) return focus;
  let result: Bounds | null = null;
  for (const bounds of candidates) {
    result = include(result, [bounds[0], bounds[1]]);
    result = include(result, [bounds[2], bounds[3]]);
  }
  return result ?? [0, 0, 1, 1];
}
async function decodeScene(data: string): Promise<Scene> {
  const bytes = Uint8Array.from(atob(data), (value) => value.charCodeAt(0));
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  const scene = JSON.parse(await new Response(stream).text()) as Scene;
  if (scene.version !== "cad-scene.v1" || !Array.isArray(scene.model) || !Array.isArray(scene.blocks))
    throw new Error("Unsupported CAD scene protocol.");
  return scene;
}
function cachedScene(key: string, data: string): Promise<Scene> {
  const existing = sceneCache.get(key);
  if (existing) return existing;
  const pending = decodeScene(data).catch((error) => {
    sceneCache.delete(key);
    throw error;
  });
  sceneCache.set(key, pending);
  while (sceneCache.size > SCENE_CACHE_LIMIT) sceneCache.delete(sceneCache.keys().next().value as string);
  return pending;
}
function drawItemsFor(scene: Scene): DrawItem[] {
  const cached = defaultDrawItemsCache.get(scene);
  if (cached) return cached;
  const result: DrawItem[] = [];
  walk(scene, (entity, matrix, ancestorLayers) =>
    result.push({ entity, matrix, ancestorLayers, bounds: entityBounds(entity, matrix) })
  );
  result.sort((left, right) => Number(right.matrix === IDENTITY) - Number(left.matrix === IDENTITY));
  defaultDrawItemsCache.set(scene, result);
  return result;
}
function sameView(left: View, right: View): boolean {
  return (
    Math.abs(left.scale - right.scale) < 1e-12 && Math.abs(left.x - right.x) < 0.25 && Math.abs(left.y - right.y) < 0.25
  );
}
function finiteBounds(bounds: Bounds | null): bounds is Bounds {
  return Boolean(bounds?.every(Number.isFinite));
}
function screenBounds(bounds: Bounds, view: View): Bounds {
  return [
    view.x + bounds[0] * view.scale,
    view.y - bounds[3] * view.scale,
    view.x + bounds[2] * view.scale,
    view.y - bounds[1] * view.scale
  ];
}
function zoomLabel(scale: number): string {
  return scale * 100 < 1 ? "<1%" : `${Math.round(scale * 100)}%`;
}
function fitted(bounds: Bounds, width: number, height: number): View {
  const scale = Math.max(
    1e-8,
    Math.min((width - 32) / Math.max(bounds[2] - bounds[0], 1), (height - 32) / Math.max(bounds[3] - bounds[1], 1))
  );
  return {
    scale,
    x: width / 2 - ((bounds[0] + bounds[2]) / 2) * scale,
    y: height / 2 + ((bounds[1] + bounds[3]) / 2) * scale
  };
}

function CadCanvas({ scene, large }: { scene: Scene; large: boolean }) {
  const i18n = useI18n();
  const rootRef = useRef<HTMLDivElement>(null),
    stageRef = useRef<HTMLDivElement>(null),
    canvasRef = useRef<HTMLCanvasElement>(null),
    interactionRef = useRef<HTMLDivElement>(null),
    zoomLabelRef = useRef<HTMLSpanElement>(null),
    hitsRef = useRef<Hit[]>([]),
    dragRef = useRef<{
      x: number;
      y: number;
      view: View;
      moved: boolean;
    } | null>(null),
    renderGenerationRef = useRef(0),
    redrawTimerRef = useRef<number | null>(null);
  const [size, setSize] = useState({ width: 760, height: large ? 760 : 360 });
  const [measured, setMeasured] = useState(false);
  const [hidden, setHidden] = useState<Set<number>>(() => new Set());
  const [visible, setVisible] = useState(large);
  const bounds = useMemo(() => sceneBounds(scene, hidden), [hidden, scene]);
  const drawItems = useMemo(() => drawItemsFor(scene), [scene]);
  const [renderView, setRenderView] = useState(() => fitted(bounds, size.width, size.height));
  const viewRef = useRef(renderView),
    renderedViewRef = useRef(renderView);
  const [selected, setSelected] = useState<Hit | null>(null);
  const presentView = useCallback((next: View) => {
    viewRef.current = next;
    const canvas = canvasRef.current;
    if (canvas) {
      const transform = cadViewPresentationTransform(renderedViewRef.current, next);
      canvas.style.transform = `translate3d(${transform.x}px, ${transform.y}px, 0) scale(${transform.scale})`;
      canvas.dataset.presentationScale = String(transform.scale);
    }
    if (zoomLabelRef.current) zoomLabelRef.current.textContent = zoomLabel(next.scale);
  }, []);
  const requestView = useCallback(
    (next: View, delay = 0) => {
      presentView(next);
      if (redrawTimerRef.current !== null) window.clearTimeout(redrawTimerRef.current);
      const commit = () => {
        redrawTimerRef.current = null;
        setRenderView((current) => (sameView(current, next) ? current : next));
      };
      if (delay > 0) redrawTimerRef.current = window.setTimeout(commit, delay);
      else commit();
    },
    [presentView]
  );
  const fit = useCallback(() => requestView(fitted(bounds, size.width, size.height)), [bounds, requestView, size]);
  useLayoutEffect(fit, [fit]);
  useEffect(
    () => () => {
      if (redrawTimerRef.current !== null) window.clearTimeout(redrawTimerRef.current);
    },
    []
  );
  useEffect(() => {
    const root = rootRef.current;
    if (!root || typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => setVisible(Boolean(entry?.isIntersecting && entry.intersectionRatio >= 0.05)),
      { rootMargin: "80px", threshold: [0, 0.05] }
    );
    observer.observe(root);
    return () => observer.disconnect();
  }, [large]);
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    let resizeFrame = 0;
    const resize = () => {
      cancelAnimationFrame(resizeFrame);
      resizeFrame = requestAnimationFrame(() => {
        const width = Math.max(Math.round(stage.clientWidth), 320),
          height = Math.max(Math.round(stage.clientHeight), large ? 520 : 300);
        setSize((current) =>
          Math.abs(current.width - width) < 2 && Math.abs(current.height - height) < 2 ? current : { width, height }
        );
        setMeasured(true);
      });
    };
    resize();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(resize);
    observer?.observe(stage);
    window.addEventListener("resize", resize);
    return () => {
      cancelAnimationFrame(resizeFrame);
      observer?.disconnect();
      window.removeEventListener("resize", resize);
    };
  }, [large]);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !visible || !measured) return;
    const view = renderView;
    const generation = ++renderGenerationRef.current;
    const renderStarted = performance.now();
    canvas.dataset.renderStatus = "rendering";
    const ratio = window.devicePixelRatio || 1;
    const buffer = document.createElement("canvas");
    buffer.width = Math.round(size.width * ratio);
    buffer.height = Math.round(size.height * ratio);
    const context = buffer.getContext("2d", { alpha: false });
    if (!context) return;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.fillStyle = "#f8fafc";
    context.fillRect(0, 0, size.width, size.height);
    const nextHits: Hit[] = [];
    let frame = 0,
      continuation = 0,
      cursor = 0,
      drawn = 0,
      skipped = 0;
    const overview = view.scale < 0.01;
    const segmentPolicy = createCadSegmentVisibilityPolicy(view),
      allowSegment = segmentPolicy.allow;
    const drawBatch = () => {
      if (generation !== renderGenerationRef.current) return;
      const started = performance.now();
      const frameBudget = large ? 12 : 8;
      const batchStart = cursor;
      for (; cursor < drawItems.length; cursor += 1) {
        if (cursor > batchStart && (cursor - batchStart) % 64 === 0 && performance.now() - started >= frameBudget)
          break;
        const { entity, matrix, ancestorLayers, bounds: worldBounds } = drawItems[cursor]!;
        if (hidden.has(entity[2]) || ancestorLayers.some((layer) => hidden.has(layer))) {
          skipped += 1;
          continue;
        }
        if (!finiteBounds(worldBounds)) {
          skipped += 1;
          continue;
        }
        const b = screenBounds(worldBounds, view);
        if (b[2] < -4 || b[0] > size.width + 4 || b[3] < -4 || b[1] > size.height + 4) {
          skipped += 1;
          continue;
        }
        const m = multiply([view.scale, 0, 0, -view.scale, view.x, view.y], matrix),
          primitive = entity[4],
          kind = primitive[0];
        context.setTransform(m[0] * ratio, m[1] * ratio, m[2] * ratio, m[3] * ratio, m[4] * ratio, m[5] * ratio);
        const index = entity[3] > 0 && entity[3] < 8 ? entity[3] : 7;
        context.strokeStyle = COLORS[index] ?? COLORS[7]!;
        context.fillStyle = context.strokeStyle;
        context.globalAlpha = overview ? 0.58 : 0.82;
        context.lineWidth = cadRenderLocalLengthForPixels(m, overview ? 0.72 : 0.9);
        context.beginPath();
        if (kind === "L") {
          const values = [Number(primitive[1]), Number(primitive[2]), Number(primitive[3]), Number(primitive[4])],
            p1 = point(matrix, values[0]!, values[1]!),
            p2 = point(matrix, values[2]!, values[3]!);
          if (!allowSegment(p1[0], p1[1], p2[0], p2[1], index)) {
            skipped += 1;
            continue;
          }
          context.moveTo(values[0]!, values[1]!);
          context.lineTo(values[2]!, values[3]!);
          context.stroke();
        } else if (kind === "S") {
          const points = primitive[1] as number[];
          let any = false;
          for (let i = 0; i + 3 < points.length; i += 4) {
            const p1 = point(matrix, points[i]!, points[i + 1]!),
              p2 = point(matrix, points[i + 2]!, points[i + 3]!);
            if (!allowSegment(p1[0], p1[1], p2[0], p2[1], index)) continue;
            context.moveTo(points[i]!, points[i + 1]!);
            context.lineTo(points[i + 2]!, points[i + 3]!);
            any = true;
          }
          if (any) context.stroke();
          else {
            skipped += 1;
            continue;
          }
        } else if (kind === "D") {
          context.arc(
            Number(primitive[1]),
            Number(primitive[2]),
            cadRenderLocalLengthForPixels(m, 2.5),
            0,
            Math.PI * 2
          );
          context.fill();
        } else if (kind === "C") {
          context.arc(Number(primitive[1]), Number(primitive[2]), Number(primitive[3]), 0, Math.PI * 2);
          context.stroke();
        } else if (kind === "A") {
          context.arc(
            Number(primitive[1]),
            Number(primitive[2]),
            Number(primitive[3]),
            Number(primitive[4]),
            Number(primitive[5])
          );
          context.stroke();
        } else if (kind === "P" || kind === "F") {
          const points = primitive[1] as number[];
          let any = false;
          for (let i = 0; i + 3 < points.length; i += 2) {
            const p1 = point(matrix, points[i]!, points[i + 1]!),
              p2 = point(matrix, points[i + 2]!, points[i + 3]!);
            if (!allowSegment(p1[0], p1[1], p2[0], p2[1], index)) continue;
            context.moveTo(points[i]!, points[i + 1]!);
            context.lineTo(points[i + 2]!, points[i + 3]!);
            any = true;
          }
          if ((primitive[2] === true || kind === "F") && points.length >= 4) {
            const last = points.length - 2,
              p1 = point(matrix, points[last]!, points[last + 1]!),
              p2 = point(matrix, points[0]!, points[1]!);
            if (allowSegment(p1[0], p1[1], p2[0], p2[1], index)) {
              context.moveTo(points[last]!, points[last + 1]!);
              context.lineTo(points[0]!, points[1]!);
              any = true;
            }
          }
          if (any) context.stroke();
          else {
            skipped += 1;
            continue;
          }
        } else if (kind === "H") {
          let any = false;
          for (const points of primitive[1] as number[][]) {
            for (let i = 0; i + 3 < points.length; i += 2) {
              const p1 = point(matrix, points[i]!, points[i + 1]!),
                p2 = point(matrix, points[i + 2]!, points[i + 3]!);
              if (!allowSegment(p1[0], p1[1], p2[0], p2[1], index)) continue;
              context.moveTo(points[i]!, points[i + 1]!);
              context.lineTo(points[i + 2]!, points[i + 3]!);
              any = true;
            }
            if (points.length >= 4) {
              const last = points.length - 2,
                p1 = point(matrix, points[last]!, points[last + 1]!),
                p2 = point(matrix, points[0]!, points[1]!);
              if (allowSegment(p1[0], p1[1], p2[0], p2[1], index)) {
                context.moveTo(points[last]!, points[last + 1]!);
                context.lineTo(points[0]!, points[1]!);
                any = true;
              }
            }
          }
          if (any) context.stroke();
          else {
            skipped += 1;
            continue;
          }
        } else if (kind === "T" && view.scale * Number(primitive[4]) >= 2) {
          const height = Math.max(Number(primitive[4]), cadRenderLocalLengthForPixels(m, 8));
          context.save();
          context.translate(Number(primitive[1]), Number(primitive[2]));
          context.rotate(Number(primitive[5]));
          context.scale(1, -1);
          context.font = `${height}px sans-serif`;
          const halign = Number(primitive[6]) || 0;
          const valign = Number(primitive[7]) || 0;
          let offsetX = 0;
          let offsetY = 0;
          if (halign !== 0) {
            const width = context.measureText(String(primitive[3])).width;
            offsetX = halign === 2 ? -width : -width / 2;
          }
          if (valign === 3) offsetY -= height;
          else if (valign === 2 || halign === 4) offsetY -= height * 0.35;
          context.fillText(String(primitive[3]), offsetX, offsetY);
          context.restore();
        }
        nextHits.push({
          bounds: b,
          entity,
          layer: scene.layers[entity[2]] ?? "0"
        });
        drawn += 1;
      }
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      if (cursor < drawItems.length) continuation = window.setTimeout(drawBatch, 0);
      else if (generation === renderGenerationRef.current) {
        const visibleContext = canvas.getContext("2d", { alpha: false, desynchronized: true });
        if (!visibleContext) return;
        canvas.width = buffer.width;
        canvas.height = buffer.height;
        visibleContext.drawImage(buffer, 0, 0);
        renderedViewRef.current = view;
        presentView(viewRef.current);
        hitsRef.current = nextHits;
        canvas.dataset.renderedEntities = String(drawn);
        canvas.dataset.skippedEntities = String(skipped);
        canvas.dataset.renderGeneration = String(generation);
        canvas.dataset.renderDurationMs = String(Math.round(performance.now() - renderStarted));
        canvas.dataset.renderCandidateCount = String(drawItems.length);
        canvas.dataset.renderStatus = "settled";
        delete canvas.dataset.interaction;
        if (interactionRef.current) delete interactionRef.current.dataset.interaction;
        const metrics = segmentPolicy.metrics();
        canvas.dataset.deduplicatedSegments = String(metrics.rejectedDuplicate);
        canvas.dataset.densityLimitedSegments = String(metrics.rejectedDensity);
      }
    };
    frame = requestAnimationFrame(drawBatch);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(continuation);
      if (renderGenerationRef.current === generation) renderGenerationRef.current += 1;
    };
  }, [drawItems, hidden, large, measured, presentView, renderView, scene.layers, size, visible]);
  const zoom = useCallback(
    (factor: number, x = size.width / 2, y = size.height / 2, delay = 0) => {
      const baselineScale = fitted(bounds, size.width, size.height).scale;
      requestView(cadZoomViewAtPoint(viewRef.current, factor, x, y, baselineScale / 8, baselineScale * 512), delay);
    },
    [bounds, requestView, size]
  );
  useEffect(() => {
    const surface = interactionRef.current;
    if (!surface) return;
    const handleWheel = (event: WheelEvent) => {
      event.preventDefault();
      event.stopPropagation();
      const box = stageRef.current?.getBoundingClientRect() ?? surface.getBoundingClientRect();
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? size.height : 1);
      const factor = Math.min(Math.max(Math.exp(-delta * 0.0015), 0.75), 4 / 3);
      surface.dataset.interaction = "wheel";
      if (canvasRef.current) canvasRef.current.dataset.interaction = "wheel";
      zoom(factor, event.clientX - box.left, event.clientY - box.top, 90);
    };
    surface.addEventListener("wheel", handleWheel, { passive: false });
    return () => surface.removeEventListener("wheel", handleWheel);
  }, [size.height, zoom]);
  return (
    <div ref={rootRef} className={`agent-studio-editor__cad-engine${large ? " is-large" : ""}`}>
      <div ref={stageRef} className="agent-studio-editor__cad-engine-stage">
        <canvas aria-label="CAD vector canvas" ref={canvasRef} />
        <div
          aria-label="CAD vector interaction surface"
          className="agent-studio-editor__cad-engine-interaction"
          ref={interactionRef}
          onPointerDown={(event) => {
            event.currentTarget.setPointerCapture(event.pointerId);
            event.currentTarget.dataset.interaction = "pan";
            if (canvasRef.current) canvasRef.current.dataset.interaction = "pan";
            dragRef.current = {
              x: event.clientX,
              y: event.clientY,
              view: viewRef.current,
              moved: false
            };
          }}
          onPointerMove={(event) => {
            const drag = dragRef.current;
            if (!drag) return;
            const dx = event.clientX - drag.x,
              dy = event.clientY - drag.y;
            if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
            presentView({ ...drag.view, x: drag.view.x + dx, y: drag.view.y + dy });
          }}
          onPointerUp={(event) => {
            const drag = dragRef.current;
            dragRef.current = null;
            delete event.currentTarget.dataset.interaction;
            if (canvasRef.current) delete canvasRef.current.dataset.interaction;
            if (drag?.moved) {
              requestView(viewRef.current);
              return;
            }
            const box = stageRef.current?.getBoundingClientRect() ?? event.currentTarget.getBoundingClientRect(),
              x = event.clientX - box.left,
              y = event.clientY - box.top;
            const presentation = cadViewPresentationTransform(renderedViewRef.current, viewRef.current),
              hitX = (x - presentation.x) / presentation.scale,
              hitY = (y - presentation.y) / presentation.scale;
            setSelected(
              [...hitsRef.current]
                .reverse()
                .find(
                  (hit) =>
                    hitX >= hit.bounds[0] - 5 &&
                    hitX <= hit.bounds[2] + 5 &&
                    hitY >= hit.bounds[1] - 5 &&
                    hitY <= hit.bounds[3] + 5
                ) ?? null
            );
          }}
          onPointerCancel={(event) => {
            if (!dragRef.current) return;
            dragRef.current = null;
            delete event.currentTarget.dataset.interaction;
            if (canvasRef.current) delete canvasRef.current.dataset.interaction;
            requestView(viewRef.current);
          }}
        />
        <div className="agent-studio-editor__cad-engine-toolbar">
          <Button
            aria-label="Zoom in"
            icon="zoom-in"
            minimal
            small
            onClick={() => zoom(1.25, size.width / 2, size.height / 2, 90)}
          />
          <Button
            aria-label="Zoom out"
            icon="zoom-out"
            minimal
            small
            onClick={() => zoom(0.8, size.width / 2, size.height / 2, 90)}
          />
          <Button aria-label="Fit drawing" icon="zoom-to-fit" minimal small onClick={fit} />
          <span ref={zoomLabelRef}>{zoomLabel(viewRef.current.scale)}</span>
        </div>
      </div>
      {large ? (
        <aside className="agent-studio-editor__cad-engine-sidebar">
          <h4>
            {i18n.t("agentStudio.cadViewer.layers")} <span>{scene.layers.length}</span>
          </h4>
          <div className="agent-studio-editor__cad-engine-layers">
            {scene.layers.map((layer, index) => (
              <Checkbox
                key={`${index}-${layer}`}
                checked={!hidden.has(index)}
                label={layer}
                onChange={() =>
                  setHidden((current) => {
                    const next = new Set(current);
                    next.has(index) ? next.delete(index) : next.add(index);
                    return next;
                  })
                }
              />
            ))}
          </div>
          <h4>{i18n.t("agentStudio.cadViewer.properties")}</h4>
          {selected ? (
            <dl>
              <dt>{i18n.t("agentStudio.cadViewer.entityType")}</dt>
              <dd>{selected.entity[1]}</dd>
              <dt>{i18n.t("agentStudio.cadViewer.entityHandle")}</dt>
              <dd>{selected.entity[0]}</dd>
              <dt>{i18n.t("agentStudio.cadViewer.entityLayer")}</dt>
              <dd>{selected.layer}</dd>
            </dl>
          ) : (
            <p>{i18n.t("agentStudio.cadViewer.selectEntity")}</p>
          )}
        </aside>
      ) : null}
    </div>
  );
}

export function AgentRunCadPreview({ preview }: { preview: CadPreviewArtifact }) {
  const i18n = useI18n();
  const [expanded, setExpanded] = useState(false);
  const [scene, setScene] = useState<Scene | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    setScene(null);
    setError("");
    const cacheKey = `${preview.drawingSourceSha256 ?? "scene"}:${preview.version}:${preview.data}`;
    cachedScene(cacheKey, preview.data)
      .then((value) => {
        if (active) setScene(value);
      })
      .catch((reason: unknown) => {
        if (active) setError(reason instanceof Error ? reason.message : String(reason));
      });
    return () => {
      active = false;
    };
  }, [preview.data, preview.drawingSourceSha256, preview.version]);
  const title = preview.relativePath || preview.fileName || i18n.t("agentStudio.cadPreview.title");
  return (
    <>
      <section className="agent-studio-editor__cad-preview" aria-label={i18n.t("agentStudio.cadPreview.title")}>
        <header>
          <span>
            <Icon icon="draw" />
            <strong>{title}</strong>
            <em>{i18n.t("agentStudio.cadViewer.vectorScene")}</em>
          </span>
          <Button
            icon="fullscreen"
            minimal
            small
            text={i18n.t("agentStudio.cadPreview.expand")}
            onClick={() => setExpanded(true)}
          />
        </header>
        {scene && !expanded ? (
          <CadCanvas scene={scene} large={false} />
        ) : expanded ? (
          <div className="agent-studio-editor__cad-engine-suspended" aria-hidden="true" />
        ) : (
          <div className="agent-studio-editor__cad-engine-loading">
            {error ? <span>{error}</span> : <>{i18n.t("agentStudio.cadViewer.loading")}</>}
          </div>
        )}
        <footer>
          <span>
            {i18n.t("agentStudio.cadViewer.summary", {
              entities: i18n.number(preview.reachableEntityCount),
              layers: i18n.number(preview.layerCount)
            })}
          </span>
          {preview.drawingSourceSha256 ? <code>{preview.drawingSourceSha256}</code> : null}
        </footer>
      </section>
      {expanded ? (
        <div className="agent-studio-editor__cad-preview-dialog" role="dialog" aria-modal="true" aria-label={title}>
          <button
            className="agent-studio-editor__cad-preview-backdrop"
            type="button"
            aria-label={i18n.t("common.close")}
            onClick={() => setExpanded(false)}
          />
          <section>
            <header>
              <strong>{title}</strong>
              <Button icon="cross" minimal text={i18n.t("common.close")} onClick={() => setExpanded(false)} />
            </header>
            {scene ? (
              <CadCanvas scene={scene} large />
            ) : (
              <div className="agent-studio-editor__cad-engine-loading">{i18n.t("agentStudio.cadViewer.loading")}</div>
            )}
          </section>
        </div>
      ) : null}
    </>
  );
}
