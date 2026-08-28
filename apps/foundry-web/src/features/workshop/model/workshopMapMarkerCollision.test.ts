// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import {
  reconcileWorkshopMapMarkerLabels,
  workshopMapNonOverlappingLabelIndexes
} from "./workshopMapMarkerCollision";

describe("Workshop Map marker label collision placement", () => {
  it("keeps the first label in priority order and accepts separated labels", () => {
    expect([...workshopMapNonOverlappingLabelIndexes([
      { left: 0, top: 0, right: 40, bottom: 20 },
      { left: 20, top: 5, right: 60, bottom: 25 },
      { left: 70, top: 0, right: 100, bottom: 20 }
    ])]).toEqual([0, 2]);
  });

  it("prioritizes the selected marker and restores all labels when disabled", () => {
    const container = document.createElement("div");
    const ordinary = markerLabel(false);
    const selected = markerLabel(true);
    container.append(ordinary.marker, selected.marker);
    ordinary.label.getBoundingClientRect = () => bounds(0, 0, 60, 20);
    selected.label.getBoundingClientRect = () => bounds(10, 0, 70, 20);

    reconcileWorkshopMapMarkerLabels(container, true);
    expect(ordinary.label.dataset.collisionHidden).toBe("true");
    expect(selected.label.dataset.collisionHidden).toBeUndefined();

    reconcileWorkshopMapMarkerLabels(container, false);
    expect(ordinary.label.dataset.collisionHidden).toBeUndefined();
    expect(ordinary.label.classList.contains("is-collision-hidden")).toBe(false);
  });
});

function markerLabel(active: boolean) {
  const marker = document.createElement("button");
  marker.className = `workshop-map-marker${active ? " is-active" : ""}`;
  const label = document.createElement("span");
  label.className = "workshop-map-marker-label is-always";
  marker.append(label);
  return { marker, label };
}

function bounds(left: number, top: number, right: number, bottom: number): DOMRect {
  return {
    bottom,
    height: bottom - top,
    left,
    right,
    top,
    width: right - left,
    x: left,
    y: top,
    toJSON: () => ({})
  };
}
