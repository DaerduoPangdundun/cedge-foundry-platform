import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("./WorkshopMapValueSourceEditor", () => ({
  WorkshopMapValueSourceEditor: ({ label }: { label: string }) => <div>{label}</div>
}));

import { WorkshopMapTooltipConfiguration } from "./WorkshopMapTooltipConfiguration";

describe("WorkshopMapTooltipConfiguration", () => {
  it("exposes the official rich tooltip row and presentation controls", () => {
    const html = renderToStaticMarkup(<WorkshopMapTooltipConfiguration
      functionCandidates={[]}
      layer={{
        id: "vessels",
        inputObjectSetVariableId: "vessels",
        tooltip: {
          visibility: "hover",
          presentation: "card",
          enableHeader: false,
          showMissingData: false,
          rows: [{ type: "property", propertyId: "status" }]
        }
      }}
      relatedLinks={[]}
      variables={[]}
      onChange={() => {}}
    />);

    expect(html).toContain("Rich hover tooltip");
    expect(html).toContain("Tooltip style");
    expect(html).toContain("Use first row as header");
    expect(html).toContain("Add tooltip row");
  });
});
