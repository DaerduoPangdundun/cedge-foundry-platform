import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { FoundryConfigDraftRecord } from "#shared/foundry-config";
import type { OntologyHealthObservation, OntologyRegistryResponse } from "#shared/ontology";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import {
  OntologyLifecycleError,
  buildSourcePromotionDraft,
  ontologyHealthObservations,
  ontologyHealthObservationsForRegistry,
  ontologyHealthPersistenceNamespace,
  ontologyHealthReplaceOperation,
  ontologyHealthResponse,
  ontologyVersionActivationOperation,
  ontologyVersionsResponse
} from "./ontology_lifecycle_model.js";

describe("ontology lifecycle model", () => {
  it("isolates health persistence namespaces by project", () => {
    assert.equal(ontologyHealthPersistenceNamespace("foundry", "project-one"), "foundry::project::project-one");
    assert.notEqual(
      ontologyHealthPersistenceNamespace("foundry", "project-one"),
      ontologyHealthPersistenceNamespace("foundry", "project-two")
    );
    assert.equal(ontologyHealthPersistenceNamespace("foundry"), "foundry");
  });

  it("creates an immutable version commit and atomically advances the active pointer", async () => {
    const persistence = createMemoryPlatformPersistence();
    const draft = workingDraft();
    const first = ontologyVersionActivationOperation({
      draft,
      publishedVersion: "foundry-config-v1",
      publishedAt: "2026-07-17T00:00:00.000Z",
      publishedBy: "reviewer-1"
    });

    await persistence.writeBatch([first]);
    const firstRead = await ontologyVersionsResponse(persistence);
    assert.equal(firstRead.activeVersion?.versionId, first.version.versionId);
    assert.equal(firstRead.versions[0]?.state, "active");
    assert.match(first.version.contentHash, /^[0-9a-f]{64}$/);

    const second = ontologyVersionActivationOperation({
      draft: { ...draft, draftId: "draft-2", revision: 2, payload: { objectTypes: [{ id: "Asset", description: "changed" }] } },
      publishedVersion: "foundry-config-v2",
      publishedAt: "2026-07-17T01:00:00.000Z",
      publishedBy: "reviewer-2",
      parent: first.activation
    });
    await persistence.writeBatch([second]);
    const secondRead = await ontologyVersionsResponse(persistence);
    assert.equal(secondRead.activeVersion?.versionId, second.version.versionId);
    assert.equal(secondRead.versions.find((version) => version.versionId === first.version.versionId)?.state, "superseded");
    assert.equal(secondRead.versions.find((version) => version.versionId === second.version.versionId)?.parentVersionId, first.version.versionId);

    const staleParent = ontologyVersionActivationOperation({
      draft: { ...draft, draftId: "draft-3", revision: 3 },
      publishedVersion: "foundry-config-v3",
      publishedAt: "2026-07-17T02:00:00.000Z",
      publishedBy: "reviewer-3",
      parent: first.activation
    });
    await assert.rejects(() => persistence.writeBatch([staleParent]), /ontology active version changed/);
  });

  it("builds a project-scoped source promotion working state without mutating the active registry", () => {
    const registry = promotionRegistry();
    const request = buildSourcePromotionDraft({
      registry,
      mappingId: "mapping:asset-source",
      request: {
        targetObjectTypeId: "Asset",
        expectedSchemaDigest: "schema-v1"
      },
      projectId: "project-1",
      actor: "modeler-1",
      now: "2026-07-17T00:00:00.000Z"
    });
    const payload = request.payload as Record<string, unknown>;
    const objectType = (payload.objectTypes as Array<Record<string, unknown>>)[0];
    const mapping = (payload.sourceMappings as Array<Record<string, unknown>>).at(-1)!;

    assert.equal(request.kind, "ontology");
    assert.equal(request.projectId, "project-1");
    assert.equal(objectType.projectId, "project-1");
    assert.deepEqual(objectType.dataSources, ["source:asset"]);
    assert.equal(mapping.status, "active");
    assert.equal(mapping.targetObjectTypeId, "Asset");
    assert.deepEqual(registry.objectTypes[0]?.dataSources, []);
    assert.equal(registry.sourceMappings[0]?.status, "ready");
  });

  it("blocks source promotion when schema drift is awaiting review", () => {
    const registry = promotionRegistry();
    registry.sourceMappings[0]!.mirrorGovernance!.schemaChange = {
      status: "changed",
      changedAt: "2026-07-17T00:00:00.000Z",
      addedFields: ["new_field"],
      removedFields: [],
      changedFields: []
    };
    assert.throws(() => buildSourcePromotionDraft({
      registry,
      mappingId: "mapping:asset-source",
      request: { targetObjectTypeId: "Asset" },
      projectId: "project-1",
      actor: "modeler-1"
    }), (error: unknown) => error instanceof OntologyLifecycleError && error.status === 409);
  });

  it("does not turn a passed duplicate-mapping review into a primary-key uniqueness failure", () => {
    const registry = promotionRegistry();
    registry.sourceMappings[0]!.evidence = [
      "../synthetic/assets.csv",
      "Reviewed 2026-07-25T16:37:20.365Z: source fields, fingerprint, canonical target properties, primary key, display field, and duplicate mappings passed deterministic validation."
    ];

    const observations = ontologyHealthObservations(registry, {
      now: "2026-07-26T00:00:00.000Z"
    });
    assert.equal(observations.some((issue) => issue.code === "primary_key_non_unique"), false);
    assert.equal(observations.some((issue) => issue.code === "primary_key_non_deterministic"), false);
  });

  it("keeps stale unpromoted source candidates out of active ontology health", () => {
    const registry = promotionRegistry();
    const mapping = registry.sourceMappings[0]!;
    delete mapping.targetObjectTypeId;
    mapping.status = "unmapped";
    mapping.observedAt = "2026-07-01T00:00:00.000Z";

    const observations = ontologyHealthObservations(registry, {
      now: "2026-07-26T00:00:00.000Z"
    });

    assert.equal(observations.some((issue) => issue.resourceId === mapping.id), false);
    assert.equal(registry.sourceMappings.includes(mapping), true);
  });

  it("still reports stale evidence for a source mapping bound to an ontology object", () => {
    const registry = promotionRegistry();
    registry.sourceMappings[0]!.observedAt = "2026-07-01T00:00:00.000Z";

    const observations = ontologyHealthObservations(registry, {
      now: "2026-07-26T00:00:00.000Z"
    });

    assert.equal(observations.some((issue) =>
      issue.resourceId === "mapping:asset-source" && issue.code === "source_stale"
    ), true);
  });

  it("filters tenant health records to resources in the active project registry", () => {
    const registry = promotionRegistry();
    const issue = (resourceKind: OntologyHealthObservation["resourceKind"], resourceId: string, code: OntologyHealthObservation["code"], evidence: string[] = []): OntologyHealthObservation => ({
      code,
      detail: "test",
      resourceId,
      resourceKind,
      severity: "warning",
      blocksPublication: false,
      evidence,
      issueId: `${code}:${resourceId}`,
      status: "open",
      firstObservedAt: "2026-07-17T00:00:00.000Z",
      lastObservedAt: "2026-07-17T00:00:00.000Z",
      occurrenceCount: 1
    });
    const observations = ontologyHealthObservationsForRegistry([
      issue("source_mapping", "mapping:asset-source", "source_schema_change"),
      issue("source_mapping", "lso_water_quality_readings:WaterQualityReading", "source_schema_change"),
      issue("object_type", "Asset", "missing_display_field"),
      issue("object_type", "legacy-object", "missing_display_field"),
      issue("object_type", "duplicate-api", "duplicate_api_name", ["Asset", "legacy-object"]),
      issue("runtime", "registry-v1", "runtime_registry_diverged"),
      issue("action_type", "hidden-action", "unsafe_breaking_usage"),
      issue("function", "hidden-function", "unsafe_breaking_usage")
    ], registry);

    assert.deepEqual(observations.map(({ resourceKind, resourceId }) => `${resourceKind}:${resourceId}`), [
      "source_mapping:mapping:asset-source",
      "object_type:Asset",
      "object_type:duplicate-api",
      "runtime:registry-v1"
    ]);
    const explicitlyVisible = ontologyHealthObservationsForRegistry([
      issue("action_type", "visible-action", "unsafe_breaking_usage"),
      issue("function", "visible-function", "unsafe_breaking_usage")
    ], registry, {
      actionTypeIds: new Set(["visible-action"]),
      functionIds: new Set(["visible-function"])
    });
    assert.deepEqual(explicitlyVisible.map(({ resourceKind, resourceId }) => `${resourceKind}:${resourceId}`), [
      "action_type:visible-action",
      "function:visible-function"
    ]);
    const redactedVersion = ontologyHealthObservationsForRegistry([
      { ...issue("object_type", "Asset", "missing_display_field"), ontologyVersionId: "foreign-version" }
    ], registry, { ontologyVersionIds: new Set(["visible-version"]) });
    assert.equal(redactedVersion[0]?.ontologyVersionId, undefined);
  });

  it("recognizes explicit failed primary-key uniqueness and determinism evidence", () => {
    const registry = promotionRegistry();
    registry.sourceMappings[0]!.evidence = [
      "primary_key_unique=false",
      "The primary key is non-deterministic."
    ];

    const observations = ontologyHealthObservations(registry, {
      now: "2026-07-26T00:00:00.000Z"
    });
    assert.ok(observations.some((issue) => issue.code === "primary_key_non_unique"));
    assert.ok(observations.some((issue) => issue.code === "primary_key_non_deterministic"));
  });

  it("persists health observations across evaluations and resolves disappeared issues", async () => {
    const persistence = createMemoryPlatformPersistence();
    const registry = promotionRegistry();
    registry.sourceMappings[0]!.status = "stale";
    registry.dataSources[0]!.status = "blocked";
    const observations = ontologyHealthObservations(registry, {
      now: "2026-07-17T00:00:00.000Z",
      ontologyVersionId: "ontology-v1"
    });
    assert.ok(observations.some((issue) => issue.code === "source_inaccessible"));
    assert.ok(observations.some((issue) => issue.code === "source_schema_change"));

    await persistence.writeBatch([ontologyHealthReplaceOperation(registry, {
      evaluatedAt: "2026-07-17T00:00:00.000Z",
      activeVersionId: "ontology-v1"
    })]);
    const degraded = await ontologyHealthResponse(persistence);
    assert.ok(degraded.summary.blocking > 0);

    registry.sourceMappings[0]!.status = "ready";
    registry.dataSources[0]!.status = "ready";
    await persistence.writeBatch([ontologyHealthReplaceOperation(registry, {
      evaluatedAt: "2026-07-17T01:00:00.000Z",
      activeVersionId: "ontology-v1"
    })]);
    const recovered = await ontologyHealthResponse(persistence);
    assert.ok(recovered.observations.some((issue) => issue.status === "resolved"));
  });

  it("does not resolve another project's health observations during evaluation", async () => {
    const persistence = createMemoryPlatformPersistence();
    const degraded = promotionRegistry();
    degraded.sourceMappings[0]!.status = "stale";
    const projectOneNamespace = ontologyHealthPersistenceNamespace("foundry", "project-one");
    const projectTwoNamespace = ontologyHealthPersistenceNamespace("foundry", "project-two");

    await persistence.writeBatch([ontologyHealthReplaceOperation(degraded, {
      evaluatedAt: "2026-07-17T00:00:00.000Z",
      namespace: projectOneNamespace
    })]);

    const recovered = promotionRegistry();
    await persistence.writeBatch([ontologyHealthReplaceOperation(recovered, {
      evaluatedAt: "2026-07-17T01:00:00.000Z",
      namespace: projectTwoNamespace
    })]);

    const projectOneHealth = await ontologyHealthResponse(persistence, {}, 1000, projectOneNamespace);
    assert.ok(projectOneHealth.observations.some((issue) => issue.status === "open"));
    assert.ok(projectOneHealth.observations.some((issue) => issue.code === "source_schema_change"));
  });
});

