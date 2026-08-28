import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("./WorkshopMapValueSourceEditor", () => ({
  WorkshopMapValueSourceEditor: ({ label }: { label: string }) => (
    <div data-testid="value-source">{label}</div>
  )
}));

import {
  defaultWorkshopMapLabel,
  nextWorkshopMapLabelRow,
  WorkshopMapLabelConfiguration
} from "./WorkshopMapLabelConfiguration";

describe("WorkshopMapLabelConfiguration", () => {
  it("renders the official visibility choices and keeps hidden labels compact", () => {
    const html = renderToStaticMarkup(<WorkshopMapLabelConfiguration
      functionCandidates={[]}
      label={defaultWorkshopMapLabel()}
      onChange={() => {}}
      variables={[]}
    />);

    expect(html).toContain("Always");
    expect(html).toContain("On hover");
    expect(html).toContain("Hidden");
    expect(html).not.toContain("Add label row");
  });

  it("renders card content controls for an always-visible property label", () => {
    const html = renderToStaticMarkup(<WorkshopMapLabelConfiguration
      functionCandidates={[]}
      label={{
        ...defaultWorkshopMapLabel("status"),
        visibility: "always",
        presentation: "card"
      }}
      objectType={{
        id: "Vessel",
        properties: [{ id: "status", label: { default: "Status" }, type: "string" }]
      } as never}
      onChange={() => {}}
      variables={[]}
    />);

    expect(html).toContain("Card");
    expect(html).toContain("Value source");
    expect(html).toContain("Add label row");
    expect(html).toContain("Use first row as header");
    expect(html).toContain("Show missing data");
    expect(html).toContain("Label minimum zoom");
  });

  it("adds the next unused property before falling back to display name", () => {
    const objectType = {
      properties: [{ id: "status" }, { id: "speed" }]
    } as never;
    expect(nextWorkshopMapLabelRow([{ type: "property", propertyId: "status" }], objectType))
      .toEqual({ type: "property", propertyId: "speed" });
    expect(nextWorkshopMapLabelRow([
      { type: "property", propertyId: "status" },
      { type: "property", propertyId: "speed" }
    ], objectType)).toEqual({ type: "display-name" });
  });

  it("offers governed linked-object counts from the Ontology catalog", () => {
    const html = renderToStaticMarkup(<WorkshopMapLabelConfiguration
      functionCandidates={[]}
      label={{
        ...defaultWorkshopMapLabel(),
        visibility: "always",
        rows: [{
          type: "linked-object-count",
          linkTypeId: "vessel-port",
          linkedObjectTypeId: "Port",
          direction: "outgoing"
        }]
      }}
      onChange={() => {}}
      relatedLinks={[{
        direction: "outgoing",
        link: { id: "vessel-port" },
        targetObjectType: { id: "Port" }
      } as never]}
      variables={[]}
    />);

    expect(html).toContain("Linked object count");
    expect(html).toContain("vessel-port · Port");
  });
});
