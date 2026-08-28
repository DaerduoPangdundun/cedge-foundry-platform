// @vitest-environment happy-dom

import { describe, expect, it } from "vitest";
import { appendWorkshopMapMarkerLabel } from "./workshopMapMarkerLabel";

describe("Workshop Map marker labels", () => {
  it("renders accessible hover-card structure without replacing marker content", () => {
    const marker = document.createElement("button");
    marker.textContent = "⚓";
    const label = appendWorkshopMapMarkerLabel(marker, {
      visibility: "hover",
      presentation: "card",
      text: "Vessel 1\nState: Underway",
      header: "Vessel 1",
      body: "State: Underway"
    });
    expect(marker.dataset).toMatchObject({
      labelVisibility: "hover",
      labelPresentation: "card"
    });
    expect(marker.firstChild?.textContent).toBe("⚓");
    expect(label?.className).toContain("is-hover");
    expect(label?.className).toContain("is-card");
    expect(label?.querySelector("strong")?.textContent).toBe("Vessel 1");
    expect(label?.querySelector(".workshop-map-marker-label__body")?.textContent)
      .toBe("State: Underway");
  });
});
