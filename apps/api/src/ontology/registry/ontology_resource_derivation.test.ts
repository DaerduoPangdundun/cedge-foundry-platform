import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { OntologyRegistryResponse } from "#shared/ontology";
import { withDerivedOntologyResources } from "./ontology_resource_derivation.js";

describe("ontology resource derivation", () => {
  it("derives the full Ontology Manager auxiliary resource inventory from object metadata", () => {
    const ontology = withDerivedOntologyResources(ontologyRegistry());

    assert.deepEqual(ontology.groups?.map((group) => group.id), ["operations"]);
    assert.deepEqual(ontology.groups?.[0]?.objectTypeIds, ["Asset", "WorkOrder"]);

    const sharedStatus = ontology.sharedProperties?.find((property) => property.id === "shared-property:status");
    assert.ok(sharedStatus);
    assert.equal(sharedStatus.apiName, "status");
    assert.equal(sharedStatus.status, "ready");
    assert.deepEqual(sharedStatus.objectTypeIds, ["Asset", "WorkOrder"]);
    assert.deepEqual(sharedStatus.propertyIds, ["Asset.status", "WorkOrder.status"]);
    assert.deepEqual(sharedStatus.metadataFields, ["name", "description", "type", "renderHints"]);
    assert.deepEqual(sharedStatus.description, {
      default: "Shared property status is used by 2 object type(s).",
      translations: {
        "zh-CN": "共享属性 status 被 2 个对象类型使用。",
        "ja-JP": "共有プロパティ status は 2 個のオブジェクトタイプで使用されています。",
        "de-DE": "Die gemeinsame Eigenschaft status wird von 2 Objekttypen verwendet."
      }
    });

    assert.equal(ontology.groups?.[0]?.apiName, "operations");
    assert.equal(ontology.groups?.[0]?.searchable, true);
    assert.equal(ontology.groups?.[0]?.filterable, true);
    assert.equal(
      localizedText(ontology.groups?.[0]?.description, "zh-CN"),
      "包含 Operations 相关对象类型的本体分组。"
    );

    const workOrderInterface = ontology.interfaces?.find((item) => item.id === "work-order-resource");
    assert.ok(workOrderInterface);
    assert.equal(workOrderInterface.apiName, "workOrderResource");
    assert.deepEqual(workOrderInterface.implementedBy, ["WorkOrder"]);
    assert.ok(workOrderInterface.propertyRequirements?.some((property) => property.propertyId === "work_order_id" && property.required));

    const assetInterface = ontology.interfaces?.find((item) => item.id === "asset-resource");
    assert.ok(assetInterface?.linkTypeConstraints?.some((constraint) =>
      constraint.targetId === "WorkOrder" &&
      constraint.fulfilledByLinkTypeIds.includes("asset-work-order")
    ));

    const statusValueType = ontology.valueTypes?.find((item) => item.id === "value-type:asset-status");
    assert.ok(statusValueType);
    assert.equal(statusValueType.apiName, "assetStatus");
    assert.equal(statusValueType.version, "v1");
    assert.equal(statusValueType.previewValue, "active");
    assert.deepEqual(statusValueType.constraints, ["enum:active|retired|maintenance"]);
    assert.deepEqual(statusValueType.constraintDefinitions?.map((constraint) => constraint.kind), ["enum"]);
    assert.deepEqual(statusValueType.usedByProperties, ["Asset.status", "WorkOrder.status"]);

    assert.deepEqual(ontology.ontologyCodeRepositories?.map((repository) => repository.id), ["ontology-as-code:active-registry"]);
    assert.equal(ontology.ontologyCodeRepositories?.[0]?.status, "ready");
    assert.equal(
      localizedText(ontology.ontologyCodeRepositories?.[0]?.label, "zh-CN"),
      "当前本体注册表"
    );
    assert.deepEqual(ontology.ontologyCodeRepositories?.[0]?.filePaths, [
      "object-types/Asset.json",
      "object-types/WorkOrder.json"
    ]);
    assert.deepEqual(ontology.ontologyCodeRepositories?.[0]?.ontologyImports, {
      objectTypeIds: ["Asset", "WorkOrder"],
      linkTypeIds: ["asset-work-order"],
      interfaceIds: ["asset-resource", "work-order-resource"]
    });

    assert.equal(ontology.summary.sharedProperties, ontology.sharedProperties?.length);
    assert.equal(ontology.summary.groups, ontology.groups?.length);
    assert.equal(ontology.summary.interfaces, ontology.interfaces?.length);
    assert.equal(ontology.summary.valueTypes, ontology.valueTypes?.length);
    assert.equal(ontology.summary.ontologyCodeRepositories, ontology.ontologyCodeRepositories?.length);
  });

  it("marks ontology code repositories blocked when the active registry validation fails", () => {
    const ontology = withDerivedOntologyResources(ontologyRegistry({ validationOk: false }));

    assert.equal(ontology.ontologyCodeRepositories?.[0]?.status, "blocked");
  });

  it("keeps the active Ontology as Code repository synchronized with the current registry", () => {
    const registry = ontologyRegistry();
    registry.ontologyCodeRepositories = [{
      id: "ontology-as-code:active-registry",
      apiName: "activeOntologyRegistry",
      label: { default: "Curated active registry" },
      description: { default: "Previously persisted registry snapshot." },
      repositoryId: "stale-root",
      branch: "legacy",
      source: "foundry_config",
      filePaths: ["object-types/Asset.json"],
      ontologyImports: {
        objectTypeIds: ["Asset"],
        linkTypeIds: [],
        interfaceIds: ["asset-resource"]
      },
      status: "partial"
    }];

    const activeRegistry = withDerivedOntologyResources(registry).ontologyCodeRepositories?.[0];

    assert.equal(localizedText(activeRegistry?.label, "en-US"), "Curated active registry");
    assert.equal(activeRegistry?.repositoryId, "config/ontology");
    assert.equal(activeRegistry?.branch, "main");
    assert.equal(activeRegistry?.source, "foundry_config");
    assert.equal(activeRegistry?.status, "ready");
    assert.deepEqual(activeRegistry?.filePaths, [
      "object-types/Asset.json",
      "object-types/WorkOrder.json"
    ]);
    assert.deepEqual(activeRegistry?.ontologyImports, {
      objectTypeIds: ["Asset", "WorkOrder"],
      linkTypeIds: ["asset-work-order"],
      interfaceIds: ["asset-resource", "work-order-resource"]
    });
  });

  it("derives shared interface contracts from compatible property intersections", () => {
    const registry = ontologyRegistry();
    registry.objectTypes[0]!.interfaces = ["shared-resource"];
    registry.objectTypes[1]!.interfaces = ["shared-resource"];

    const sharedInterface = withDerivedOntologyResources(registry).interfaces
      ?.find((item) => item.id === "shared-resource");

    assert.deepEqual(sharedInterface?.implementedBy, ["Asset", "WorkOrder"]);
    assert.deepEqual(sharedInterface?.propertyIds, ["status"]);
    assert.deepEqual(sharedInterface?.propertyRequirements?.map((requirement) => ({
      propertyId: requirement.propertyId,
      required: requirement.required,
      sharedPropertyId: requirement.sharedPropertyId,
      valueTypeId: requirement.valueTypeId
    })), [{
      propertyId: "status",
      required: false,
      sharedPropertyId: "shared-property:status",
      valueTypeId: "value-type:asset-status"
    }]);
    assert.deepEqual(sharedInterface?.linkTypeConstraints, []);
  });

  it("does not derive a shared interface from the generic custom category", () => {
    const registry = ontologyRegistry();
    registry.objectTypes = registry.objectTypes.map(({ interfaces: _interfaces, ...objectType }) => ({
      ...objectType,
      category: "custom"
    }));

    const ontology = withDerivedOntologyResources(registry);

    assert.deepEqual(ontology.interfaces, []);
  });

  it("blocks a derived value type when consumers declare incompatible constraints", () => {
    const registry = ontologyRegistry();
    registry.objectTypes[1]!.properties[1]!.enumValues = ["active", "retired"];

    const status = withDerivedOntologyResources(registry).valueTypes
      ?.find((item) => item.id === "value-type:asset-status");

    assert.equal(status?.status, "blocked");
    assert.deepEqual(status?.constraints, [
      "enum:active|retired|maintenance",
      "enum:active|retired"
    ]);
    assert.deepEqual(status?.usedByProperties, ["Asset.status", "WorkOrder.status"]);
  });

  it("preserves derived usage facts when explicit metadata overlays the same resource", () => {
    const registry = ontologyRegistry();
    registry.sharedProperties = [{
      id: "shared-property:status",
      apiName: "status",
      label: { default: "Lifecycle status" },
      description: { default: "Curated lifecycle metadata." },
      type: "enum",
      objectTypeIds: ["ExternalAsset"],
      propertyIds: ["ExternalAsset.status"],
      requiredCount: 1,
      status: "ready"
    }];
    registry.groups = [{
      id: "Operations",
      apiName: "operations",
      label: { default: "Operations" },
      description: { default: "Curated operations group." },
      objectTypeIds: ["ExternalAsset"],
      searchable: false,
      filterable: true,
      status: "ready"
    }];
    registry.interfaces = [{
      id: "asset-resource",
      apiName: "assetResource",
      label: { default: "Asset resource" },
      description: { default: "Curated asset contract." },
      propertyIds: ["external_id"],
      actionTypeIds: ["inspect-external-asset"],
      implementedBy: ["ExternalAsset"],
      status: "ready"
    }];
    registry.valueTypes = [{
      id: "value-type:asset-status",
      apiName: "assetStatus",
      label: { default: "Asset status" },
      description: { default: "Curated status values." },
      version: "v2",
      baseType: "enum",
      constraints: ["enum:active|retired|maintenance|unknown"],
      usedByProperties: ["ExternalAsset.status"],
      status: "ready"
    }];

    const ontology = withDerivedOntologyResources(registry);
    const sharedStatus = ontology.sharedProperties?.find((item) => item.id === "shared-property:status");
    assert.deepEqual(sharedStatus?.objectTypeIds, ["Asset", "WorkOrder"]);
    assert.deepEqual(sharedStatus?.propertyIds, ["Asset.status", "WorkOrder.status"]);
    assert.equal(localizedText(sharedStatus?.description, "en-US"), "Curated lifecycle metadata.");

    const operations = ontology.groups?.find((item) => item.id === "operations");
    assert.equal(ontology.groups?.filter((item) => item.id === "operations").length, 1);
    assert.deepEqual(operations?.objectTypeIds, ["Asset", "WorkOrder", "ExternalAsset"]);
    assert.equal(operations?.searchable, false);

    const assetInterface = ontology.interfaces?.find((item) => item.id === "asset-resource");
    assert.deepEqual(assetInterface?.implementedBy, ["Asset", "ExternalAsset"]);
    assert.ok(assetInterface?.propertyIds.includes("asset_id"));
    assert.ok(assetInterface?.propertyIds.includes("status"));
    assert.ok(assetInterface?.propertyIds.includes("external_id"));
    assert.deepEqual(assetInterface?.actionTypeIds, ["inspect-external-asset"]);

    const statusValueType = ontology.valueTypes?.find((item) => item.id === "value-type:asset-status");
    assert.deepEqual(statusValueType?.usedByProperties, [
      "Asset.status",
      "WorkOrder.status"
    ]);
    assert.equal(statusValueType?.version, "v2");
    assert.deepEqual(statusValueType?.constraints, ["enum:active|retired|maintenance|unknown"]);
  });

  it("refreshes a previously generated shared-property description when usage changes", () => {
    const registry = ontologyRegistry();
    registry.sharedProperties = [{
      id: "status",
      apiName: "status",
      label: { default: "Status" },
      description: {
        default: "Shared property status is used by 1 object type(s).",
        translations: {
          "zh-CN": "共享属性 status 被 1 个对象类型使用。",
          "ja-JP": "共有プロパティ status は 1 個のオブジェクトタイプで使用されています。",
          "de-DE": "Die gemeinsame Eigenschaft status wird von 1 Objekttypen verwendet."
        }
      },
      type: "string",
      objectTypeIds: ["Asset"],
      propertyIds: ["Asset.status"],
      requiredCount: 1,
      status: "ready"
    }];

    const status = withDerivedOntologyResources(registry).sharedProperties
      ?.find((item) => item.id === "shared-property:status");

    assert.equal(localizedText(status?.description, "en-US"), "Shared property status is used by 2 object type(s).");
    assert.equal(localizedText(status?.description, "zh-CN"), "共享属性 status 被 2 个对象类型使用。");
  });
});

