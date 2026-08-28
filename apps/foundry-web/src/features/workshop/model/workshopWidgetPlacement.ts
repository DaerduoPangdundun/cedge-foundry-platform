import type { CanvasSectionId, PlacedWidget } from "../workshopTypes";

export function workshopWidgetDropEdge(
  bounds: Pick<DOMRect, "left" | "top" | "width" | "height">,
  clientX: number,
  clientY: number
): "top" | "bottom" | "left" | "right" {
  const right = bounds.left + bounds.width;
  const bottom = bounds.top + bounds.height;
  const horizontalRatio = Math.min(
    Math.abs(clientX - bounds.left) / Math.max(1, bounds.width),
    Math.abs(right - clientX) / Math.max(1, bounds.width)
  );
  const verticalRatio = Math.min(
    Math.abs(clientY - bounds.top) / Math.max(1, bounds.height),
    Math.abs(bottom - clientY) / Math.max(1, bounds.height)
  );
  if (horizontalRatio < verticalRatio) {
    return clientX < bounds.left + bounds.width / 2 ? "left" : "right";
  }
  return clientY < bounds.top + bounds.height / 2 ? "top" : "bottom";
}

export function moveWorkshopWidgetToSection(
  widgets: PlacedWidget[],
  widgetId: string,
  targetSectionId: CanvasSectionId,
  targetSlotIndex: number,
  horizontalSide?: "left" | "right",
  anchorWidgetId?: string
): PlacedWidget[] {
  const movingWidget = widgets.find((widget) => widget.id === widgetId);
  if (!movingWidget) return widgets;

  if (horizontalSide && anchorWidgetId && anchorWidgetId !== widgetId) {
    const anchorWidget = widgets.find((widget) => widget.id === anchorWidgetId);
    if (!anchorWidget) return widgets;
    const remaining = widgets.filter((widget) => widget.id !== widgetId);
    const anchorIndex = remaining.findIndex((widget) => widget.id === anchorWidgetId);
    if (anchorIndex < 0) return widgets;
    const pairedAnchor: PlacedWidget = {
      ...remaining[anchorIndex],
      layoutWidthPercent: 50
    };
    const pairedMoving: PlacedWidget = {
      ...movingWidget,
      sectionId: targetSectionId,
      layoutWidthPercent: 50
    };
    const before = horizontalSide === "left" ? pairedMoving : pairedAnchor;
    const after = horizontalSide === "left" ? pairedAnchor : pairedMoving;
    return [
      ...remaining.slice(0, anchorIndex),
      before,
      after,
      ...remaining.slice(anchorIndex + 1)
    ];
  }

  const sourceSectionWidgets = widgets.filter((widget) => widget.sectionId === movingWidget.sectionId);
  const sourceIndex = sourceSectionWidgets.findIndex((widget) => widget.id === widgetId);
  const remaining = widgets.filter((widget) => widget.id !== widgetId);
  const targetWidgets = remaining.filter((widget) => widget.sectionId === targetSectionId);
  const adjustedSlotIndex = movingWidget.sectionId === targetSectionId && sourceIndex < targetSlotIndex
    ? targetSlotIndex - 1
    : targetSlotIndex;
  const insertionIndex = Math.max(0, Math.min(targetWidgets.length, adjustedSlotIndex));
  const movedWidget: PlacedWidget = {
    ...movingWidget,
    sectionId: targetSectionId,
    layoutWidthPercent: undefined
  };

  if (!targetWidgets.length) {
    return [...remaining, movedWidget];
  }

  const anchorWidget = targetWidgets[insertionIndex];
  if (anchorWidget) {
    const anchorIndex = remaining.findIndex((widget) => widget.id === anchorWidget.id);
    return [
      ...remaining.slice(0, anchorIndex),
      movedWidget,
      ...remaining.slice(anchorIndex)
    ];
  }

  const lastTargetWidget = targetWidgets[targetWidgets.length - 1];
  const lastTargetIndex = remaining.findIndex((widget) => widget.id === lastTargetWidget?.id);
  return [
    ...remaining.slice(0, lastTargetIndex + 1),
    movedWidget,
    ...remaining.slice(lastTargetIndex + 1)
  ];
}
