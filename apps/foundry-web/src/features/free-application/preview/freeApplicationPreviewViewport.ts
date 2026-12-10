export type FreeApplicationViewportRect = { x: number; y: number; width: number; height: number };
export type FreeApplicationPreviewViewport = FreeApplicationViewportRect & { id: string };
export type FreeApplicationFrameBounds = { width: number; height: number; visible: boolean };
export type FreeApplicationViewportPlacement = { clip: FreeApplicationViewportRect; content: FreeApplicationViewportRect };

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

export function freeApplicationViewportId(value: unknown): string {
  if (typeof value !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,79}$/u.test(value)) throw new Error("Invalid application preview viewport.");
  return value;
}

export function freeApplicationViewportRect(value: unknown): FreeApplicationViewportRect {
  const rect = record(value);
  for (const key of ["x", "y", "width", "height"] as const) {
    if (typeof rect[key] !== "number" || !Number.isFinite(rect[key]) || Math.abs(rect[key]) > 100_000) throw new Error("Invalid application preview rectangle.");
  }
  if (Number(rect.width) <= 0 || Number(rect.height) <= 0) throw new Error("Invalid application preview rectangle.");
  return { x: Number(rect.x), y: Number(rect.y), width: Number(rect.width), height: Number(rect.height) };
}

export function freeApplicationPreviewViewport(value: unknown): FreeApplicationPreviewViewport {
  const input = record(value);
  return { id: freeApplicationViewportId(input.id), ...freeApplicationViewportRect(input) };
}

/** Limit both the drawing surface and its clipping box to this iframe, never the host page. */
export function freeApplicationViewportPlacement(rect: FreeApplicationViewportRect | null, bounds: FreeApplicationFrameBounds): FreeApplicationViewportPlacement | null {
  if (!rect || !bounds.visible || !Number.isFinite(bounds.width) || !Number.isFinite(bounds.height) || bounds.width <= 0 || bounds.height <= 0) return null;
  const width = Math.min(rect.width, bounds.width), height = Math.min(rect.height, bounds.height);
  const left = Math.max(0, rect.x), top = Math.max(0, rect.y);
  const right = Math.min(bounds.width, rect.x + width), bottom = Math.min(bounds.height, rect.y + height);
  if (right <= left || bottom <= top) return null;
  return {
    clip: { x: left, y: top, width: right - left, height: bottom - top },
    content: { x: rect.x - left, y: rect.y - top, width, height }
  };
}
