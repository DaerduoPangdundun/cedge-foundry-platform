import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { OntologyRegistryResponse } from "#shared/ontology";
import type {
  PlatformObjectSetAccessDecision,
  PlatformObjectSetAccessRequest,
  PlatformObjectQueryRequest,
  PlatformObjectRecord,
  PlatformObjectSetSaveRequest,
  PlatformObjectSetQueryResponse,
  PlatformSavedObjectSetResponse
} from "#shared/objects";
import {
  createPlatformAnalysisService,
  PLATFORM_ANALYSIS_OBJECT_METRIC_CONCURRENCY
} from "./platform_analysis.js";

describe("platform analysis service", () => {
  it("does not persist Contour analysis ObjectSets on default workspace reads", async () => {
    let saves = 0;
    const service = createPlatformAnalysisService({
      ontology: { registry: () => ontologyRegistry() },
      objects: {
        query: async (request) => ({
          ok: true,
          kind: "object_query",
          generatedAt: "2026-05-27T00:00:00.000Z",
          objectTypeId: request.objectTypeId,
          total: 1,
          items: [objectRecord()], page: { limit: Math.max(1, [objectRecord()].length), nextCursor: null }
        }),
        objectSet: async (request) => objectSetResponse(request),
        saveObjectSet: async (request) => {
          saves += 1;
          return savedObjectSetResponse(request);
        },
        traverse: async () => ({
          ok: true,
          kind: "object_link_traversal",
          generatedAt: "2026-05-27T00:00:00.000Z",
          source: null,
          linkTypeId: "none",
          direction: "outgoing",
          total: 0,
          objectIds: [],
          missingObjectIds: [],
          records: []
        }),
        search: async () => ({
          ok: true,
          kind: "object_query",
          generatedAt: "2026-05-27T00:00:00.000Z",
          total: 0,
          items: [], page: { limit: Math.max(1, [].length), nextCursor: null }
        }),
        get: async () => null
      }
    });

    const workspace = await service.workspace({ projectId: "demo-manufacturing-ops" });

    assert.equal(saves, 0);
    assert.equal(workspace.summary.savedObjectSets, 0);
    assert.equal(workspace.objectMetrics[0]?.objectSet?.savedObjectSetId, undefined);
    assert.match(workspace.objectMetrics[0]?.objectSet?.membershipVersion ?? "", /^transient:/);
  });

  it("passes project context through Analysis object queries", async () => {
    let observedRequest: PlatformObjectQueryRequest | undefined;
    let observedAccess: PlatformObjectSetAccessRequest | undefined;
    const service = createPlatformAnalysisService({
      ontology: { registry: () => ontologyRegistry() },
      objects: {
        query: async (request, access) => {
          observedRequest = request;
          observedAccess = access;
          return {
            ok: true,
            kind: "object_query",
            generatedAt: "2026-05-27T00:00:00.000Z",
            objectTypeId: request.objectTypeId,
            total: 1,
            items: [objectRecord()], page: { limit: Math.max(1, [objectRecord()].length), nextCursor: null }
          };
        },
        objectSet: async (request) => objectSetResponse(request),
        traverse: async () => ({
          ok: true,
          kind: "object_link_traversal",
          generatedAt: "2026-05-27T00:00:00.000Z",
          source: null,
          linkTypeId: "none",
          direction: "outgoing",
          total: 0,
          objectIds: [],
          missingObjectIds: [],
          records: []
        }),
        search: async () => ({
          ok: true,
          kind: "object_query",
          generatedAt: "2026-05-27T00:00:00.000Z",
          total: 0,
          items: [], page: { limit: Math.max(1, [].length), nextCursor: null }
        }),
        get: async () => null
      }
    });

    await service.workspace({
      organizationId: "org-one",
      spaceId: "space-one",
      principal: { id: "analyst-one", groups: ["analysts"], source: "verified_session" },
      projectId: "project-one",
      resourceId: "dataset-one",
      resourceType: "upload-files"
    });

    assert.equal(observedRequest?.projectId, "project-one");
    assert.equal(observedRequest?.resourceId, "dataset-one");
    assert.equal(observedRequest?.resourceType, "upload-files");
    assert.equal(observedAccess?.projectId, "project-one");
    assert.equal(observedAccess?.organizationId, "org-one");
    assert.equal(observedAccess?.spaceId, "space-one");
    assert.deepEqual(observedAccess?.principal, { id: "analyst-one", groups: ["analysts"], source: "verified_session" });
    assert.equal(observedAccess?.resourceId, "dataset-one");
    assert.equal(observedAccess?.resourceType, "upload-files");
    assert.equal(observedAccess?.mode, "read");
  });

  it("does not reuse saved analysis ObjectSets outside project scope", async () => {
    let saves = 0;
    let savedRequest: PlatformObjectSetSaveRequest | undefined;
    let saveAccess: PlatformObjectSetAccessRequest | undefined;
    const service = createPlatformAnalysisService({
      ontology: { registry: () => ontologyRegistry() },
      objects: {
        query: async (request) => ({
          ok: true,
          kind: "object_query",
          generatedAt: "2026-05-27T00:00:00.000Z",
          objectTypeId: request.objectTypeId,
          total: 1,
          items: [objectRecord()], page: { limit: Math.max(1, [objectRecord()].length), nextCursor: null }
        }),
        objectSet: async (request) => objectSetResponse(request),
        getSavedObjectSet: async (objectSetId, access) => savedObjectSetResponse({
          objectSetId,
          name: "Other project analysis ObjectSet",
          query: {
            objectTypeId: "DemoObject",
            projectId: "other-project"
          }
        }, accessDecision(false, access)),
        saveObjectSet: async (request, access) => {
          saves += 1;
          savedRequest = request;
          saveAccess = access;
          return savedObjectSetResponse(request, accessDecision(true, access));
        },
        traverse: async () => ({
          ok: true,
          kind: "object_link_traversal",
          generatedAt: "2026-05-27T00:00:00.000Z",
          source: null,
          linkTypeId: "none",
          direction: "outgoing",
          total: 0,
          objectIds: [],
          missingObjectIds: [],
          records: []
        }),
        search: async () => ({
          ok: true,
          kind: "object_query",
          generatedAt: "2026-05-27T00:00:00.000Z",
          total: 0,
          items: [], page: { limit: Math.max(1, [].length), nextCursor: null }
        }),
        get: async () => null
      }
    });

    const workspace = await service.workspace({ projectId: "project-one", persistObjectSets: true });

    assert.equal(saves, 1);
    assert.equal(savedRequest?.projectId, "project-one");
    assert.equal(savedRequest?.query.projectId, "project-one");
    assert.equal(saveAccess?.projectId, "project-one");
    assert.equal(saveAccess?.mode, "write");
    assert.equal(workspace.summary.savedObjectSets, 1);
    assert.match(workspace.warnings.join("\n"), /outside the current project scope/);
  });

  it("bounds ObjectSet metric queries while preserving ontology order", async () => {
    const registry = ontologyRegistry();
    registry.objectTypes = Array.from({ length: 12 }, (_, index) => ({
      ...registry.objectTypes[0]!,
      id: `DemoObject${index}`,
      label: `Demo Object ${index}`
    }));
    registry.summary.nodeTypes = registry.objectTypes.length;
    let active = 0;
    let peak = 0;
    const service = createPlatformAnalysisService({
      ontology: { registry: () => registry },
      objects: {
        query: async (request) => {
          active += 1;
          peak = Math.max(peak, active);
          await new Promise((resolve) => setTimeout(resolve, 1));
          active -= 1;
          return {
            ok: true,
            kind: "object_query",
            generatedAt: "2026-08-13T00:00:00.000Z",
            objectTypeId: request.objectTypeId,
            total: 0,
            items: [], page: { limit: Math.max(1, [].length), nextCursor: null }
          };
        },
        objectSet: async (request) => objectSetResponse(request),
        traverse: async () => ({
          ok: true,
          kind: "object_link_traversal",
          generatedAt: "2026-08-13T00:00:00.000Z",
          source: null,
          linkTypeId: "none",
          direction: "outgoing",
          total: 0,
          objectIds: [],
          missingObjectIds: [],
          records: []
        }),
        search: async () => ({
          ok: true,
          kind: "object_query",
          generatedAt: "2026-08-13T00:00:00.000Z",
          total: 0,
          items: [], page: { limit: Math.max(1, [].length), nextCursor: null }
        }),
        get: async () => null
      }
    });

    const workspace = await service.workspace({ projectId: "project-one" });

    assert.equal(peak, PLATFORM_ANALYSIS_OBJECT_METRIC_CONCURRENCY);
    assert.deepEqual(
      workspace.objectMetrics.map((metric) => metric.objectTypeId),
      registry.objectTypes.map((objectType) => objectType.id)
    );
  });
});