function workingDraft(): FoundryConfigDraftRecord {
  return {
    draftId: "draft-1",
    kind: "ontology",
    title: "Asset change",
    status: "published",
    revision: 1,
    createdAt: "2026-07-17T00:00:00.000Z",
    updatedAt: "2026-07-17T00:00:00.000Z",
    createdBy: "author-1",
    payload: { objectTypes: [{ id: "Asset" }] },
    ontologyWorkingState: {
      baseVersion: "registry-v1",
      affectedResources: [{ kind: "object_type", id: "Asset", resourceId: "Asset" }],
      baseSnapshots: []
    },
    notes: []
  };
}

function promotionRegistry(): OntologyRegistryResponse {
  const registry = emptyOntology();
  registry.objectTypes = [{
    id: "Asset",
    label: "Asset",
    description: "Managed asset",
    category: "operations",
    primaryKey: "id",
    displayField: "name",
    dataSources: [],
    properties: [
      { id: "id", label: "ID", type: "string", required: true },
      { id: "name", label: "Name", type: "string" }
    ],
    tools: []
  }];
  registry.dataSources = [{
    id: "source:asset",
    label: "Asset source",
    kind: "dataset",
    status: "ready",
    description: "Asset rows",
    evidence: []
  }];
  registry.sourceMappings = [{
    id: "mapping:asset-source",
    label: "Asset mapping",
    description: "Candidate mapping",
    sourceId: "connection-1",
    artifactId: "artifact-1",
    entityId: "asset_table",
    dataSourceId: "source:asset",
    schemaDigest: "schema-v1",
    fieldFingerprint: "fields-v1",
    status: "ready",
    targetObjectTypeId: "Asset",
    primaryKeyField: "asset_id",
    displayField: "asset_name",
    fields: [
      { sourceField: "asset_id", sourceType: "string", targetPropertyId: "id", nullable: false },
      { sourceField: "asset_name", sourceType: "string", targetPropertyId: "name", nullable: false }
    ],
    evidence: [],
    mirrorGovernance: {
      source: "data_connection_mirror",
      sourceId: "connection-1",
      schemaDigest: "schema-v1",
      fieldFingerprint: "fields-v1",
      artifactIds: ["artifact-1"],
      publicationMode: "auto_published_projection",
      reviewState: "published_without_manual_approval",
      evidence: []
    }
  }];
  return registry;
}

function emptyOntology(): OntologyRegistryResponse {
  return {
    ok: true,
    kind: "ontology_registry",
    generatedAt: "2026-07-17T00:00:00.000Z",
    version: "registry-v1",
    summary: { nodeTypes: 0, linkTypes: 0, dataSources: 0, queryPatterns: 0, implementedLinks: 0, sampleNodes: 0 },
    objectTypes: [],
    links: [],
    dataSources: [],
    queryPatterns: [],
    sourceMappings: [],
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
