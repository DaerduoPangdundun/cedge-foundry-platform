import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { CadDraftSnapPath } from "../drafting/cadDraftSnapTargets";
import { cadDrawingAngularDimensionGeometry } from "./cadDrawingAngularDimension";
import { cadDrawingArcPoint, type CadDrawingArcGeometry } from "./cadDrawingArc";
import { cadDrawingArcLengthDimensionGeometry } from "./cadDrawingArcLengthDimension";
import { cadDrawingArcSweepDimensionGeometry, cadDrawingArcSweepDimensionText } from "./cadDrawingArcSweepDimension";
import type { CadDrawingCanvasProps } from "./cadDrawingCanvasTypes";
import type { CadDrawingControlRef } from "./cadDrawingControlSelection";
import { cadDrawingControlTransformControlPoint } from "./cadDrawingControlTransformGeometry";
import type { CadDrawingEntity, CadDrawingPoint } from "./cadDrawingDocument";
import { cadDrawingBounds, cadDrawingDimensionGeometry, cadDrawingEntityPath } from "./cadDrawingGeometry";
import { cadDrawingGridScale } from "./cadDrawingGrid";
import { cadDrawingFormatNumber } from "./cadDrawingNumberFormat";
import type { CadDrawingAnalyticEdge } from "./cadDrawingPath";
import { cadDrawingProjectedDimensionLayout } from "./cadDrawingProjectedDimension";
import { cadDrawingRadialDimensionLayout } from "./cadDrawingRadialDimensionLayout";
import type { createCadDrawingViewportIndex } from "./cadDrawingViewportIndex";

type Point = CadDrawingPoint;
type Size = { width: number; height: number };
type View = { x: number; y: number; zoom: number };
type Bounds = NonNullable<ReturnType<typeof cadDrawingBounds>>;
const defaultView: View = { x: 0, y: 0, zoom: 60 };
const clampZoom = (zoom: number) => Math.max(.001, Math.min(100000, zoom));

export type CadDrawingSvgPath = CadDraftSnapPath & {
  segments?: readonly CadDrawingAnalyticEdge[];
  arc?: CadDrawingArcGeometry;
};

