import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("./WorkshopMapValueSourceEditor", () => ({
  WorkshopMapValueSourceEditor: ({ label }: { label: string }) => <div>{label}</div>
}));

import { WorkshopMapLineWidthConfiguration } from "./WorkshopMapLineWidthConfiguration";

describe("WorkshopMapLineWidthConfiguration", () => {
  it("renders fixed and value-driven numeric mapping controls", () => {
    const html = renderToStaticMarkup(<WorkshopMapLineWidthConfiguration
      fixedWidth={2}
      functionCandidates={[]}
      objectType={{
        id: "Route",
        properties: [{ id: "traffic", type: "double" }],
        timeSeriesProperties: [{ propertyId: "flow", valueType: "number" }]
      } as never}
      onFixedWidthChange={() => {}}
      onStyleChange={() => {}}
      style={{
        mode: "value",
        valueSource: { type: "time-series", propertyId: "flow" },
        mapping: "scaled",
        domainMode: "manual",
        inputMin: 0,
        inputMax: 100,
        outputMin: 1,
        outputMax: 10
      }}
      variables={[]}
    />);

    expect(html).toContain("Property, Function, or Measure");
    expect(html).toContain("Stroke width value");
    expect(html).toContain("Numeric mapping");
    expect(html).toContain("Input minimum");
    expect(html).toContain("Width maximum");
  });
});