function ontologyRegistry(): OntologyRegistryResponse {
  return {
    ok: true,
    kind: "ontology_registry",
    generatedAt: "2026-05-27T00:00:00.000Z",
    version: "test-ontology",
    summary: {
      nodeTypes: 1,
      linkTypes: 0,
      dataSources: 1,
      queryPatterns: 0,
      implementedLinks: 0,
      sampleNodes: 1
    },
    objectTypes: [
      {
        id: "DemoObject",
        label: "Demo Object",
        description: "Demo",
        category: "demo",
        primaryKey: "id",
        displayField: "name",
        dataSources: ["local"],
        properties: [{ id: "id", label: "ID", type: "string", required: true }],
        tools: [],
        sampleCount: 1
      }
    ],
    links: [],
    dataSources: [
      {
        id: "local",
        label: "Local",
        kind: "local_store",
        status: "ready",
        description: "Local",
        evidence: []
      }
    ],
    sourceMappings: [],
    queryPatterns: [],
    configuration: {
      configured: false,
      root: "test://ontology",
      mode: "configuration_required",
      files: [],
      validation: { ok: true, errors: [], warnings: ["Ontology configuration is required."] }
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

function objectRecord(): PlatformObjectRecord {
  return {
    objectTypeId: "DemoObject",
    objectId: "demo-1",
    displayName: "Demo 1",
    properties: { id: "demo-1", name: "Demo 1" },
    source: { sourceSystem: "local", dataSourceId: "local", recordId: "demo-1" }
  };
}

function objectSetResponse(request: PlatformObjectQueryRequest): PlatformObjectSetQueryResponse {
  return {
    ok: true,
    kind: "object_set",
    generatedAt: "2026-05-27T00:00:00.000Z",
    objectSetId: "object-set-demo",
    objectTypeId: request.objectTypeId,
    total: 1,
    objectIds: ["demo-1"],
    records: [objectRecord()]
  };
}

function savedObjectSetResponse(
  request: PlatformObjectSetSaveRequest,
  access?: PlatformObjectSetAccessDecision
): PlatformSavedObjectSetResponse {
  return {
    ok: true,
    kind: "saved_object_set",
    generatedAt: "2026-05-27T00:00:00.000Z",
    objectSet: {
      objectSetId: request.objectSetId ?? "saved-object-set-demo",
      sourceObjectSetId: "object-set-demo",
      name: request.name ?? "Saved",
      query: request.query,
      ...(request.projectId ? { projectId: request.projectId } : {}),
      ...(request.resourceId ? { resourceId: request.resourceId } : {}),
      ...(request.resourceType ? { resourceType: request.resourceType } : {}),
      objectTypeId: request.query.objectTypeId,
      total: 1,
      objectIds: ["demo-1"],
      membershipVersion: "saved-version",
      savedAt: "2026-05-27T00:00:00.000Z",
      updatedAt: "2026-05-27T00:00:00.000Z"
    },
    records: [objectRecord()],
    ...(access ? { access } : {})
  };
}

function accessDecision(
  ok: boolean,
  access?: PlatformObjectSetAccessRequest
): PlatformObjectSetAccessDecision {
  return {
    ok,
    mode: access?.mode ?? "read",
    checkedAt: "2026-05-27T00:00:00.000Z",
    ...(access?.principal ? { principal: access.principal } : {}),
    ...(ok ? {} : { reason: "denied by test scope" })
  };
}