export function useCadDrawingViewport(svg: RefObject<SVGSVGElement>) {
  const [view, setView] = useState(defaultView);
  const [size, setSize] = useState<Size>({ width: 800, height: 500 });
  const [spatialZoom, setSpatialZoom] = useState<number | null>(null);
  const measuredSize = useRef<Size | null>(null);
  const pan = useRef<{ client: Point; view: View } | null>(null);

  useLayoutEffect(() => {
    const plane = svg.current;
    if (!plane) return;
    const resize = () => {
      const { width, height } = plane.getBoundingClientRect();
      const previous = measuredSize.current;
      if (!width || !height || (previous?.width === width && previous.height === height)) return;
      measuredSize.current = { width, height };
      setSize(measuredSize.current);
    };
    resize();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(resize);
    observer.observe(plane);
    return () => observer.disconnect();
  }, [svg]);

  const screen = useCallback((p: Point): Point => [
    size.width / 2 + (p[0] - view.x) * view.zoom,
    size.height / 2 - (p[1] - view.y) * view.zoom
  ], [size, view]);

  function world(clientX: number, clientY: number): Point {
    const rect = svg.current?.getBoundingClientRect();
    return [
      view.x + (clientX - (rect?.left ?? 0) - size.width / 2) / view.zoom,
      view.y - (clientY - (rect?.top ?? 0) - size.height / 2) / view.zoom
    ];
  }

  const pathData = useCallback((path: CadDrawingSvgPath): string => {
    const arcCommand = (arc: CadDrawingArcGeometry, end: Point) =>
      `A${arc.radius * view.zoom},${arc.radius * view.zoom} 0 ${Math.abs(arc.sweepAngle) > Math.PI ? 1 : 0} ${arc.sweepAngle > 0 ? 0 : 1} ${screen(end).join(",")}`;
    if (path.segments?.length) {
      const first = screen(path.segments[0]!.start).join(",");
      const edges = path.segments.map(edge => edge.arc ? arcCommand(edge.arc, edge.end) : `L${screen(edge.end).join(",")}`);
      return `M${first} ${edges.join(" ")}${path.closed ? " Z" : ""}`;
    }
    if (path.arc) {
      return `M${screen(cadDrawingArcPoint(path.arc, 0)).join(",")} ${arcCommand(path.arc, cadDrawingArcPoint(path.arc, 1))}`;
    }
    if (path.circle) {
      const [x, y] = screen(path.circle.center);
      const r = path.circle.radius * view.zoom;
      return `M${x + r},${y} A${r},${r} 0 1 0 ${x - r},${y} A${r},${r} 0 1 0 ${x + r},${y} Z`;
    }
    return path.outline.map((point, index) => `${index ? "L" : "M"}${screen(point).join(",")}`).join(" ") + (path.closed ? " Z" : "");
  }, [screen, view.zoom]);

  function beginPan(clientX: number, clientY: number) {
    pan.current = { client: [clientX, clientY], view };
  }

  function movePan(clientX: number, clientY: number): boolean {
    const start = pan.current;
    if (!start) return false;
    setView({
      ...start.view,
      x: start.view.x - (clientX - start.client[0]) / view.zoom,
      y: start.view.y + (clientY - start.client[1]) / view.zoom
    });
    return true;
  }

  function endPan(): boolean {
    const wasPanning = pan.current !== null;
    pan.current = null;
    return wasPanning;
  }

  function zoomAt(clientX: number, clientY: number, delta: number): Point | null {
    if (![clientX, clientY, delta].every(Number.isFinite)) return null;
    const point = world(clientX, clientY);
    const zoom = clampZoom(view.zoom * Math.exp(-delta * .001));
    setView({
      zoom,
      x: point[0] - (point[0] - view.x) * view.zoom / zoom,
      y: point[1] - (point[1] - view.y) * view.zoom / zoom
    });
    return point;
  }

  function frameBounds(bounds: Bounds | null, textHalfWidth = 0, textVerticalPad = 0) {
    if (!bounds) {
      setView({ ...defaultView });
      return;
    }
    const spanX = Math.max(0, bounds.max[0] - bounds.min[0]);
    const spanY = Math.max(0, bounds.max[1] - bounds.min[1]);
    const width = Math.max(1, size.width - 2 * textHalfWidth);
    const height = Math.max(1, size.height - 2 * textVerticalPad);
    // A zero extent imposes no constraint on its axis.
    const scale = Math.min(spanX > 0 ? width / spanX : Infinity, spanY > 0 ? height / spanY : Infinity) * .8;
    setView({
      x: (bounds.min[0] + bounds.max[0]) / 2,
      y: (bounds.min[1] + bounds.max[1]) / 2,
      zoom: spanX > 0 || spanY > 0 ? clampZoom(scale) : defaultView.zoom
    });
  }

  function isSizeCurrent() {
    const measured = measuredSize.current;
    return !measured || (measured.width === size.width && measured.height === size.height);
  }

  return {
    view, size, screen, world, pathData, spatialZoom, setSpatialZoom,
    beginPan, movePan, endPan, isPanning: pan.current !== null, zoomAt, frameBounds, isSizeCurrent
  };
}

function includePoint(bounds: Bounds, point: Point) {
  for (const axis of [0, 1] as const) {
    bounds.min[axis] = Math.min(bounds.min[axis], point[axis]);
    bounds.max[axis] = Math.max(bounds.max[axis], point[axis]);
  }
}

const dimensionLabels = '[data-dimension-kind="arc-length"] text,[data-dimension-kind="arc-sweep"] text,[data-dimension-kind="radius"] text,[data-dimension-kind="diameter"] text';

function dimensionLabelSize(text: SVGTextElement | undefined, fallback: string) {
  let width = 0;
  let height = 14;
  try {
    const box = text?.getBBox?.();
    if (box && Number.isFinite(box.width) && box.width > 0) {
      width = box.width;
      if (Number.isFinite(box.height) && box.height > 0) height = Math.max(height, box.height);
    }
  } catch { /* SVG text metrics are unavailable in some hosts. */ }
  if (!width) {
    try {
      const measured = text?.getComputedTextLength?.();
      if (measured && Number.isFinite(measured) && measured > 0) width = measured;
    } catch { /* Use the same fixed-font estimate as an unmeasured label. */ }
  }
  if (!width) width = [...fallback].reduce((sum, char) => sum + (char.codePointAt(0)! > 255 ? 12 : 7.2), 0);
  return { width, height };
}

