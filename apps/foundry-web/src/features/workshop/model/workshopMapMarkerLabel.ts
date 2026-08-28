import type { WorkshopMapRenderedLabel } from "./mapRuntime";

/** Materializes official Map label semantics on Workshop's DOM-backed markers. */
export function appendWorkshopMapMarkerLabel(
  marker: HTMLElement,
  label: WorkshopMapRenderedLabel | undefined
): HTMLElement | null {
  if (!label?.text) return null;
  marker.dataset.labelVisibility = label.visibility;
  marker.dataset.labelPresentation = label.presentation;
  const container = document.createElement("span");
  container.className = [
    "workshop-map-marker-label",
    `is-${label.visibility}`,
    `is-${label.presentation}`
  ].join(" ");
  container.setAttribute("aria-hidden", "true");
  if (label.header) {
    const header = document.createElement("strong");
    header.className = "workshop-map-marker-label__header";
    header.textContent = label.header;
    container.append(header);
  }
  if (label.body) {
    const body = document.createElement("span");
    body.className = "workshop-map-marker-label__body";
    body.textContent = label.body;
    container.append(body);
  }
  marker.append(container);
  return container;
}