function localizedText(
  value: string | { default: string; translations?: Record<string, string> } | undefined,
  locale: string
): string | undefined {
  if (typeof value === "string") return value;
  return value?.translations?.[locale] ?? value?.default;
}

function ontologyRegistry({ validationOk = true }: { validationOk?: boolean } = {}): OntologyRegistryResponse {
  return {
    ok: validationOk,
    kind: "ontology_registry",
    generatedAt: "2026-06-19T00:00:00.000Z",
    version: "test-v1",
    summary: {
      nodeTypes: 2,
      linkTypes: 0,
      dataSources: 1,
      queryPatterns: 0,
      implementedLinks: 0,
      sampleNodes: 12
    },
    objectTypes: [
      {
        id: "Asset",
        label: { default: "Asset" },
        description: { default: "Asset registry" },
        category: "operations",
        primaryKey: "asset_id",
        displayField: "name",
        dataSources: ["source.assets"],
        groups: ["operations"],
        interfaces: ["asset-resource"],
        properties: [
          { id: "asset_id", label: { default: "Asset id" }, type: "string", required: true },
          {
            id: "status",
            label: { default: "Status" },
            type: "enum",
            enumValues: ["active", "retired", "maintenance"],
            sharedPropertyId: "shared-property:status",
            valueTypeId: "value-type:asset-status"
          }
        ],
        tools: [],
        sampleCount: 4
      },
      {
        id: "WorkOrder",
        label: { default: "Work order" },
        description: { default: "Work order registry" },
        category: "operations",
        primaryKey: "work_order_id",
        displayField: "name",
        dataSources: ["source.assets"],
        groups: ["operations"],
        interfaces: ["work-order-resource"],
        properties: [
          { id: "work_order_id", label: { default: "Work order id" }, type: "string", required: true },
          {
            id: "status",
            label: { default: "Status" },
            type: "enum",
            enumValues: ["active", "retired", "maintenance"],
            sharedPropertyId: "status",
            valueTypeId: "value-type:asset-status"
          }
        ],
        tools: [],
        sampleCount: 8
      }
    ],
    links: [{
      id: "asset-work-order",
      label: { default: "Asset work orders" },
      from: "Asset",
      to: "WorkOrder",
      cardinality: "one_to_many",
      description: { default: "Work orders for an asset" },
      dataSources: ["source.assets"],
      resolverTools: [],
      implemented: true
    }],
    dataSources: [{
      id: "source.assets",
      label: { default: "Assets" },
      kind: "uploaded-dataset",
      status: "ready",
      description: { default: "Assets source" },
      evidence: []
    }],
    sourceMappings: [],
    queryPatterns: [],
    configuration: {
      configured: true,
      root: "config/ontology",
      mode: "configured_overlay",
      files: [
        { path: "object-types/Asset.json", loaded: true, bytes: 100 },
        { path: "object-types/WorkOrder.json", loaded: true, bytes: 120 }
      ],
      validation: {
        ok: validationOk,
        errors: validationOk ? [] : ["Invalid ontology overlay."],
        warnings: []
      }
    },
    governance: {
      configurable: true,
      graphDatabase: true,
      versionedDefinitions: true,
      approvalRequiredForChanges: true,
      notes: []
    },
    gaps: [],
    nextActions: []
  };
}
