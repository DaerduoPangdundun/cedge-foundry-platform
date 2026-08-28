import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DATA_CONNECTION_MIRROR_ONTOLOGY_DATA_SOURCE_ID
} from "../../data_connection/storage/mirror_dataset_object_projection.js";
import {
  CREO_RUNTIME_ONTOLOGY_DATA_SOURCE_ID,
  MATLAB_RUNTIME_ONTOLOGY_DATA_SOURCE_ID
} from "../../data_connection/connectors/runtime_ontology_data_sources.js";
import {
  AIP_LOGIC_INCIDENT_ACTION_TYPE_ID,
  AIP_LOGIC_INCIDENT_OBJECT_TYPE_ID,
  createEmptyFoundryOntologyRegistry
} from "./foundry_platform_ontology.js";
import {
  FOUNDRY_PLATFORM_TENANT,
  foundryPlatformAipLogicActionTypes,
  foundryPlatformRuntimePreset
} from "./foundry_platform_runtime.js";

describe("Foundry platform runtime ontology registry", () => {
  it("binds the production preset to an explicit tenant scope", () => {
    assert.deepEqual(FOUNDRY_PLATFORM_TENANT, {
      organizationId: "platform",
      spaceId: "platform-default"
    });
  });

  it("keeps the baseline ontology source-neutral until source plugins contribute semantics", () => {
    const registry = createEmptyFoundryOntologyRegistry("foundry-platform-test");
    const objectTypeIds = new Set(registry.objectTypes.map((objectType) => objectType.id));
    const linkIds = new Set(registry.links.map((link) => link.id));
    const dataSourceIds = new Set(registry.dataSources.map((source) => source.id));

    assert.equal(dataSourceIds.has("local-platform"), true);
    assert.equal(dataSourceIds.has("platform-model-registry"), true);
    assert.equal(dataSourceIds.has(CREO_RUNTIME_ONTOLOGY_DATA_SOURCE_ID), true);
    assert.equal(dataSourceIds.has(MATLAB_RUNTIME_ONTOLOGY_DATA_SOURCE_ID), true);
    assert.equal(dataSourceIds.has(DATA_CONNECTION_MIRROR_ONTOLOGY_DATA_SOURCE_ID), true);
    assert.equal(dataSourceIds.has("aip-logic-action-demo"), true);
    assert.equal(objectTypeIds.has("DataConnectionMirroredRow"), false);
    assert.equal(registry.queryPatterns.some((query) => query.id === "data-connection-mirrored-row-review"), false);
    assert.equal(objectTypeIds.has(AIP_LOGIC_INCIDENT_OBJECT_TYPE_ID), true);
    assert.equal(objectTypeIds.has("OsdkSupplier"), true);
    assert.equal(objectTypeIds.has("OsdkDeliveryLog"), true);
    assert.equal(objectTypeIds.has("OsdkIngredient"), true);
    for (const linkId of ["OsdkSupplier.deliveries", "OsdkSupplier.ingredients"]) {
      const link = registry.links.find((candidate) => candidate.id === linkId);
      assert.equal(link?.fromSide?.objectTypeId, link?.from, linkId);
      assert.equal(link?.toSide?.objectTypeId, link?.to, linkId);
      assert.ok(link?.fromSide?.pluralDisplayName, linkId);
      assert.ok(link?.toSide?.pluralDisplayName, linkId);
    }
    assert.equal(dataSourceIds.has("ontology/windchill"), false);
    assert.equal(objectTypeIds.has("WindchillPart"), false);
    assert.equal(linkIds.has("windchill-bom-child-part"), false);
    assert.equal(registry.summary.nodeTypes, registry.objectTypes.length);
    assert.equal(registry.summary.linkTypes, registry.links.length);
    assert.equal(registry.summary.queryPatterns, registry.queryPatterns.length);
  });

  it("registers the AIP Logic tool-use demo action as a proposal-first object action", () => {
    const action = foundryPlatformAipLogicActionTypes().find((candidate) => candidate.id === AIP_LOGIC_INCIDENT_ACTION_TYPE_ID);

    assert.ok(action);
    assert.deepEqual(action.objectTypes, [AIP_LOGIC_INCIDENT_OBJECT_TYPE_ID]);
    assert.equal(action.executionMode, "executor_v0");
    assert.equal(action.approvalRequired, true);
    assert.deepEqual(action.parameters.map((parameter) => parameter.id), ["reportText"]);
    assert.equal(action.effects[0]?.target, "logic.createFlightTrainingIncidentReportWithAip");
  });

  it("publishes platform preset and ontology labels with Chinese and Japanese text", () => {
    const registry = createEmptyFoundryOntologyRegistry("foundry-platform-test");
    const localPlatform = registry.dataSources.find((source) => source.id === "local-platform");
    const logicDemo = registry.dataSources.find((source) => source.id === "aip-logic-action-demo");
    const incidentReport = registry.objectTypes.find((objectType) => objectType.id === AIP_LOGIC_INCIDENT_OBJECT_TYPE_ID);
    const incidentReview = registry.queryPatterns.find((query) => query.id === "flight-training-incident-action-review");

    assertLocalized(foundryPlatformRuntimePreset.title);
    assertLocalized(foundryPlatformRuntimePreset.description);
    assertLocalized(localPlatform?.label);
    assertLocalized(localPlatform?.description);
    assertLocalized(logicDemo?.label);
    assertLocalized(logicDemo?.description);
    assertLocalized(incidentReport?.label);
    assertLocalized(incidentReport?.description);
    assertLocalized(incidentReport?.properties.find((property) => property.id === "primaryKey")?.label);
    assertLocalized(incidentReview?.label);
    assertLocalized(incidentReview?.description);
  });

});

function assertLocalized(value: unknown): void {
  assert.equal(typeof value, "object");
  assert.notEqual(value, null);
  const translations = (value as { translations?: Record<string, string> }).translations;
  const zhCN = translations?.["zh-CN"];
  const jaJP = translations?.["ja-JP"];
  assert.ok(typeof zhCN === "string");
  assert.ok(typeof jaJP === "string");
  assert.notEqual(zhCN.trim(), "");
  assert.notEqual(jaJP.trim(), "");
}
