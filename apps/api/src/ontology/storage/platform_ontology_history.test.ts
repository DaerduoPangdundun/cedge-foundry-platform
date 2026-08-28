import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { OntologyObjectTypeDefinition, OntologyRegistryResponse } from "#shared/ontology";
import type { PlatformFoundryConfigService, PlatformOntologyService } from "../../core/runtime/platform_runtime_services.js";
import type { FoundryConfigDraftRecord } from "../../platform/foundry-config/foundry_config_types.js";
import { historicalOntologySourceForDefinition, ontologyRegistryForScopeAt } from "./platform_ontology_history.js";

describe("historical Ontology registry", () => {
  it("selects immutable object type publications, honors deletion, and never falls back to the current registry", async () => {
    const v1 = objectTypeDraft("2026-07-03T00:01:00.000Z", "v1", "historicalName", "Historical vessel v1");
    const deletion: FoundryConfigDraftRecord = {
      draftId: "delete-vessel",
      kind: "ontology",
      title: "Delete Vessel",
      status: "published",
      createdAt: "2026-07-03T00:02:00.000Z",
      updatedAt: "2026-07-03T00:02:00.000Z",
      createdBy: "tester",
      publishedAt: "2026-07-03T00:02:00.000Z",
      publishedVersion: "v1",
      projectId: "project-one",
      payload: { projectId: "project-one", deletedObjectTypes: ["Vessel"] },
      notes: []
    };
    const v2 = objectTypeDraft("2026-07-03T00:03:00.000Z", "v2", "callsign", "Historical vessel v2");
    const semanticDraft: FoundryConfigDraftRecord = {
      draftId: "vessel-semantics",
      kind: "ontology",
      title: "Vessel semantics",
      status: "published",
      createdAt: "2026-07-03T00:03:00.000Z",
      updatedAt: "2026-07-03T00:03:00.000Z",
      createdBy: "tester",
      publishedAt: "2026-07-03T00:03:00.000Z",
      publishedVersion: "semantic-v1",
      projectId: "project-one",
      payload: {
        projectId: "project-one",
        links: [{ id: "vessel_related_to_vessel", label: "Related vessel", description: "Historical self-link", from: "Vessel", to: "Vessel", cardinality: "many_to_many", dataSources: [], resolverTools: [], implemented: true }],
        queryPatterns: [{ id: "related_vessels", label: "Related vessels", description: "Traverse related vessels", startTypes: ["Vessel"], traverses: ["vessel_related_to_vessel"], tools: [], scenarioIds: [], status: "ready" }]
      },
      notes: []
    };
    const requests: Array<Parameters<NonNullable<PlatformFoundryConfigService["listPublishedDrafts"]>>[0]> = [];
    const foundryConfig = {
      listPublishedDrafts: async (
        options: Parameters<NonNullable<PlatformFoundryConfigService["listPublishedDrafts"]>>[0]
      ) => {
        requests.push(options);
        const records = options.kind === "ontology" ? [semanticDraft, deletion] : [v2, v1];
        return records.filter((record) => !options.publishedAtTo || record.publishedAt! <= options.publishedAtTo);
      }
    } as unknown as PlatformFoundryConfigService;
    const ontology = { registry: () => currentRegistry() } as PlatformOntologyService;
    const scope = { projectId: "project-one", resourceId: "workshop-one", resourceType: "runtime-workshop" };

    const before = await ontologyRegistryForScopeAt({ ontology, foundryConfig }, scope, "2026-07-03T00:00:30Z");
    const atV1 = await ontologyRegistryForScopeAt({ ontology, foundryConfig }, scope, "2026-07-03T00:01:30Z");
    const afterDeletion = await ontologyRegistryForScopeAt({ ontology, foundryConfig }, scope, "2026-07-03T00:02:30Z");
    const atV2 = await ontologyRegistryForScopeAt({ ontology, foundryConfig }, scope, "2026-07-03T00:03:30Z");

    assert.deepEqual(before.registry?.objectTypes, []);
    assert.equal(atV1.registry?.objectTypes[0]?.displayField, "historicalName");
    assert.equal(atV1.registry?.objectTypes[0]?.label, "Historical vessel v1");
    assert.equal(atV1.sources[0]?.publishedVersion, "v1");
    assert.deepEqual(afterDeletion.registry?.objectTypes, []);
    assert.equal(atV2.registry?.objectTypes[0]?.displayField, "callsign");
    assert.equal(atV2.registry?.objectTypes[0]?.label, "Historical vessel v2");
    assert.equal(atV2.sources[0]?.publishedVersion, "v2");
    assert.equal(atV2.registry?.links[0]?.id, "vessel_related_to_vessel");
    assert.equal(atV2.registry?.queryPatterns[0]?.id, "related_vessels");
    assert.equal(historicalOntologySourceForDefinition(atV2, "link", atV2.registry!.links[0]!)?.publishedVersion, "semantic-v1");
    assert.equal(historicalOntologySourceForDefinition(atV2, "query_pattern", atV2.registry!.queryPatterns[0]!)?.publishedVersion, "semantic-v1");
    assert.notEqual(atV1.registry?.objectTypes[0]?.displayField, currentRegistry().objectTypes[0]?.displayField);
    assert.equal(requests.every((request) => request.projectId === "project-one" && !request.resourceId && !request.resourceType), true);
    assert.equal(requests.every((request) => Boolean(request.publishedAtTo)), true);
  });

  it("returns unavailable when immutable publication infrastructure is absent", async () => {
    const result = await ontologyRegistryForScopeAt(
      { ontology: { registry: () => currentRegistry() } as PlatformOntologyService },
      { projectId: "project-one" },
      "2026-07-03T00:01:30Z"
    );
    assert.equal(result.registry, undefined);
    assert.equal(result.coverage, "unavailable");
    assert.match(result.diagnostics.join("\n"), /current Ontology definitions were not used/);
  });
});

