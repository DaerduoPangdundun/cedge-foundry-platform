import { minZoom, type CanvasViewport } from "../../domain/WorkflowLineageModel";

export function fitCodeLineageViewport(canvas: HTMLElement, viewport: CanvasViewport): CanvasViewport {
  const nodes = [...canvas.querySelectorAll<HTMLElement>("[data-code-lineage-node]")];
  if (!nodes.length) return viewport;

  const bounds = canvas.getBoundingClientRect();
  const details = canvas.querySelector(".workflow-lineage-code-details-panel")?.getBoundingClientRect();
  const dockedAtBottom = Boolean(details && details.top > bounds.top + bounds.height / 3);
  const width = bounds.width - (details && !dockedAtBottom ? details.width : 0);
  const height = bounds.height - (details && dockedAtBottom ? details.height : 0);
  if (width <= 0 || height <= 0) return viewport;

  const rectangles = nodes.map((node) => node.getBoundingClientRect());
  const left = Math.min(...rectangles.map((rect) => rect.left));
  const top = Math.min(...rectangles.map((rect) => rect.top));
  const right = Math.max(...rectangles.map((rect) => rect.right));
  const bottom = Math.max(...rectangles.map((rect) => rect.bottom));
  const worldLeft = (left - bounds.left - viewport.x) / viewport.zoom;
  const worldTop = (top - bounds.top - viewport.y) / viewport.zoom;
  const graphWidth = (right - left) / viewport.zoom;
  const graphHeight = (bottom - top) / viewport.zoom;
  const zoom = Math.max(minZoom, Math.min(1, (width - 44) / graphWidth, (height - 44) / graphHeight));

  return {
    zoom,
    x: Math.max(22, (width - graphWidth * zoom) / 2) - worldLeft * zoom,
    y: Math.max(22, (height - graphHeight * zoom) / 2) - worldTop * zoom
  };
}
