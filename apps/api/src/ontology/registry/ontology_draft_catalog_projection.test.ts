import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { FoundryConfigDraftRecord } from "#shared/foundry-config";
import type { OntologyRegistryResponse } from "#shared/ontology";
import {
  ontologyDraftObjectTypesForCatalog,
  ontologyDraftResourcesForCatalog
} from "./ontology_draft_catalog_projection.js";

describe("Ontology draft catalog projection", () => {
  it("projects only validated active drafts from the requested project", () => {
    const result = ontologyDraftObjectTypesForCatalog(emptyRegistry(), [
      draft("project-hk", "validated", true, "HongKongSchool"),
      draft("project-hk", "draft", false, "InvalidSchool"),
      draft("project-sg", "validated", true, "SingaporeSchool"),
      draft("project-hk", "rejected", true, "RejectedSchool")
    ], "project-hk");

    assert.deepEqual(result.map((objectType) => objectType.id), ["HongKongSchool"]);
    assert.equal(result[0]?.spatial?.pointBindings[0]?.bindingId, "school-position");
  });

  it("keeps the published registry immutable while previewing a draft update", () => {
    const registry = emptyRegistry();
    registry.objectTypes.push({
      id: "HongKongSchool",
      projectId: "project-hk",
      label: { default: "Published school" },
      description: { default: "Published" },
      category: "entity",
      primaryKey: "id",
      displayField: "id",
      dataSources: [],
      properties: [{ id: "id", label: { default: "ID" }, type: "string" }],
      tools: []
    });
    const result = ontologyDraftObjectTypesForCatalog(
      registry,
      [draft("project-hk", "validated", true, "HongKongSchool")],
      "project-hk"
    );

    assert.equal(result[0]?.label, "Hong Kong School draft");
    const publishedLabel = registry.objectTypes[0]?.label;
    assert.equal(typeof publishedLabel === "object" ? publishedLabel.default : publishedLabel, "Published school");
    assert.equal(registry.objectTypes[0]?.spatial, undefined);
  });

  it("projects only validated relationship drafts from the requested project", () => {
    const registry = emptyRegistry();
    const result = ontologyDraftResourcesForCatalog(registry, [
      relationshipDraft("project-hk", "validated", true, "school-master"),
      relationshipDraft("project-sg", "validated", true, "cross-project"),
      relationshipDraft("project-hk", "draft", false, "invalid-link"),
      relationshipDraft("project-hk", "rejected", true, "rejected-link")
    ], "project-hk");

    assert.deepEqual(result.objectTypes, []);
    assert.deepEqual(result.links.map((link) => link.id), ["school-master"]);
    assert.equal(result.links[0]?.projectId, "project-hk");
    assert.equal(result.links[0]?.implemented, false);
    assert.deepEqual(registry.links, []);
  });
});

function relationshipDraft(
  projectId: string,
  status: FoundryConfigDraftRecord["status"],
  validationOk: boolean,
  id: string
): FoundryConfigDraftRecord {
  return {
    draftId: `draft-link-${id}`,
    kind: "ontology",
    title: id,
    status,
    createdAt: "2026-08-08T00:00:00.000Z",
    updatedAt: "2026-08-08T00:00:00.000Z",
    createdBy: "test",
    projectId,
    projectBinding: { projectId },
    payload: {
      projectId,
      links: [{
        id,
        projectId,
        projectBinding: { projectId },
        label: id,
        from: "HongKongSchoolSubset",
        to: "HongKongSchool",
        joinMethod: "property",
        cardinality: "many_to_one",
        sourceProperty: "schoolId",
        targetProperty: "schoolId",
        unresolvedTargetPolicy: "omit",
        description: "Validated preview relationship",
        dataSources: [],
        resolverTools: [],
        implemented: false
      }]
    },
    notes: [],
    validation: {
      ok: validationOk,
      checkedAt: "2026-08-08T00:00:00.000Z",
      errors: validationOk ? [] : ["invalid"],
      warnings: []
    }
  };
}

function draft(
  projectId: string,
  status: FoundryConfigDraftRecord["status"],
  validationOk: boolean,
  id: string
): FoundryConfigDraftRecord {
  return {
    draftId: `draft-${id}`,
    kind: "ontology",
    title: id,
    status,
    createdAt: "2026-08-08T00:00:00.000Z",
    updatedAt: "2026-08-08T00:00:00.000Z",
    createdBy: "test",
    projectId,
    projectBinding: { projectId },
    payload: {
      projectId,
      objectTypes: [{
        id,
        projectId,
        label: `${id === "HongKongSchool" ? "Hong Kong School" : id} draft`,
        description: "Draft",
        category: "entity",
        primaryKey: "id",
        displayField: "id",
        dataSources: [],
        properties: [
          { id: "id", label: "ID", type: "string" },
          { id: "longitude", label: "Longitude", type: "double" },
          { id: "latitude", label: "Latitude", type: "double" }
        ],
        spatial: { pointBindings: [{
          bindingId: "school-position",
          longitudePropertyId: "longitude",
          latitudePropertyId: "latitude",
          spatialReference: { srid: 4326, axisOrder: "longitude_latitude" }
        }] },
        tools: []
      }]
    },
    notes: [],
    validation: {
      ok: validationOk,
      checkedAt: "2026-08-08T00:00:00.000Z",
      errors: validationOk ? [] : ["invalid"],
      warnings: []
    }
  };
}

function emptyRegistry(): OntologyRegistryResponse {
  return {
    ok: true,
    kind: "ontology_registry",
    generatedAt: "2026-08-08T00:00:00.000Z",
    version: "test",
    objectTypes: [],
    links: [],
    dataSources: [],
    sourceMappings: [],
    queryPatterns: [],
    sharedProperties: [],
    groups: [],
    interfaces: [],
    valueTypes: [],
    ontologyCodeRepositories: [],
    summary: { nodeTypes: 0, linkTypes: 0, dataSources: 0, queryPatterns: 0, implementedLinks: 0, sampleNodes: 0 },
    configuration: {
      configured: true,
      mode: "configured_overlay",
      root: "test",
      files: [],
      validation: { ok: true, errors: [], warnings: [] }
    },
    governance: { configurable: true, graphDatabase: false, versionedDefinitions: true, approvalRequiredForChanges: true, notes: [] },
    gaps: [],
    nextActions: []
  };
}