type FramingOptions = {
  source: Pick<CadDrawingCanvasProps, "document" | "fitRequest" | "locale" | "tool">;
  zh: boolean;
  root: RefObject<HTMLDivElement>;
  viewport: ReturnType<typeof useCadDrawingViewport>;
  visible: readonly CadDrawingEntity[];
  visibleIndex: ReadonlyMap<string, CadDrawingEntity>;
  selectedIds: ReadonlySet<string>;
  controls?: readonly CadDrawingControlRef[];
  canFrameSelected: boolean;
  canMeasureLabels: () => boolean;
};

export function useCadDrawingViewportFraming({
  source, zh, root, viewport, visible, visibleIndex, selectedIds, controls, canFrameSelected, canMeasureLabels
}: FramingOptions) {
  const fittedRequest = useRef<number | undefined>(undefined);
  const { document, fitRequest, locale, tool } = source;

  function fit(entities: readonly CadDrawingEntity[] = visible) {
    const bounds = cadDrawingBounds(entities);
    const framedIds = new Set(entities.map(entity => entity.id));
    const textByDimension = new Map<string, SVGTextElement>();
    if (canMeasureLabels()) {
      for (const text of root.current?.querySelectorAll<SVGTextElement>(dimensionLabels) ?? []) {
        const id = text.closest("[data-dimension-id]")?.getAttribute("data-dimension-id");
        if (id) textByDimension.set(id, text);
      }
    }
    let textHalfWidth = 0;
    let textVerticalPad = 0;
    const reserveText = (id: string, fallback: string) => {
      const { width, height } = dimensionLabelSize(textByDimension.get(id), fallback);
      textHalfWidth = Math.max(textHalfWidth, width / 2 + 8);
      textVerticalPad = Math.max(textVerticalPad, height + 5 + 8);
    };
    const unit = document.displayUnit ?? "m";
    const unitFactor = unit === "mm" ? 1000 : unit === "cm" ? 100 : 1;
    if (bounds) {
      for (const dimension of document.dimensions) {
        const target = visibleIndex.get(dimension.entityId);
        if (!target || !framedIds.has(target.id)) continue;
        try {
          if (dimension.kind === "arc-length") {
            const layout = cadDrawingArcLengthDimensionGeometry(target, dimension);
            includePoint(bounds, layout.anchor);
            includePoint(bounds, layout.labelPoint);
            reserveText(dimension.id, `${zh ? "弧长" : "Arc length"}: ${cadDrawingFormatNumber(layout.value * unitFactor)} ${unit}`);
            continue;
          }
          if (dimension.kind === "arc-sweep") {
            const layout = cadDrawingArcSweepDimensionGeometry(target, dimension);
            includePoint(bounds, layout.anchor);
            includePoint(bounds, layout.labelPoint);
            reserveText(dimension.id, `${zh ? "有向扫角" : "Arc sweep"}: ${cadDrawingArcSweepDimensionText(layout, locale)}`);
            continue;
          }
          const localDocument = { ...document, entities: [target] };
          if (dimension.kind === "angle") {
            const { bounds: angular } = cadDrawingAngularDimensionGeometry(localDocument, dimension);
            includePoint(bounds, angular.min);
            includePoint(bounds, angular.max);
            continue;
          }
          const { start, end, offset, value } = cadDrawingDimensionGeometry(localDocument, dimension);
          if (dimension.kind === "radius" || dimension.kind === "diameter") {
            const layout = cadDrawingRadialDimensionLayout(start, end, offset, dimension.textOffset);
            for (const point of [layout.start, layout.end, layout.textPoint]) includePoint(bounds, point);
            const symbol = dimension.kind === "diameter" ? "Ø" : "R ";
            reserveText(dimension.id, `${symbol}${cadDrawingFormatNumber(value * unitFactor)} ${unit}`);
            continue;
          }
          if (dimension.kind === "aligned" && dimension.axis) {
            const layout = cadDrawingProjectedDimensionLayout(start, end, offset, dimension.axis);
            for (const point of [layout.a, layout.b, layout.textPoint]) includePoint(bounds, point);
            continue;
          }
          const length = Math.hypot(start[0] - end[0], start[1] - end[1]);
          const normal: Point = length ? [-(end[1] - start[1]) / length, (end[0] - start[0]) / length] : [0, 1];
          for (const point of [start, end]) {
            includePoint(bounds, [point[0] + normal[0] * offset, point[1] + normal[1] * offset]);
          }
        } catch { /* Invalid dimensions are rejected by document validation. */ }
      }
    }
    viewport.frameBounds(bounds, textHalfWidth, textVerticalPad);
  }

  function frameSelected() {
    if (!canFrameSelected) return;
    if (tool !== "vertex") {
      const entities = visible.filter(entity => selectedIds.has(entity.id));
      if (entities.length) fit(entities);
      return;
    }
    let bounds: Bounds | null = null;
    for (const ref of controls ?? []) {
      const entity = visibleIndex.get(ref.entityId);
      if (!entity) continue;
      const point = cadDrawingControlTransformControlPoint(entity, ref);
      if (bounds) includePoint(bounds, point);
      else bounds = { min: [...point], max: [...point] };
    }
    if (bounds) viewport.frameBounds(bounds);
  }

  useEffect(() => {
    if (fitRequest === undefined || fittedRequest.current === fitRequest || !viewport.isSizeCurrent()) return;
    fittedRequest.current = fitRequest;
    fit();
  }, [fitRequest, viewport.size.width, viewport.size.height]);

  return { fit, frameSelected };
}

