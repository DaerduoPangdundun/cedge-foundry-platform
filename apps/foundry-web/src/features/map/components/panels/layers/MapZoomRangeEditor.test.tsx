import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@blueprintjs/core", () => ({
  RangeSlider: () => <div data-testid="range-slider" />
}));

vi.mock("../../../../../i18n/context", () => ({
  useI18n: () => ({
    t: (key: string, values?: { zoom?: string }) => (
      key === "map.currentZoom" ? `Current zoom ${values?.zoom}` : key
    )
  })
}));

import { MapZoomRangeEditor } from "./MapZoomRangeEditor";

describe("MapZoomRangeEditor", () => {
  it("renders an unambiguous visible zoom range", () => {
    const html = renderToStaticMarkup(
      <MapZoomRangeEditor currentZoom={7.5} value={{ min: 2, max: 18 }} onChange={() => {}} />
    );
    expect(html).toContain("2 - 18");
    expect(html).toContain("Current zoom 7.5");
  });
});
