import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ActionTypeRegistryResponse } from "#shared/actions";
import type {
  MarketplaceProductAuthoringRequest
} from "#shared/marketplace";
import type { PlatformModelResourceRegistryResponse } from "#shared/model-resources";
import type { OntologyRegistryResponse } from "#shared/ontology";
import {
  marketplaceProductResourceOutputOptions,
  previewMarketplaceProduct
} from "../products/marketplace_product_authoring.js";

describe("Marketplace manual product outputs", () => {
  it("packages an explicitly selected Ontology object without a Workshop app", () => {
    const preview = previewMarketplaceProduct(
      request({ ontologyObjectTypeIds: ["Port"] }),
      [],
      { actionTypes: [] } as unknown as ActionTypeRegistryResponse,
      ontologyRegistry()
    );

    assert.equal(preview.validation.ok, true, preview.validation.issues.join(" "));
    assert.deepEqual(preview.product.content.workshopModules, []);
    assert.deepEqual(
      preview.product.content.ontologyObjects.map((item) => item.definition.id),
      ["Port"]
    );
    assert.deepEqual(preview.dependencies.ontologyObjectTypeIds, ["Port"]);
  });

  it("exposes project registry resources as sorted output options", () => {
    const options = marketplaceProductResourceOutputOptions(
      {
        actionTypes: [{
          id: "inspect_port",
          title: "Inspect port",
          description: "Review a port record.",
          icon: "clipboard",
          objectTypes: [],
          ontology: {
            primaryObjectType: "",
            affectedObjectTypes: [],
            effectObjectTypes: []
          },
          parameters: [],
          effects: []
        }]
      } as unknown as ActionTypeRegistryResponse,
      ontologyRegistry()
    );

    assert.deepEqual(options.actionTypes[0], {
      id: "inspect_port",
      kind: "action_type",
      label: "Inspect port",
      description: "Review a port record.",
      icon: "clipboard",
      ontologyObjectTypeIds: []
    });
    assert.equal(options.ontologyObjectTypes[0]?.id, "Port");
  });

  it("exposes governed model outputs without copying endpoint credentials", () => {
    const options = marketplaceProductResourceOutputOptions(
      undefined,
      undefined,
      {
        ok: true,
        kind: "model_resource_registry",
        generatedAt: "2026-08-07T00:00:00.000Z",
        assets: [{
          assetId: "quality-chat",
          displayName: "Quality Chat",
          kind: "chat",
          provider: "openai_compatible",
          providerModel: "quality-chat-v1",
          capabilities: ["chat"],
          status: "enabled",
          scope: { type: "organization", id: "org-quality" },
          source: { kind: "aip_control", id: "aip-control" },
          updatedAt: "2026-08-07T00:00:00.000Z"
        }],
        endpoints: [{
          endpointId: "quality-chat-endpoint",
          assetId: "quality-chat",
          displayName: "Quality Chat endpoint",
          protocol: "openai_chat",
          provider: "openai_compatible",
          apiBase: "https://models.example.test/v1",
          apiPath: "/chat/completions",
          authMode: "bearer_secret_ref",
          credentialRefs: [{ kind: "platform_secret_ref", ref: "must-not-ship" }],
          status: "enabled",
          source: { kind: "aip_control", id: "aip-control" },
          updatedAt: "2026-08-07T00:00:00.000Z"
        }]
      } as PlatformModelResourceRegistryResponse
    );

    assert.equal(options.models.length, 1);
    assert.equal(options.models[0]?.model?.providerConnectionId, undefined);
    assert.equal(options.models[0]?.model?.apiBase, "https://models.example.test/v1");
    assert.equal(JSON.stringify(options.models[0]).includes("must-not-ship"), false);
  });
});

function request(
  outputs: Pick<
    MarketplaceProductAuthoringRequest,
    "manualActionTypeIds" | "ontologyObjectTypeIds"
  >
): MarketplaceProductAuthoringRequest {
  return {
    productId: "port-product",
    storeId: "local",
    name: "Port product",
    summary: "Portable port resources",
    description: "Portable port resources for governed installation.",
    category: "Operations",
    version: "1.0.0",
    releaseChannel: "stable",
    installationMode: "production",
    icon: "applications",
    tags: [],
    builder: "Foundry DevOps",
    workshopAppIds: [],
    ...outputs
  };
}

function ontologyRegistry(): OntologyRegistryResponse {
  return {
    objectTypes: [{
      id: "Port",
      label: { default: "Port" },
      description: { default: "A governed port object." },
      category: "Operations",
      primaryKey: "portId",
      displayField: "name",
      dataSources: ["port-dataset"],
      properties: [{
        id: "portId",
        label: "Port ID",
        type: "string",
        sourceField: "port_id"
      }],
      tools: []
    }],
    dataSources: [{
      id: "port-dataset",
      label: "Port dataset",
      kind: "dataset",
      status: "ready",
      description: "Port source",
      evidence: []
    }],
    sourceMappings: [{
      id: "port-source-mapping",
      label: "Port source mapping",
      description: "Port source mapping",
      sourceId: "port-source",
      artifactId: "port-artifact",
      entityId: "port-entity",
      dataSourceId: "port-dataset",
      fieldFingerprint: "port-fields-v1",
      status: "ready",
      targetObjectTypeId: "Port",
      fields: [{
        sourceField: "port_id",
        sourceType: "string",
        targetPropertyId: "portId",
        nullable: false
      }],
      evidence: []
    }]
  } as unknown as OntologyRegistryResponse;
}