export function useCadDrawingViewportWires(
  { view, size, pathData }: ReturnType<typeof useCadDrawingViewport>,
  visible: CadDrawingEntity[],
  index: ReturnType<typeof createCadDrawingViewportIndex>,
  replacingPreview: readonly CadDrawingEntity[] | null
) {
  const paintEntities = useMemo(() => {
    if (visible.length < 512 || !(view.zoom > 0)) return visible;
    const halfWidth = (size.width / 2 + 80) / view.zoom;
    const halfHeight = (size.height / 2 + 80) / view.zoom;
    return index.query(
      [view.x - halfWidth, view.y - halfHeight],
      [view.x + halfWidth, view.y + halfHeight],
      replacingPreview?.map(entity => entity.id)
    );
  }, [index, visible, view.x, view.y, view.zoom, size.width, size.height, replacingPreview]);

  const viewportWirePaths = useMemo(() => {
    const paths = new Map<string, string>();
    for (const entity of paintEntities) {
      if (entity.kind === "line" || entity.kind === "polyline" || entity.kind === "path" || entity.kind === "arc" || entity.kind === "circle") {
        paths.set(entity.id, pathData(cadDrawingEntityPath(entity)));
      }
    }
    return paths;
  }, [paintEntities, pathData]);

  return { paintEntities, viewportWirePaths };
}

export function cadDrawingViewportGrid(
  { view, screen, spatialZoom }: ReturnType<typeof useCadDrawingViewport>,
  { showGrid, spatialInput }: Pick<CadDrawingCanvasProps, "showGrid" | "spatialInput">
) {
  const planeOrigin = screen([0, 0]);
  const grid = cadDrawingGridScale(spatialInput ? (spatialZoom ?? view.zoom) : view.zoom);
  const gridOrigin = planeOrigin.map(value => ((value % grid.majorSpacing) + grid.majorSpacing) % grid.majorSpacing);
  const gridBackground = showGrid === false ? undefined : {
    backgroundSize: `${grid.majorSpacing}px ${grid.majorSpacing}px,${grid.majorSpacing}px ${grid.majorSpacing}px,${grid.spacing}px ${grid.spacing}px,${grid.spacing}px ${grid.spacing}px`,
    backgroundPosition: `${gridOrigin[0]}px ${gridOrigin[1]}px`
  };
  return { planeOrigin, grid, gridBackground };
}
