import { Button, ButtonGroup } from "@blueprintjs/core";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type CSSProperties,
  type ReactNode,
  type WheelEvent as ReactWheelEvent,
} from "react";
import { useI18n } from "../../../i18n/context";

const DEFAULT_CANVAS_WIDTH = 2600;
const DEFAULT_CANVAS_HEIGHT = 800;
// Keep the fit-to-container path usable in a narrow Workshop canvas. At the
// previous 35% floor a 655px viewport still left a 10px horizontal scroll
// strip, clipping the terminal process state.
const MIN_ZOOM = 0.3;
const MAX_ZOOM = 1.5;
const ZOOM_STEP = 0.15;

export function MachineryGraphViewport({
  canvasHeight = DEFAULT_CANVAS_HEIGHT,
  canvasWidth = DEFAULT_CANVAS_WIDTH,
  fitContent = false,
  fitOnMount = false,
  fitOnMountMinimumZoom = MIN_ZOOM,
  initialZoom = 1,
  renderGraph,
}: {
  canvasHeight?: number;
  canvasWidth?: number;
  fitContent?: boolean;
  /** Fit the graph to the first measured viewport without changing later manual zoom. */
  fitOnMount?: boolean;
  /**
   * Keep authoring canvases readable on first open instead of shrinking every
   * long process into one screen. The explicit fit control still fits the
   * complete graph when the user requests an overview.
   */
  fitOnMountMinimumZoom?: number;
  initialZoom?: number;
  renderGraph: (zoom: number) => ReactNode;
}) {
  const i18n = useI18n();
  const viewportRef = useRef<HTMLDivElement>(null);
  const fittedOnMountRef = useRef(false);
  const zoomAnchorRef = useRef<{
    contentX: number;
    contentY: number;
    viewportX: number;
    viewportY: number;
  } | null>(null);
  const panGestureRef = useRef<{
    moved: boolean;
    pointerId: number;
    scrollLeft: number;
    scrollTop: number;
    startX: number;
    startY: number;
  } | null>(null);
  const suppressClickRef = useRef(false);
  const [zoom, setZoom] = useState(() => clampZoom(initialZoom));
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isPanning, setIsPanning] = useState(false);

  useLayoutEffect(() => {
    if (!fitOnMount || fittedOnMountRef.current) return;
    const viewport = viewportRef.current;
    if (!viewport) return;
    const widthScale = Math.max(1, viewport.clientWidth - 24) / canvasWidth;
    const heightScale = Math.max(1, viewport.clientHeight - 24) / canvasHeight;
    setZoom(clampZoom(Math.max(
      fitOnMountMinimumZoom,
      Math.min(widthScale, heightScale),
    )));
    fittedOnMountRef.current = true;
  }, [canvasHeight, canvasWidth, fitOnMount, fitOnMountMinimumZoom]);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const syncFullscreen = () => setIsFullscreen(document.fullscreenElement === viewport);
    document.addEventListener("fullscreenchange", syncFullscreen);
    syncFullscreen();
    return () => document.removeEventListener("fullscreenchange", syncFullscreen);
  }, []);

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    const anchor = zoomAnchorRef.current;
    if (!viewport || !anchor) return;
    viewport.scrollLeft = anchor.contentX * zoom - anchor.viewportX;
    viewport.scrollTop = anchor.contentY * zoom - anchor.viewportY;
    zoomAnchorRef.current = null;
  }, [zoom]);

  async function toggleFullscreen() {
    const viewport = viewportRef.current;
    if (!viewport) return;
    try {
      if (document.fullscreenElement === viewport) {
        await document.exitFullscreen?.();
      } else {
        await viewport.requestFullscreen?.();
      }
    } catch {
      // Fullscreen is a user-agent capability. Keep the graph usable when a
      // browser, embedded host, or permissions policy declines the request.
    }
  }

  function fitGraph() {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const widthScale = Math.max(1, viewport.clientWidth - 24) / canvasWidth;
    const heightScale = Math.max(1, viewport.clientHeight - 24) / canvasHeight;
    setZoom(clampZoom(Math.min(widthScale, heightScale)));
    viewport.scrollTo({ left: 0, top: 0, behavior: "smooth" });
  }

  function handleWheel(event: ReactWheelEvent<HTMLDivElement>) {
    if (fitContent || event.deltaY === 0) return;

    event.preventDefault();
    const viewport = event.currentTarget;
    const bounds = viewport.getBoundingClientRect();
    const viewportX = Number.isFinite(event.clientX)
      ? event.clientX - bounds.left
      : viewport.clientWidth / 2;
    const viewportY = Number.isFinite(event.clientY)
      ? event.clientY - bounds.top
      : viewport.clientHeight / 2;
    const pixelDelta = event.deltaMode === 1
      ? event.deltaY * 16
      : event.deltaMode === 2
        ? event.deltaY * Math.max(1, viewport.clientHeight)
        : event.deltaY;
    const nextZoom = clampZoom(zoom * Math.exp(-pixelDelta * 0.002));
    if (nextZoom === zoom) return;

    zoomAnchorRef.current = {
      contentX: (viewport.scrollLeft + viewportX) / zoom,
      contentY: (viewport.scrollTop + viewportY) / zoom,
      viewportX,
      viewportY,
    };
    setZoom(nextZoom);
  }

  function handlePointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (fitContent || event.button !== 0 || !canStartCanvasPan(event.target)) return;
    event.preventDefault();
    const viewport = event.currentTarget;
    suppressClickRef.current = false;
    panGestureRef.current = {
      moved: false,
      pointerId: event.pointerId,
      scrollLeft: viewport.scrollLeft,
      scrollTop: viewport.scrollTop,
      startX: event.clientX,
      startY: event.clientY,
    };
    viewport.setPointerCapture?.(event.pointerId);
    setIsPanning(true);
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const gesture = panGestureRef.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    const deltaX = event.clientX - gesture.startX;
    const deltaY = event.clientY - gesture.startY;
    if (!gesture.moved && Math.hypot(deltaX, deltaY) < 3) return;
    gesture.moved = true;
    event.currentTarget.scrollLeft = gesture.scrollLeft - deltaX;
    event.currentTarget.scrollTop = gesture.scrollTop - deltaY;
    event.preventDefault();
  }

  function finishPan(event: ReactPointerEvent<HTMLDivElement>) {
    const gesture = panGestureRef.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    suppressClickRef.current = gesture.moved;
    panGestureRef.current = null;
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    setIsPanning(false);
  }

  return (
    <div
      className={`machinery-graph-viewport ${fitContent ? "is-fit-content" : ""} ${isFullscreen ? "is-fullscreen" : ""} ${isPanning ? "is-panning" : ""}`}
      onClickCapture={(event) => {
        if (!suppressClickRef.current) return;
        suppressClickRef.current = false;
        event.preventDefault();
        event.stopPropagation();
      }}
      onPointerCancel={finishPan}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishPan}
      onWheel={handleWheel}
      ref={viewportRef}
    >
      <div className="machinery-graph-controls-layer">
        <div
          aria-label={i18n.t("machinery.graph.controls")}
          className="machinery-graph-zoom-controls"
          role="toolbar"
        >
          <ButtonGroup className="machinery-graph-zoom-stepper" minimal>
            <Button
              aria-label={i18n.t("machinery.graph.zoomOut")}
              disabled={zoom <= MIN_ZOOM}
              icon="zoom-out"
              onClick={() => setZoom((current) => clampZoom(current - ZOOM_STEP))}
              small
              title={i18n.t("machinery.graph.zoomOut")}
            />
            <output aria-live="polite" className="machinery-graph-zoom-value">
              {Math.round(zoom * 100)}%
            </output>
            <Button
              aria-label={i18n.t("machinery.graph.zoomIn")}
              disabled={zoom >= MAX_ZOOM}
              icon="zoom-in"
              onClick={() => setZoom((current) => clampZoom(current + ZOOM_STEP))}
              small
              title={i18n.t("machinery.graph.zoomIn")}
            />
          </ButtonGroup>
          <span aria-hidden="true" className="machinery-graph-zoom-divider" />
          <ButtonGroup className="machinery-graph-view-actions" minimal>
            <Button
              aria-label={i18n.t("machinery.graph.zoomToFit")}
              icon="zoom-to-fit"
              onClick={fitGraph}
              small
              title={i18n.t("machinery.graph.zoomToFit")}
            />
            <Button
              aria-label={i18n.t(isFullscreen ? "machinery.graph.exitFullscreen" : "machinery.graph.fullscreen")}
              icon={isFullscreen ? "minimize" : "fullscreen"}
              onClick={() => void toggleFullscreen()}
              small
              title={i18n.t(isFullscreen ? "machinery.graph.exitFullscreen" : "machinery.graph.fullscreen")}
            />
          </ButtonGroup>
        </div>
      </div>
      <div
        className="machinery-graph-scaled-bounds"
        style={{
          ...(fitContent
            ? { height: "100%", width: "100%" }
            : { height: canvasHeight * zoom, width: canvasWidth * zoom }),
          "--machinery-grid-size": `${20 * (fitContent ? 1 : zoom)}px`,
        } as CSSProperties & { "--machinery-grid-size": string }}
      >
        <div
          className="machinery-graph-scaled-content"
          style={fitContent
            ? { height: "100%", transform: "none", width: "100%" }
            : { height: canvasHeight, transform: `scale(${zoom})`, width: canvasWidth }}
        >
          {renderGraph(zoom)}
        </div>
      </div>
    </div>
  );
}

export function machineryShowsMetricCards(zoom: number): boolean {
  // Dense multi-process graphs need more breathing room than a single demo
  // process. Keep cards collapsed at the normal 100% overview and only show
  // the three-metric resting card after the user deliberately zooms in.
  // Hover and keyboard focus still reveal every metric at any zoom level.
  return zoom >= 1.2;
}

function clampZoom(value: number): number {
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, value));
}

function canStartCanvasPan(target: EventTarget): boolean {
  if (!(target instanceof Element)) return false;
  return !target.closest([
    "a",
    "button",
    "input",
    "select",
    "textarea",
    "[role='button']",
    ".machinery-container > header",
    ".machinery-state",
    ".machinery-transition",
  ].join(","));
}
