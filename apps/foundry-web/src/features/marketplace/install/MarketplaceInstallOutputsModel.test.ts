import { describe, expect, it } from "vitest";
import type { MarketplaceProduct } from "../../../shared/types";
import {
  filterMarketplaceInstallOutputs,
  groupMarketplaceInstallOutputs,
  marketplaceInstallOutputItems
} from "./MarketplaceInstallOutputsModel";

describe("Marketplace install outputs model", () => {
  it("builds configuration, upstream and warning details from packaged outputs", () => {
    const outputs = marketplaceInstallOutputItems(product());
    const vessel = outputs.find((output) => output.label === "Vessel");

    expect(outputs).toHaveLength(3);
    expect(vessel?.configuration).toContainEqual({ label: "Primary key", value: "vesselId" });
    expect(vessel?.upstream).toEqual(["maritime-source"]);
    expect(vessel?.warningKeys).toEqual(["marketplace.outputWarningStreaming"]);
  });

  it("filters and groups outputs without changing the source list", () => {
    const outputs = marketplaceInstallOutputItems(product());
    const filtered = filterMarketplaceInstallOutputs(outputs, "maritime", "ontologyObjects");
    const groups = groupMarketplaceInstallOutputs(filtered, "type");

    expect(filtered.map((output) => output.label)).toEqual(["Vessel"]);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.id).toBe("ontologyObjects");
    expect(outputs).toHaveLength(3);
  });

  it("uses the typed resource manifest when the API provides one", () => {
    const outputs = marketplaceInstallOutputItems({
      ...product(),
      resourceManifest: {
        schemaVersion: 1,
        resources: [{
          kind: "chatbot",
          resourceId: "shipment-chatbot",
          label: "Shipment chatbot",
          required: true,
          strategy: "agent_draft_registry",
          dependencies: [],
          agent: {
            id: "shipment-chatbot",
            agentType: "assist",
            displayName: "Shipment chatbot",
            description: "Shipment support chatbot",
            model: "shipment-model",
            instructions: "Answer shipment questions."
          }
        }, {
          kind: "workshop_module",
          resourceId: "shipment-app",
          label: "Shipment app",
          required: true,
          strategy: "metadata_only",
          dependencies: []
        }]
      }
    });

    expect(outputs.map((output) => output.kind)).toEqual(["chatbot", "workshop_module"]);
    expect(outputs[1]?.warningKeys).toEqual(["marketplace.outputWarningMetadataOnly"]);
    expect(outputs[0]?.configuration).toContainEqual({ label: "Materialization", value: "agent_draft_registry" });
    expect(outputs[0]?.configuration).toContainEqual({ label: "Publication", value: "Draft created; publish through Agent Studio review" });
  });

  it("shows model identity and fail-closed activation details", () => {
    const outputs = marketplaceInstallOutputItems({
      ...product(),
      resourceManifest: {
        schemaVersion: 1,
        resources: [{
          kind: "model",
          resourceId: "shipment-chat",
          label: "Shipment Chat",
          required: true,
          strategy: "model_resource_registry",
          dependencies: [],
          model: {
            id: "shipment-chat",
            kind: "chat",
            displayName: "Shipment Chat",
            provider: "openai_compatible",
            providerConnectionId: "shipment-provider",
            model: "shipment-chat-v1",
            capabilities: ["chat", "tools"]
          }
        }]
      }
    });

    expect(outputs[0]?.configuration).toContainEqual({ label: "Provider", value: "openai_compatible" });
    expect(outputs[0]?.configuration).toContainEqual({
      label: "Activation",
      value: "Registered disabled until AIP Control authorization"
    });
  });
});

function product(): MarketplaceProduct {
  return {
    productId: "maritime-kit",
    storeId: "local",
    name: "Maritime kit",
    version: "1.0.0",
    content: {
      ontologyObjects: [{
        datasourceMode: "streaming",
        definition: {
          id: "vessel",
          label: "Vessel",
          primaryKey: "vesselId",
          displayField: "name",
          properties: [{ id: "vesselId" }],
          dataSources: ["maritime-source"]
        }
      }],
      actionTypes: [],
      toolboxes: ["maritime-tools"],
      scenarios: [],
      codeTemplates: ["maritime-template"],
      dataSources: []
    },
    inputs: []
  } as unknown as MarketplaceProduct;
}
