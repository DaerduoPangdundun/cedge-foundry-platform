import { cadDrawingPalette } from "./CadDrawingPalette";
import type { CadDrawingAppearance } from "./CadDrawingAppearanceContext";
import type { DrawItem, paintItemsFor } from "./CadViewerScene";
import { cadRenderLocalLengthForPixels, createCadSegmentVisibilityPolicy } from "./CadViewerRenderPolicy";
import { cadTextLayout } from "../../../shared/cad-preview/CadTextPresentation";
import { cadMultiplyMatrix as multiply, type CadMatrix as Matrix } from "./CadInsertTransform";
import { cadFillPrimitive } from "./CadFilledPrimitives";
import { paintCadEmbeddedOleBitmap } from "./CadEmbeddedOleRaster";
import { cadViewportPadding, cadViewportWorldBounds } from "./CadViewerSpatialIndex";
import { createCadPaintScheduler } from "./CadViewerPaintScheduler";
import { cadReviewRasterPlacement, type CadReviewRaster } from "./CadReviewRaster";
import { cadPreviewVisualComparisonPaint, cadPreviewVisualComparisonTilePaint, type prepareCadPreviewVisualComparison, type CadPreviewVisualComparisonImages, type CadPreviewVisualComparisonTile } from "./CadPreviewVisualComparison";
import { cadPreviewDocumentRegionPlacement, type cadPreviewDocumentRegionImage, type prepareCadPreviewDocumentPageDisplay, type CadPreviewDocumentPageDisplayTile } from "./CadPreviewDocumentRegion";
import type { CadComparisonLodState } from "./CadPreviewComparisonLod";
import type { createCadViewerInteractionMetrics } from "./CadViewerInteractionMetrics";
import type { CadPaintHit } from "./CadViewerStrokeHit";
type View = { scale: number; x: number; y: number };
type Bounds = [number, number, number, number];
type Ref<T> = { current: T };
interface CadCanvasPaintOptions {
  appearance?: CadDrawingAppearance; originalPaper?: boolean;
  canvasRef: Ref<HTMLCanvasElement | null>; visible: boolean; measured: boolean;
  raster?: CadReviewRaster; rasterImage: HTMLImageElement | null; renderView: View;
  embeddedOleBitmaps?: ReadonlyMap<string, ImageBitmap>;
  renderGenerationRef: Ref<number>; renderBusyRef: Ref<boolean>; devicePixelRatio: number;
  size: { width: number; height: number }; large: boolean; thumbnail: boolean;
  paintItems: ReturnType<typeof paintItemsFor>;
  comparison: ReturnType<typeof prepareCadPreviewVisualComparison>;
  comparisonImage: CadPreviewVisualComparisonImages | null;
  comparisonLodContent: CadComparisonLodState<CadPreviewVisualComparisonTile> | null;
  regionImage: Awaited<ReturnType<typeof cadPreviewDocumentRegionImage>> | null;
  pageDisplay: ReturnType<typeof prepareCadPreviewDocumentPageDisplay>;
  pageDisplayContent: CadComparisonLodState<CadPreviewDocumentPageDisplayTile> | null;
  hidden: Set<number>; onlyLayers?: ReadonlySet<number>; drawItems: DrawItem[]; renderedViewRef: Ref<View>;
  renderPaddingRef: Ref<{ x: number; y: number }>; presentView(view: View): void;
  viewRef: Ref<View>; hitsRef: Ref<CadPaintHit[]>;
  interactionMetricsRef: Ref<ReturnType<typeof createCadViewerInteractionMetrics> | null>;
  setRenderReady(value: boolean): void; dragRef: Ref<{ moved: boolean } | null>;
  interactionRef: Ref<HTMLDivElement | null>; requestInteractiveView(view: View): void;
}