function objectTypeDraft(
  publishedAt: string,
  publishedVersion: string,
  displayField: string,
  label: string
): FoundryConfigDraftRecord {
  return {
    draftId: "vessel-object-type",
    kind: "ontology_object_type",
    title: label,
    status: "published",
    createdAt: "2026-07-03T00:00:00.000Z",
    updatedAt: publishedAt,
    createdBy: "tester",
    publishedAt,
    publishedVersion,
    projectId: "project-one",
    payload: {
      id: "Vessel",
      label,
      description: label,
      category: "maritime",
      primaryKey: "id",
      displayField,
      projectId: "project-one",
      dataSources: [],
      properties: [
        { id: "id", label: "ID", type: "string", required: true },
        { id: displayField, label: displayField, type: "string" }
      ],
      tools: []
    },
    notes: []
  };
}

function currentRegistry(): OntologyRegistryResponse {
  const current: OntologyObjectTypeDefinition = {
    id: "Vessel",
    label: "Current vessel",
    description: "Current definition must never enter historical replay",
    category: "maritime",
    primaryKey: "id",
    displayField: "currentName",
    projectId: "project-one",
    dataSources: [],
    properties: [
      { id: "id", label: "ID", type: "string", required: true },
      { id: "currentName", label: "Current name", type: "string" }
    ],
    tools: []
  };
  return {
    ok: true,
    kind: "ontology_registry",
    generatedAt: "2026-07-03T00:04:00.000Z",
    version: "current-v9",
    summary: {
      nodeTypes: 1,
      linkTypes: 0,
      dataSources: 0,
      queryPatterns: 0,
      implementedLinks: 0,
      sharedProperties: 0,
      groups: 0,
      interfaces: 0,
      valueTypes: 0,
      ontologyCodeRepositories: 0,
      sampleNodes: 0
    },
    objectTypes: [current],
    links: [],
    dataSources: [],
    sourceMappings: [],
    queryPatterns: [],
    sharedProperties: [],
    groups: [],
    interfaces: [],
    valueTypes: [],
    ontologyCodeRepositories: [],
    configuration: {
      configured: true,
      root: "test",
      mode: "configured_overlay",
      files: [],
      validation: { ok: true, errors: [], warnings: [] }
    },
    governance: {
      configurable: true,
      graphDatabase: false,
      versionedDefinitions: true,
      approvalRequiredForChanges: true,
      notes: []
    },
    gaps: [],
    nextActions: []
  };
}
