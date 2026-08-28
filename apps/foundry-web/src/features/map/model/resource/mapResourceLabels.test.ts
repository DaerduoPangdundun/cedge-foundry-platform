import { describe, expect, it } from "vitest";
import { parseMapResourcePointLabelStyle } from "./mapResourceLabels";

describe("Map resource point labels", () => {
  it("restores a governed generic linked-object count row", () => {
    expect(parseMapResourcePointLabelStyle({
      visibility: "always",
      rows: [{
        type: "linked-object-count",
        linkTypeId: "vessel-port",
        linkedObjectTypeId: "Port",
        direction: "outgoing",
        displayName: "Ports",
        showTitle: true
      }]
    }).rows).toEqual([{
      type: "linked-object-count",
      linkTypeId: "vessel-port",
      linkedObjectTypeId: "Port",
      direction: "outgoing",
      displayName: "Ports",
      showTitle: true
    }]);
  });

  it("restores a governed active linked Event count row by system identity", () => {
    expect(parseMapResourcePointLabelStyle({
      visibility: "hover",
      presentation: "minimal",
      rows: [{
        type: "active-linked-event-count",
        linkTypeId: "vessel-port-calls",
        linkedObjectTypeId: "PortCall",
        direction: "incoming"
      }],
      enableHeader: false,
      showMissingData: true
    })).toEqual({
      visibility: "hover",
      presentation: "minimal",
      rows: [{
        type: "active-linked-event-count",
        linkTypeId: "vessel-port-calls",
        linkedObjectTypeId: "PortCall",
        direction: "incoming"
      }],
      enableHeader: false,
      showMissingData: true,
      zoom: undefined
    });
  });

  it("drops an Event row that does not carry complete ontology identities", () => {
    expect(parseMapResourcePointLabelStyle({
      visibility: "always",
      rows: [{
        type: "active-linked-event-count",
        linkedObjectTypeId: "PortCall"
      }]
    }).rows).toEqual([{ type: "display-name" }]);
  });

  it("restores only the governed time-series property reference", () => {
    expect(parseMapResourcePointLabelStyle({
      visibility: "always",
      rows: [{
        type: "time-series-property",
        propertyId: " dissolved-oxygen ",
        samples: [{ timestamp: "2026-07-28T00:00:00.000Z", value: 6.2 }]
      }]
    }).rows).toEqual([{
      type: "time-series-property",
      propertyId: "dissolved-oxygen"
    }]);
  });

  it("restores the current official Series label row", () => {
    expect(parseMapResourcePointLabelStyle({
      visibility: "always",
      rows: [{ type: "series", propertyId: " dissolved-oxygen " }]
    }).rows).toEqual([{
      type: "series",
      propertyId: "dissolved-oxygen"
    }]);
  });

  it("restores bounded row presentation without accepting unrelated payload", () => {
    expect(parseMapResourcePointLabelStyle({
      visibility: "always",
      rows: [{
        type: "property",
        propertyId: " status ",
        displayName: " Pond state ",
        showTitle: true,
        html: "<script>ignored</script>"
      }]
    }).rows).toEqual([{
      type: "property",
      propertyId: "status",
      displayName: "Pond state",
      showTitle: true
    }]);
  });

  it("restores a complete versioned Function reference without persisted outputs", () => {
    expect(parseMapResourcePointLabelStyle({
      visibility: "always",
      rows: [{
        type: "function",
        valueSource: {
          type: "function",
          functionId: "shrimp-risk-score",
          version: "2.1.0",
          objectInputId: "ponds",
          outputId: "riskByPond",
          identityPath: "objectId",
          values: { "pond-1": 0.92 }
        }
      }]
    }).rows).toEqual([{
      type: "function",
      valueSource: {
        type: "function",
        functionId: "shrimp-risk-score",
        version: "2.1.0",
        objectInputId: "ponds",
        outputId: "riskByPond",
        identityPath: "objectId"
      }
    }]);
  });
});