function point(m: Matrix, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}
export function sameView(left: View, right: View): boolean {
  return (
    Math.abs(left.scale - right.scale) < 1e-12 && Math.abs(left.x - right.x) < 0.25 && Math.abs(left.y - right.y) < 0.25
  );
}
export function finiteBounds(bounds: Bounds | null): bounds is Bounds {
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
export function scheduleCadCanvasPaint(options: CadCanvasPaintOptions) {
  const { canvasRef, visible, measured, raster, rasterImage, renderView, renderGenerationRef, renderBusyRef, devicePixelRatio, size, large, thumbnail, paintItems, comparison, comparisonImage, comparisonLodContent, regionImage, pageDisplay, pageDisplayContent, hidden, drawItems, renderedViewRef, renderPaddingRef, presentView, viewRef, hitsRef, interactionMetricsRef, setRenderReady, dragRef, interactionRef, requestInteractiveView } = options;
    const palette = cadDrawingPalette(options.appearance, options.originalPaper || Boolean(raster || comparison));
    const canvas = canvasRef.current;
    if (!canvas || !visible || !measured || raster&&!rasterImage) return;
    const view = renderView;
    const generation = ++renderGenerationRef.current;
    const renderStarted = performance.now();
    renderBusyRef.current = true;
    canvas.dataset.renderStatus = "rendering";
    const ratio = devicePixelRatio;
    const padding = cadViewportPadding(size.width, size.height, large && !thumbnail);
    const bufferWidth = size.width + padding.x * 2, bufferHeight = size.height + padding.y * 2;
    const paintView = { ...view, x: view.x + padding.x, y: view.y + padding.y };
    const query = paintItems.index.query(cadViewportWorldBounds(paintView, bufferWidth, bufferHeight, 4));
    const candidates = comparison?[]:query.items;
    const buffer = document.createElement("canvas");
    buffer.width = Math.round(bufferWidth * ratio);
    buffer.height = Math.round(bufferHeight * ratio);
    const context = buffer.getContext("2d", { alpha: false });
    if (!context) { renderBusyRef.current = false; return; }
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.fillStyle = palette.background;
    context.fillRect(0, 0, bufferWidth, bufferHeight);
    if(comparison&&comparisonImage){cadPreviewVisualComparisonPaint(context,comparison,comparisonImage,paintView);if(comparisonLodContent?.identity===comparison.key)for(const tile of comparisonLodContent.tiles)cadPreviewVisualComparisonTilePaint(context,comparison,tile.value,paintView);}
    else if(raster&&rasterImage)context.drawImage(rasterImage,...cadReviewRasterPlacement(raster,paintView));
    if(!comparison&&raster&&regionImage){
      context.save();context.beginPath();
      context.rect(paintView.x,paintView.y-raster.height*paintView.scale,raster.width*paintView.scale,raster.height*paintView.scale);context.clip();
      context.drawImage(regionImage.image,...cadPreviewDocumentRegionPlacement(regionImage.metadata,paintView));context.restore();
    }
    if(!comparison&&pageDisplay&&raster&&pageDisplayContent?.identity===pageDisplay.key){
      context.save();context.beginPath();context.rect(paintView.x,paintView.y-raster.height*paintView.scale,raster.width*paintView.scale,raster.height*paintView.scale);context.clip();
      for(const tile of pageDisplayContent.tiles)context.drawImage(tile.value.image,...cadPreviewDocumentRegionPlacement(tile.value.metadata,paintView));context.restore();
    }
    const nextHits: CadPaintHit[] = [];
    const paintedSources = new Set<DrawItem>();
    let cursor = 0,
      drawn = 0,
      skipped = paintItems.items.length - candidates.length;
    const overview = view.scale < 0.01;
    const segmentPolicy = createCadSegmentVisibilityPolicy(view),
      allowSegment = segmentPolicy.allow;
    let lastMatrix: Matrix | null = null, lastColor = -1,
      transformWrites = 0, paintOperations = 0, renderBatches = 0, activeDurationMs = 0;
    const beginPart = (matrix: Matrix, index: number) => {
      // Rejected overview segments need no Canvas state changes. Reuse the
      // transform for adjacent source parts while preserving painter order.
      if (!lastMatrix || lastMatrix.some((value, axis) => value !== matrix[axis])) {
        context.setTransform(matrix[0] * ratio, matrix[1] * ratio, matrix[2] * ratio,
          matrix[3] * ratio, matrix[4] * ratio, matrix[5] * ratio);
        lastMatrix = matrix;
        transformWrites += 1;
      }
      if (lastColor !== index) {
        context.strokeStyle = palette.colors[index] ?? palette.colors[7]!;
        context.fillStyle = context.strokeStyle;
        lastColor = index;
      }
      context.globalAlpha = overview ? 0.58 : 0.82;
      context.lineWidth = cadRenderLocalLengthForPixels(matrix, overview ? 0.72 : 0.9);
      context.beginPath();
      paintOperations += 1;
    };
    const drawBatch = () => {
      if (generation !== renderGenerationRef.current) return;
      const started = performance.now();
      renderBatches += 1;
      const frameBudget = 4;
      const batchStart = cursor;
      for (; cursor < candidates.length; cursor += 1) {
        if (cursor > batchStart && (cursor - batchStart) % 8 === 0 && performance.now() - started >= frameBudget)
          break;
        const part = candidates[cursor]!, item = part.source;
        const { entity, matrix, ancestorLayers } = item;
        const worldBounds = part.bounds;
        if (options.onlyLayers && !options.onlyLayers.has(entity[2]) || hidden.has(entity[2]) || ancestorLayers.some((layer) => hidden.has(layer))) {
          skipped += 1;
          continue;
        }
        if (!finiteBounds(worldBounds)) {
          skipped += 1;
          continue;
        }
        const b = screenBounds(worldBounds, view);
        const m = multiply([paintView.scale, 0, 0, -paintView.scale, paintView.x, paintView.y], matrix),
          primitive = part.primitive,
          kind = primitive[0];
        const index = entity[3] > 0 && entity[3] < 8 ? entity[3] : 7;
        const embeddedOleBitmap = entity[1] === "OLE2FRAME" ? options.embeddedOleBitmaps?.get(entity[0]) : undefined;
        if (kind !== "L" && kind !== "S" && kind !== "P" && kind !== "H" && kind !== "T") beginPart(m, index);
        if (kind === "L") {
          const values = [Number(primitive[1]), Number(primitive[2]), Number(primitive[3]), Number(primitive[4])],
            p1 = point(matrix, values[0]!, values[1]!),
            p2 = point(matrix, values[2]!, values[3]!);
          if (!allowSegment(p1[0], p1[1], p2[0], p2[1], index)) {
            skipped += 1;
            continue;
          }
          beginPart(m, index);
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
            if (!any) beginPart(m, index);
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
            // A point is a dot, not a five-pixel selection marker. Dense
            // dimension definition points must not obscure their linework.
            cadRenderLocalLengthForPixels(m, 0.5),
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
        } else if (kind === "F" || kind === "R") {
          if (!cadFillPrimitive(context, primitive)) { skipped += 1; continue; }
        } else if (kind === "P" && embeddedOleBitmap) {
          beginPart(m, index);
          if (!paintCadEmbeddedOleBitmap(context, embeddedOleBitmap, primitive[1] as number[])) { skipped += 1; continue; }
        } else if (kind === "P") {
          const points = primitive[1] as number[];
          let any = false;
          for (let i = 0; i + 3 < points.length; i += 2) {
            const p1 = point(matrix, points[i]!, points[i + 1]!),
              p2 = point(matrix, points[i + 2]!, points[i + 3]!);
            if (!allowSegment(p1[0], p1[1], p2[0], p2[1], index)) continue;
            if (!any) beginPart(m, index);
            context.moveTo(points[i]!, points[i + 1]!);
            context.lineTo(points[i + 2]!, points[i + 3]!);
            any = true;
          }
          if (primitive[2] === true && points.length >= 4) {
            const last = points.length - 2,
              p1 = point(matrix, points[last]!, points[last + 1]!),
              p2 = point(matrix, points[0]!, points[1]!);
            if (allowSegment(p1[0], p1[1], p2[0], p2[1], index)) {
              if (!any) beginPart(m, index);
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
        } else if (kind === "M") {
          const points = primitive[1] as number[],
            triangles = primitive[2] as number[];
          let any = false;
          for (let i = 0; i + 2 < triangles.length; i += 3) {
            const a = Number(triangles[i]) * 2,
              b = Number(triangles[i + 1]) * 2,
              c = Number(triangles[i + 2]) * 2;
            if (![a, b, c].every((offset) => offset >= 0 && offset + 1 < points.length)) continue;
            context.moveTo(points[a]!, points[a + 1]!);
            context.lineTo(points[b]!, points[b + 1]!);
            context.lineTo(points[c]!, points[c + 1]!);
            context.closePath();
            any = true;
          }
          if (any) {
            context.globalAlpha = overview ? 0.1 : 0.16;
            context.fill();
            context.globalAlpha = overview ? 0.42 : 0.68;
            context.stroke();
          } else {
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
              if (!any) beginPart(m, index);
              context.moveTo(points[i]!, points[i + 1]!);
              context.lineTo(points[i + 2]!, points[i + 3]!);
              any = true;
            }
            if (points.length >= 4) {
              const last = points.length - 2,
                p1 = point(matrix, points[last]!, points[last + 1]!),
                p2 = point(matrix, points[0]!, points[1]!);
              if (allowSegment(p1[0], p1[1], p2[0], p2[1], index)) {
                if (!any) beginPart(m, index);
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
        } else if (kind === "T" && Number(primitive[4]) >= cadRenderLocalLengthForPixels(m, 2)) {
          beginPart(m, index);
          const height = Number(primitive[4]);
          context.save();
          context.translate(Number(primitive[1]), Number(primitive[2]));
          context.rotate(Number(primitive[5]));
          context.scale(1, -1);
          context.font = `${height}px sans-serif`;
          const layout = cadTextLayout(primitive, line => context.measureText(line).width);
          context.scale(layout.widthFactor, 1);
          layout.lines.forEach((line, lineIndex) => context.fillText(line,
            layout.offsetX / layout.widthFactor, layout.offsetY + lineIndex * layout.lineHeight));
          context.restore();
        }
        nextHits.push({
          bounds: b,
          item,
          primitive
        });
        drawn += 1;
        paintedSources.add(item);
      }
      activeDurationMs += performance.now() - started;
      if (cursor < candidates.length) paintScheduler.schedule();
      else if (generation === renderGenerationRef.current) {
        paintScheduler.dispose();
        const visibleContext = canvas.getContext("2d", { alpha: false, desynchronized: true });
        if (!visibleContext) { renderBusyRef.current = false; return; }
        canvas.width = buffer.width;
        canvas.height = buffer.height;
        // Keep a previous buffer at its original pixel size until a resized drawing has committed.
        canvas.style.width = `${bufferWidth}px`;
        canvas.style.height = `${bufferHeight}px`;
        canvas.style.left = `${-padding.x}px`;
        canvas.style.top = `${-padding.y}px`;
        visibleContext.drawImage(buffer, 0, 0);
        renderedViewRef.current = view;
        renderPaddingRef.current = padding;
        presentView(viewRef.current);
        hitsRef.current = nextHits;
        canvas.dataset.renderedEntities = String(paintedSources.size);
        canvas.dataset.skippedEntities = String(drawItems.length - paintedSources.size);
        canvas.dataset.renderedParts = String(drawn);
        canvas.dataset.skippedParts = String(skipped);
        canvas.dataset.renderGeneration = String(generation);
        canvas.dataset.renderDurationMs = String(Math.round(performance.now() - renderStarted));
        canvas.dataset.renderActiveDurationMs = String(Math.round(activeDurationMs));
        canvas.dataset.renderBatches = String(renderBatches);
        canvas.dataset.paintOperations = String(paintOperations);
        canvas.dataset.transformWrites = String(transformWrites);
        canvas.dataset.renderCandidateCount = String(candidates.length);
        canvas.dataset.renderTotalCount = String(paintItems.items.length);
        canvas.dataset.spatialTestedEntries = String(query.testedEntries);
        canvas.dataset.viewportWidth = String(size.width);
        canvas.dataset.viewportHeight = String(size.height);
        canvas.dataset.bufferPaddingX = String(padding.x);
        canvas.dataset.bufferPaddingY = String(padding.y);
        canvas.dataset.renderStatus = "settled";
        interactionMetricsRef.current?.painted(performance.now() - renderStarted);
        setRenderReady(true);
        renderBusyRef.current = false;
        if (!dragRef.current) {
          delete canvas.dataset.interaction;
          if (interactionRef.current) delete interactionRef.current.dataset.interaction;
        }
        const metrics = segmentPolicy.metrics();
        canvas.dataset.deduplicatedSegments = String(metrics.rejectedDuplicate);
        canvas.dataset.densityLimitedSegments = String(metrics.rejectedDensity);
        if (dragRef.current?.moved && !sameView(view, viewRef.current)) requestInteractiveView(viewRef.current);
      }
    };
    const paintScheduler = createCadPaintScheduler(drawBatch);
    paintScheduler.schedule();
    return () => {
      paintScheduler.dispose();
      if (renderGenerationRef.current === generation) { renderGenerationRef.current += 1; renderBusyRef.current = false; }
    };
}
