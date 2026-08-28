import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import { createStaticObjectService } from "../platform/objects/platform_object_service.js";
import type {
  PlatformObjectProviderRegistryResponse,
  PlatformObjectRecord,
  PlatformObjectSetAccessRequest,
  PlatformObjectSetPolicySaveRequest,
  PlatformObjectService
} from "../core/runtime/platform_runtime_services.js";
import type { PlatformAuthService } from "../platform/identity/platform_auth.js";
import {
  DeveloperApplicationError,
  type DeveloperApplicationService
} from "../platform/developer-applications/developer_application_service.js";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectOntologyCapability,
  PlatformProjectRecord,
  PlatformProjectResourceRecord,
  PlatformProjectRole,
  PlatformProjectService
} from "../platform/projects/platform_project_contract.js";
import { handleObjectRoutes } from "./objects.js";
import { platformDatasetKernelMetadata } from "#shared/platform-dataset-kernel";
import type { PlatformMapObjectTileReadRequest } from "#shared/map-object-tiles";
import { createMemoryPlatformPersistence } from "../core/persistence/platform_persistence_memory.test_support.js";
import type { PlatformPersistenceService } from "../core/persistence/platform_persistence_service.js";
import { createPlatformObjectIndexRebuildGovernanceService } from "../platform/objects/platform_object_index_rebuild_governance.js";

type JsonObject = Record<string, unknown>;

interface ApiResponse {
  status: number;
  body: JsonObject;
  content: Uint8Array;
  headers: Headers;
}

interface ApiRequestOptions {
  method?: string;
  body?: unknown;
  headers?: Record<string, string>;
}

describe("object routes", () => {
  it("handles object query HTTP endpoints", async () => {
    await withObjectApi(async ({ request }) => {
      let response = await request("/api/objects?objectTypeId=part&q=pump&limit=1");
      assert.equal(response.status, 200);
      assert.equal(response.body.kind, "object_query");
      assert.equal(response.body.objectTypeId, "part");
      assert.equal(response.body.query, "pump");
      assert.equal(response.body.total, 2);
      assert.deepEqual(objectIds(response.body), ["P-100"]);

      response = await request(
        "/api/objects?objectTypeId=part&q=pump&limit=1&timeSeriesBuckets=3"
      );
      assert.deepEqual(response.body.timeSeriesProjection, {
        buckets: 3,
        truncated: true
      });
      assert.deepEqual(
        ((response.body.items as PlatformObjectRecord[])[0]
          ?.timeSeries?.properties.temperature ?? []).map((sample) => sample.value),
        [10, 13, 15]
      );

      response = await request("/api/objects/query", {
        method: "POST",
        body: {
          objectTypeId: "part",
          filters: { state: "Released" },
          limit: 2
        }
      });
      assert.equal(response.status, 200);
      assert.equal(response.body.kind, "object_query");
      assert.equal(response.body.total, 2);
      assert.deepEqual(objectIds(response.body), ["P-100", "P-101"]);

      response = await request("/api/objects/query-page", {
        method: "POST",
        body: {
          objectTypeId: "Sales",
          projectId: "project-one",
          limit: 2_000
        }
      });
      assert.equal(response.status, 200);
      assert.equal(response.body.kind, "object_query");
      assert.deepEqual(objectIds(response.body), ["SO-1"]);

      response = await request("/api/objects/query-page", {
        method: "POST",
        body: { objectTypeId: "part", limit: 2_000 }
      });
      assert.equal(response.status, 400);
      assert.equal(
        response.body.error,
        "projectId is required for governed bulk object record pages"
      );

      response = await request("/api/objects/aggregate", {
        method: "POST",
        body: {
          objectTypeId: "part",
          groupBy: { kind: "values", propertyId: "state", selection: "top" },
          metric: { operation: "count" },
          limit: 20
        }
      });
      assert.equal(response.status, 200);
      assert.equal(response.body.kind, "object_aggregation");
      assert.equal(response.body.totalObjects, 3);
      assert.deepEqual(response.body.buckets, [
        { key: "Released", objectCount: 2, metricValue: 2 },
        { key: "Draft", objectCount: 1, metricValue: 1 }
      ]);

      response = await request("/api/objects/search?q=spec&limit=2");
      assert.equal(response.status, 200);
      assert.equal(response.body.kind, "object_query");
      assert.deepEqual(objectIds(response.body), ["DOC-1"]);

      response = await request("/api/objects/part/P-100");
      assert.equal(response.status, 200);
      assert.equal(response.body.kind, "object_record");
      assert.equal(((response.body.record as PlatformObjectRecord).properties ?? {}).number, "P-100");
      assert.equal(((response.body.kernel as JsonObject).adapters as JsonObject[])[0]?.provider, "object_index");
      assert.deepEqual(((response.body.kernel as JsonObject).lineage as JsonObject).downstream, [{
        datasetId: "dataset:parts",
        objectTypeId: "part"
      }]);
    }, undefined, undefined, {
      auth: authService("route-security", "route-security", [], ["platform.admin"], "org-route", "space-route")
    });
  });

  it("serves governed bulk record pages without materializing an ObjectSet", async () => {
    const base = createStaticObjectService(objectRecords());
    let maximumResponseRecords = 0;
    let objectSetCalls = 0;
    let governedProjectId = "";
    const service: PlatformObjectService = {
      ...base,
      query: async (request, access, options) => {
        maximumResponseRecords = options?.maximumResponseRecords ?? 0;
        governedProjectId = access?.projectId ?? "";
        return {
          ok: true,
          kind: "object_query",
          generatedAt: "2026-07-29T00:00:00.000Z",
          objectTypeId: request.objectTypeId,
          total: 1,
          page: { limit: Math.max(1, [objectRecords()[0]!].length), nextCursor: null },
          items: [objectRecords()[0]!]
        };
      },
      objectSet: async (request, access) => {
        objectSetCalls += 1;
        return base.objectSet(request, access);
      }
    };
    await withObjectApi(async ({ request }) => {
      const response = await request("/api/objects/query-page", {
        method: "POST",
        body: {
          objectTypeId: "part",
          projectId: "project-one",
          limit: 2_000
        }
      });
      assert.equal(response.status, 200);
      assert.deepEqual(objectIds(response.body), ["P-100"]);
      assert.equal(maximumResponseRecords, 2_000);
      assert.equal(objectSetCalls, 0);
      assert.equal(governedProjectId, "project-one");
    }, undefined, service);
  });

  it("rejects a governed bulk page when body and URL project scopes differ", async () => {
    await withObjectApi(async ({ request }) => {
      const response = await request("/api/objects/query-page?projectId=project-two", {
        method: "POST",
        body: {
          objectTypeId: "part",
          projectId: "project-one",
          limit: 100
        }
      });
      assert.equal(response.status, 400);
      assert.equal(response.body.error, "projectId in request body must match URL scope");
    });
  });

  it("serves governed Choropleth composition through the Objects authorization boundary", async () => {
    const records: PlatformObjectRecord[] = [{
      objectTypeId: "PortCall",
      objectId: "call-one",
      properties: { countryCode: "SG", grossTonnage: 120 }
    }, {
      objectTypeId: "CountryRegion",
      objectId: "region-sg",
      displayName: "Singapore",
      properties: {
        isoCode: "SG",
        areaSquareKm: 10,
        geometry: {
          type: "Polygon",
          coordinates: [[[103.6, 1.1], [104, 1.1], [104, 1.5], [103.6, 1.5], [103.6, 1.1]]]
        }
      },
      spatial: {
        pointBindings: [],
        shapeBindings: [{
          bindingId: "boundary",
          propertyId: "geometry",
          spatialReference: { srid: 4326, axisOrder: "longitude_latitude" }
        }]
      }
    }];
    await withObjectApi(async ({ request }) => {
      const response = await request("/api/objects/choropleth", {
        method: "POST",
        body: {
          factObjectTypeId: "PortCall",
          regionPropertyId: "countryCode",
          regionObjectTypeId: "CountryRegion",
          regionIdentityPropertyId: "isoCode",
          regionShapeBindingId: "boundary",
          value: {
            kind: "expression",
            aggregations: [{
              id: "tonnage",
              metric: { operation: "sum", propertyId: "grossTonnage" }
            }],
            regionProperties: [{ id: "area", propertyId: "areaSquareKm" }],
            expression: {
              kind: "operator",
              operator: "divide",
              args: [
                { kind: "input", path: "aggregations.tonnage" },
                { kind: "input", path: "region.area" }
              ]
            }
          }
        }
      });
      assert.equal(response.status, 200);
      assert.equal(response.body.kind, "map_choropleth");
      assert.equal(response.body.totalObjects, 1);
      assert.deepEqual(response.body.metricDomain, { min: 12, max: 12 });
      assert.equal((response.body.regions as JsonObject[])[0]?.regionObjectId, "region-sg");
    }, undefined, createStaticObjectService(records));
  });

  it("serves object history through the object read authorization chain", async () => {
    const base = createStaticObjectService(objectRecords());
    let requestedLimit = 0;
    const service: PlatformObjectService = {
      ...base,
      history: async (objectTypeId, objectId, options) => {
        requestedLimit = options?.limit ?? 0;
        return {
          ok: true,
          kind: "object_history",
          generatedAt: "2026-07-20T12:00:00.000Z",
          objectTypeId,
          objectId,
          source: "object_index_snapshots",
          coverage: "partial",
          query: {},
          page: { limit: requestedLimit, nextCursor: null },
          items: [{
            snapshotId: "snapshot-one",
            indexedAt: "2026-07-20T11:00:00.000Z",
            state: "present",
            record: objectRecords()[0]
          }],
          diagnostics: ["retained snapshot window"]
        };
      }
    };
    await withObjectApi(async ({ request }) => {
      const response = await request("/api/objects/part/P-100/history?limit=7&objectSetId=set-one");
      assert.equal(response.status, 200);
      assert.equal(response.body.kind, "object_history");
      assert.equal(requestedLimit, 7);
      assert.equal((response.body.items as JsonObject[])[0]?.snapshotId, "snapshot-one");

      const invalid = await request("/api/objects/part/P-100/history?cursor=invalid");
      assert.equal(invalid.status, 400);
      assert.equal(invalid.body.error, "object history cursor is invalid");
    }, undefined, service);
  });

  it("serves paged Saved ObjectSet history frames through the object read authorization chain", async () => {
    const base = createStaticObjectService(objectRecords());
    let requestedAt = "";
    let requestedObjectTypeId = "";
    const service: PlatformObjectService = {
      ...base,
      historyFrame: async (objectSetId, options) => {
        requestedAt = options.at;
        requestedObjectTypeId = options.objectTypeId ?? "";
        return {
          ok: true,
          kind: "object_set_history_frame",
          generatedAt: "2026-07-20T12:00:00.000Z",
          objectSetId,
          objectTypeId: options.objectTypeId,
          source: "object_index_snapshots",
          coverage: "available",
          query: { at: options.at, objectTypeId: options.objectTypeId },
          membership: {
            version: "membership-one",
            savedAt: "2026-07-20T10:00:00.000Z",
            total: 2,
            totalMode: "exact"
          },
          snapshot: {
            snapshotId: "snapshot-one",
            indexedAt: "2026-07-20T11:00:00.000Z"
          },
          page: {
            limit: options.limit ?? 100,
            total: 2,
            totalMode: "exact",
            nextCursor: null
          },
          items: [{
            objectTypeId: options.objectTypeId,
            objectId: "P-100",
            ordinal: 0,
            state: "present",
            record: objectRecords()[0]
          }],
          diagnostics: []
        };
      }
    };
    await withObjectApi(async ({ request }) => {
      const response = await request(
        "/api/object-sets/saved/set-one/history-frame?at=2026-07-20T11:30:00Z&objectTypeId=part&limit=25"
      );
      assert.equal(response.status, 200);
      assert.equal(response.body.kind, "object_set_history_frame");
      assert.equal(response.body.objectSetId, "set-one");
      assert.equal(requestedAt, "2026-07-20T11:30:00.000Z");
      assert.equal(requestedObjectTypeId, "part");
      assert.equal((response.body.items as JsonObject[])[0]?.state, "present");

      const missingAt = await request("/api/object-sets/saved/set-one/history-frame?objectTypeId=part");
      assert.equal(missingAt.status, 400);
      assert.equal(missingAt.body.error, "object set history frame at is required");
    }, undefined, service);
  });

  it("serves project-scoped read-only event replay source preflight and rejects undeclared current-state outputs", async () => {
    const base = createStaticObjectService(objectRecords());
    const coverage = { membershipMembers: 1, snapshotObjects: 0, spatiallyEligibleObjects: 0, absentObjects: 1, snapshotCoverageRatio: 0, objectCoverageRatio: 0, spatialCoverageRatio: 0, state: "unavailable" as const };
    const service: PlatformObjectService = {
      ...base,
      indexRebuildPreflight: async () => ({
        ok: true, kind: "object_set_index_rebuild_preflight", generatedAt: "2026-07-21T00:00:00.000Z", objectSetId: "set-events", objectTypeId: "Asset", readOnly: true,
        scope: { projectId: "project-one", projectionTarget: "project" },
        membership: { version: "membership-events", total: 1, scanned: 1, scanLimit: 5000, truncated: false },
        trigger: { requestedAt: "2026-07-20T12:00:00.000Z", coverage }, current: { coverage },
        historicalRecovery: { requestedAtState: "unavailable", rebuildBoundary: "current_projection_only", currentIndexRebuildCanBackfillRequestedAt: false, requiredMechanism: "governed_event_replay", authoritativeEventSourceValidated: false, executable: false },
        authoritativeSource: { matchedObjects: 0, spatiallyEligibleObjects: 0, missingObjects: 1 },
        forecast: { coverageAfterRebuild: coverage, recoveredObjects: 0 },
        recommendation: { state: "blocked", action: "restore_authoritative_source", reason: "source missing" },
        governance: { executionExposed: false, materializationKind: "object_index_rebuild", requiresDedicatedProjectProjection: false, requiredGates: [] }, diagnostics: []
      }),
      getSavedObjectSet: async () => ({
        ok: true, kind: "saved_object_set", generatedAt: "2026-07-21T00:00:00.000Z",
        objectSet: {
          objectSetId: "set-events", sourceObjectSetId: "source-events", name: "Events", owner: "route-security", query: { objectTypeId: "Asset" }, objectTypeId: "Asset", objectIds: ["asset-1"], total: 1,
          membershipVersion: "membership-events", savedAt: "2026-07-21T00:00:00.000Z", createdAt: "2026-07-21T00:00:00.000Z", updatedAt: "2026-07-21T00:00:00.000Z",
          lineage: { providerIds: ["provider-asset"], dataSourceIds: ["dataset:project-one:resource-one"], dataConnectionSourceIds: [], sourceInstanceIds: [], syncIds: [], syncSnapshotIds: [], sourceSystems: [], providerVersions: [], recordCount: 1 }
        }, records: []
      }),
      providers: async () => ({
        ok: true, kind: "object_provider_registry", generatedAt: "2026-07-21T00:00:00.000Z",
        summary: { providers: 1, objectTypes: 1, dataSources: 1, links: 0, modes: { dataset: 1 } },
        providers: [{ id: "provider-asset", objectTypeId: "Asset", dataSourceId: "dataset:project-one:resource-one", mode: "dataset", primaryKey: "assetId", displayField: "name", links: [] }]
      })
    };
    const projects = projectService("owner", "route-security");
    projects.getResource = async () => ({
      ok: true, kind: "platform_project_resource", generatedAt: "2026-07-21T00:00:00.000Z",
      resource: {
        ...projectResource("project-one", "resource-one"), resourceType: "data-pipeline",
        metadata: { pipelineWorkspace: {
          version: 1, projectBinding: { projectId: "project-one", resourceId: "resource-one", resourceType: "data-pipeline" }, layout: {}, localUploads: [], localTransforms: [], localJoins: [],
          localOutputs: [{ id: "asset-current", sourceNodeId: "transform", targetName: "asset_current", createdAt: "2026-07-21T00:00:00.000Z", ontologyOutput: { objectTypeName: "Asset", objectTypeId: "Asset" }, preview: { kind: "tabular", fileName: "asset.csv", sizeBytes: 10, columns: [{ key: "assetId", label: "Asset", type: "String" }], rows: [["asset-1"]], rowCount: 1, datasetName: "asset_current" }, governance: { dataClass: "governed" } }],
          deployment: { status: "succeeded", artifacts: [{ targetId: "asset-current", nodeKind: "localOutput", datasetName: "asset_current", materializedAt: "2026-07-21T00:00:00.000Z", rowCount: 1, columns: [{ key: "assetId", label: "Asset", type: "String" }], rows: [["asset-1"]], provenance: { provider: "pipeline", sourceIds: [], syncIds: [], security: { markings: [] }, diagnostics: [] } }] }
        } }
      }
    });
    await withObjectApi(async ({ request }) => {
      const query = "?at=2026-07-20T12:00:00Z&objectTypeId=Asset&longitudePropertyId=longitude&latitudePropertyId=latitude&projectId=project-one";
      const response = await request(`/api/object-sets/saved/set-events/event-replay-preflight${query}`);
      assert.equal(response.status, 200);
      assert.equal(response.body.kind, "object_set_event_replay_preflight");
      assert.equal((response.body.qualification as JsonObject).authoritativeEventSourceValidated, false);
      assert.equal(((response.body.sources as JsonObject[])[0]?.status), "not_declared");
      const approval = await request(`/api/object-sets/saved/set-events/event-replay-approvals${query}`, { method: "POST", body: {} });
      assert.equal(approval.status, 409);
      assert.match(String(approval.body.error), /no validated immutable staging plan/);
    }, undefined, service, { projects, persistence: createMemoryPlatformPersistence() });
  });

  it("serves a read-only Object Index rebuild preflight without exposing execution", async () => {
    const base = createStaticObjectService(objectRecords());
    const service: PlatformObjectService = {
      ...base,
      indexRebuildPreflight: async (objectSetId, options) => ({
        ok: true,
        kind: "object_set_index_rebuild_preflight",
        generatedAt: "2026-07-21T00:00:00.000Z",
        objectSetId,
        objectTypeId: options.objectTypeId,
        readOnly: true,
        scope: { projectId: "project-one", projectionTarget: "project" },
        membership: { version: "membership-one", total: 2, scanned: 2, scanLimit: 5000, truncated: false },
        trigger: {
          requestedAt: "2026-07-20T11:30:00.000Z",
          coverage: {
            membershipMembers: 2,
            snapshotObjects: 0,
            spatiallyEligibleObjects: 0,
            absentObjects: 2,
            snapshotCoverageRatio: 0,
            spatialCoverageRatio: 0,
            state: "unavailable"
          }
        },
        current: {
          snapshot: { snapshotId: "snapshot-base", indexedAt: "2026-07-20T00:00:00.000Z" },
          coverage: {
            membershipMembers: 2,
            snapshotObjects: 0,
            spatiallyEligibleObjects: 0,
            absentObjects: 2,
            snapshotCoverageRatio: 0,
            spatialCoverageRatio: 0,
            state: "unavailable"
          }
        },
        historicalRecovery: {
          requestedAtState: "unavailable",
          rebuildBoundary: "current_projection_only",
          currentIndexRebuildCanBackfillRequestedAt: false,
          requiredMechanism: "governed_event_replay",
          authoritativeEventSourceValidated: false,
          executable: false
        },
        authoritativeSource: { matchedObjects: 2, spatiallyEligibleObjects: 2, missingObjects: 0 },
        forecast: {
          recoveredObjects: 2,
          coverageAfterRebuild: {
            membershipMembers: 2,
            snapshotObjects: 2,
            spatiallyEligibleObjects: 2,
            absentObjects: 0,
            snapshotCoverageRatio: 1,
            spatialCoverageRatio: 1,
            state: "available"
          }
        },
        recommendation: { state: "ready_for_review", action: "enqueue_object_index_rebuild", reason: "review" },
        governance: {
          executionExposed: false,
          materializationKind: "object_index_rebuild",
          requiresDedicatedProjectProjection: false,
          requiredGates: ["materialization approval"]
        },
        projectionPlan: {
          targetKind: "project_object_index",
          projectId: "project-one",
          expectedSnapshotId: "snapshot-base",
          membershipVersion: "membership-one",
          idempotencyKey: "route-plan-one",
          approvalRequired: true,
          executable: false
        },
        diagnostics: ["read-only"]
      })
    };
    const persistence = createMemoryPlatformPersistence();
    await withObjectApi(async ({ request }) => {
      const response = await request(
        "/api/object-sets/saved/set-one/index-rebuild-preflight?at=2026-07-20T11:30:00Z&objectTypeId=part&longitudePropertyId=lon&latitudePropertyId=lat"
      );
      assert.equal(response.status, 200);
      assert.equal(response.body.kind, "object_set_index_rebuild_preflight");
      assert.equal(response.body.readOnly, true);
      assert.equal((response.body.governance as JsonObject).executionExposed, false);

      const missingCoordinates = await request(
        "/api/object-sets/saved/set-one/index-rebuild-preflight?at=2026-07-20T11:30:00Z&objectTypeId=part"
      );
      assert.equal(missingCoordinates.status, 400);
      assert.equal(missingCoordinates.body.error, "object set index rebuild preflight coordinate property ids are required");

      const query = "?at=2026-07-20T11:30:00Z&objectTypeId=part&longitudePropertyId=lon&latitudePropertyId=lat&projectId=project-one";
      const requested = await request(`/api/object-sets/saved/set-one/index-rebuild-approvals${query}`, { method: "POST", body: {} });
      assert.equal(requested.status, 201, JSON.stringify(requested.body));
      const approval = requested.body.approval as JsonObject;
      assert.equal(approval.status, "pending");
      const pendingStatus = await request(`/api/object-index-rebuild-approvals/${String(approval.approvalId)}?projectId=project-one`);
      assert.equal(pendingStatus.status, 200);
      assert.equal((pendingStatus.body.approval as JsonObject).status, "pending");
      const selfApproval = await request(`/api/object-index-rebuild-approvals/${String(approval.approvalId)}/approved?projectId=project-one`, {
        method: "POST",
        body: { expectedUpdatedAt: approval.updatedAt }
      });
      assert.equal(selfApproval.status, 409);
      assert.match(String(selfApproval.body.error), /cannot review their own request/);
      const approved = await createPlatformObjectIndexRebuildGovernanceService({ persistence })
        .decideApproval(String(approval.approvalId), "approved", "reviewer", String(approval.updatedAt), {}, "project-one");
      const approvedStatus = await request(`/api/object-index-rebuild-approvals/${String(approval.approvalId)}?projectId=project-one`);
      assert.equal((approvedStatus.body.approval as JsonObject).status, "approved");
      assert.equal((approvedStatus.body.approval as JsonObject).reviewedBy, "reviewer");
      const queued = await request(`/api/object-sets/saved/set-one/index-rebuild-materializations${query}`, {
        method: "POST",
        body: { approvalId: approved.approvalId }
      });
      assert.equal(queued.status, 201, JSON.stringify(queued.body));
      assert.equal(queued.body.created, true);
      const retried = await request(`/api/object-sets/saved/set-one/index-rebuild-materializations${query}`, {
        method: "POST",
        body: { approvalId: approved.approvalId }
      });
      assert.equal(retried.status, 200);
      assert.equal(retried.body.created, false);
      const jobId = String((queued.body.job as JsonObject).jobId);
      const beforeCancel = await request(`/api/object-index-rebuild-materializations/${jobId}/reconciliation?projectId=project-one`);
      assert.equal(beforeCancel.status, 200, JSON.stringify(beforeCancel.body));
      assert.equal((beforeCancel.body.reconciliation as JsonObject).state, "awaiting_execution");
      assert.equal((beforeCancel.body.integrity as JsonObject).approvalIntact, true);
      const canceled = await request(`/api/object-index-rebuild-materializations/${jobId}/cancel?projectId=project-one`, {
        method: "POST",
        body: { reason: "Superseded before worker claim." }
      });
      assert.equal(canceled.status, 200, JSON.stringify(canceled.body));
      assert.equal((canceled.body.job as JsonObject).status, "canceled");
      assert.equal(canceled.body.changed, true);
      const afterCancel = await request(`/api/object-index-rebuild-materializations/${jobId}/reconciliation?projectId=project-one`);
      assert.equal(afterCancel.status, 200);
      assert.equal((afterCancel.body.reconciliation as JsonObject).state, "canceled");
      assert.equal((afterCancel.body.approval as JsonObject).status, "approved");
    }, undefined, service, { persistence });
  });

  it("handles object link traversal HTTP endpoints", async () => {
    await withObjectApi(async ({ request }) => {
      let response = await request("/api/object-links/traverse", {
        method: "POST",
        body: {
          objectTypeId: "part",
          objectId: "P-100",
          linkTypeId: "described-by",
          limit: 2
        }
      });
      assert.equal(response.status, 200);
      assert.equal(response.body.kind, "object_link_traversal");
      assert.equal(response.body.direction, "outgoing");
      assert.equal(response.body.total, 2);
      assert.deepEqual(response.body.objectIds, ["DOC-1", "DOC-2"]);
      assert.deepEqual(response.body.missingObjectIds, ["DOC-MISSING"]);
      assert.deepEqual(objectIds(response.body), ["DOC-1", "DOC-2"]);

      response = await request("/api/objects/part/P-100/links/references?direction=incoming&limit=1");
      assert.equal(response.status, 200);
      assert.equal(response.body.kind, "object_link_traversal");
      assert.equal(response.body.direction, "incoming");
      assert.equal(response.body.total, 2);
      assert.deepEqual(response.body.objectIds, ["DOC-1"]);
      assert.deepEqual(response.body.missingObjectIds, []);
      assert.deepEqual(objectIds(response.body), ["DOC-1"]);

      response = await request("/api/object-links/aggregate", {
        method: "POST",
        body: {
          objectTypeId: "part",
          objectIds: ["P-100", "P-101"],
          linkedObjectTypeId: "document",
          linkTypeId: "described-by"
        }
      });
      assert.equal(response.status, 200);
      assert.equal(response.body.kind, "object_link_aggregation");
      assert.deepEqual(response.body.groups, [
        { sourceObjectId: "P-100", objectCount: 2 },
        { sourceObjectId: "P-101", objectCount: 0 }
      ]);
    });
  });

  it("scopes object record reads and saved ObjectSets by project resource", async () => {
    const service = createStaticObjectService(objectRecords(), providerRegistry());
    let savedObjectSetId = "";
    await withObjectApi(async ({ request }) => {
      let response = await request("/api/objects?objectTypeId=Sales");
      assert.equal(response.status, 200);
      assert.equal(response.body.total, 0);
      assert.deepEqual(objectIds(response.body), []);

      response = await request("/api/objects/search?q=Sale");
      assert.equal(response.status, 200);
      assert.equal(response.body.total, 0);

      response = await request("/api/objects/Sales/SO-1");
      assert.equal(response.status, 404);
      assert.equal(response.body.error, "object not found");

      response = await request("/api/objects/Sales/SO-1?projectId=project-two&resourceId=resource-two&resourceType=runtime-agent");
      assert.equal(response.status, 200);
      assert.equal((response.body.record as PlatformObjectRecord).displayName, "Project Two Sale");

      response = await request("/api/object-sets/save?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent", {
        method: "POST",
        body: {
          name: "Scoped Sales",
          query: {
            objectTypeId: "Sales",
            query: "SO-1",
            resourceType: "project-file"
          }
        }
      });
      assert.equal(response.status, 200);
      const saved = response.body.objectSet as JsonObject;
      savedObjectSetId = String(saved.objectSetId);
      assert.equal(saved.projectId, "project-one");
      assert.equal(saved.resourceId, "resource-one");

      response = await request("/api/object-sets/saved?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent");
      assert.equal(response.status, 200);
      assert.equal(response.body.total, 1);
    }, undefined, service);

    await withObjectApi(async ({ request }) => {
      let response = await request("/api/object-sets/saved");
      assert.equal(response.status, 200);
      assert.equal(response.body.total, 0);

      response = await request("/api/object-sets/saved?scope=all");
      assert.equal(response.status, 403);
      assert.equal(response.body.error, "platform admin permission is required for full object scope");

      response = await request("/api/object-sets/saved?projectId=project-two&resourceId=resource-two&resourceType=runtime-agent");
      assert.equal(response.status, 200);
      assert.equal(response.body.total, 0);

      response = await request(`/api/object-sets/saved/${encodeURIComponent(savedObjectSetId)}`);
      assert.equal(response.status, 403);
      assert.equal(response.body.error, "saved object set access denied");

      response = await request(`/api/object-sets/saved/${encodeURIComponent(savedObjectSetId)}?scope=all`);
      assert.equal(response.status, 403);
      assert.equal(response.body.error, "platform admin permission is required for full object scope");

      response = await request(`/api/object-sets/saved/${encodeURIComponent(savedObjectSetId)}?projectId=project-two&resourceId=resource-two&resourceType=runtime-agent`);
      assert.equal(response.status, 403);
      assert.equal(response.body.error, "saved object set access denied");
    }, undefined, service, {
      auth: authService("route-security"),
      projects: projectService("owner", "route-security")
    });
  });

  it("requires explicit project scope for saved ObjectSet writes", async () => {
    let saveCalls = 0;
    const baseService = createStaticObjectService(objectRecords(), providerRegistry());
    const service: PlatformObjectService = {
      ...baseService,
      saveObjectSet: async (...args) => {
        saveCalls += 1;
        return baseService.saveObjectSet!(...args);
      }
    };

    await withObjectApi(async ({ request }) => {
      const response = await request("/api/object-sets/save", {
        method: "POST",
        body: {
          name: "Global Sales",
          query: {
            objectTypeId: "Sales",
            query: "SO-1"
          }
        }
      });
      assert.equal(response.status, 400);
      assert.equal(response.body.error, "objects write access requires projectId");
      assert.equal(saveCalls, 0);
    }, undefined, service);
  });

  it("binds saved ObjectSet ownership to the verified principal", async () => {
    const baseService = createStaticObjectService(objectRecords(), providerRegistry());
    let capturedOwner: string | undefined;
    const service: PlatformObjectService = {
      ...baseService,
      saveObjectSet: async (request, access) => {
        capturedOwner = request.owner;
        return baseService.saveObjectSet!(request, access);
      }
    };

    await withObjectApi(async ({ request }) => {
      const response = await request("/api/object-sets/save?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent", {
        method: "POST",
        body: {
          name: "Verified principal set",
          owner: "spoofed-owner",
          securityPolicyId: "workshop-default",
          query: { objectTypeId: "Sales" }
        }
      });
      assert.equal(response.status, 200, JSON.stringify(response.body));
      assert.equal(capturedOwner, "workshop-user");
      assert.equal((response.body.objectSet as { owner?: string }).owner, "workshop-user");
    }, undefined, service, {
      auth: authService("workshop-user"),
      projects: projectService("owner", "workshop-user")
    });
  });

  it("limits full object scope to platform admins", async () => {
    const service = createStaticObjectService(objectRecords(), providerRegistry());
    await withObjectApi(async ({ request }) => {
      let response = await request("/api/objects?objectTypeId=Sales&scope=all");
      assert.equal(response.status, 403);
      assert.equal(response.body.error, "platform admin permission is required for full object scope");

      response = await request("/api/objects/providers?scope=all");
      assert.equal(response.status, 403);
      assert.equal(response.body.error, "platform admin permission is required for full object scope");
    }, undefined, service, {
      auth: authService("route-user")
    });

    await withObjectApi(async ({ request }) => {
      let response = await request("/api/objects?objectTypeId=Sales&scope=all");
      assert.equal(response.status, 200);
      assert.equal(response.body.total, 2);
      assert.deepEqual(objectIds(response.body), ["SO-1", "SO-1"]);

      response = await request("/api/objects/providers?scope=all");
      assert.equal(response.status, 200);
      assert.deepEqual(providerIds(response.body), ["global-sales", "project-one-sales", "project-two-sales"]);
    }, undefined, service, {
      auth: authService("admin", "admin", ["admin"], ["platform.admin"])
    });
  });

  it("scopes object provider registry by project", async () => {
    await withObjectApi(async ({ request }) => {
      let response = await request("/api/objects/providers");
      assert.equal(response.status, 200);
      assert.deepEqual(providerIds(response.body), ["global-sales"]);
      assert.equal((response.body.summary as JsonObject).providers, 1);

      response = await request("/api/objects/providers?projectId=project-one");
      assert.equal(response.status, 200);
      assert.deepEqual(providerIds(response.body), ["global-sales", "project-one-sales"]);
      assert.equal((response.body.summary as JsonObject).providers, 2);
      assert.equal(((response.body.kernel as JsonObject).adapters as JsonObject[])[0]?.provider, "object_index");

    }, providerRegistry());
  });

  it("serves Windchill plugin materialized sync artifacts through HTTP object routes", async () => {
    const service = createStaticObjectService(
      windchillRouteRecords(),
      windchillRouteProviderRegistry()
    );

    await withObjectApi(async ({ request }) => {
      let response = await request("/api/objects?objectTypeId=WindchillDocument&q=CREO&limit=2");
      assert.equal(response.status, 200);
      assert.equal(response.body.kind, "object_query");
      assert.deepEqual(objectIds(response.body), ["0000000085"]);
      assert.equal(((response.body.items as PlatformObjectRecord[])[0]?.properties ?? {}).documentType, "General");

      response = await request("/api/objects/WindchillCadDocument/ECAD-CONTENT-DEFINITION_TEMPLATE");
      assert.equal(response.status, 200);
      assert.equal((response.body.record as PlatformObjectRecord).displayName, "ECAD - Content Definition");
      assert.equal(((response.body.record as PlatformObjectRecord).properties ?? {}).cadType, "ECAD Definition");

      response = await request("/api/objects/providers");
      assert.equal(response.status, 200);
      assert.equal(
        providerIds(response.body).includes("data-connection.windchill.artifact.WindchillDocument"),
        true
      );
    }, undefined, service);
  });

  it("requires project access before reading project scoped object data", async () => {
    await withObjectApi(async ({ request }) => {
      let response = await request("/api/objects?objectTypeId=Sales&projectId=project-one&resourceId=resource-one");
      assert.equal(response.status, 403);
      assert.equal(response.body.error, "objects project access is forbidden");

      response = await request("/api/objects/providers?projectId=project-one&resourceId=resource-one");
      assert.equal(response.status, 403);
      assert.equal(response.body.error, "objects project access is forbidden");
    }, providerRegistry(), undefined, {
      auth: authService("outsider_user"),
      projects: projectService("viewer", "route-security")
    });
  });

  it("binds datasource inheritance to server-verified project ACL evidence", async () => {
    const base = createStaticObjectService(objectRecords());
    let capturedAccess: PlatformObjectSetAccessRequest | undefined;
    const service: PlatformObjectService = {
      ...base,
      query: async (query, access, options) => {
        capturedAccess = access;
        return base.query(query, access, options);
      }
    };
    await withObjectApi(async ({ request }) => {
      const response = await request(
        "/api/objects?objectTypeId=Sales&projectId=project-one&datasourceAccess=client-forged"
      );
      assert.equal(response.status, 200);
      assert.equal(capturedAccess?.datasourceAccess?.source, "project_acl");
      assert.deepEqual(capturedAccess?.datasourceAccess?.projectIds, ["project-one"]);
      assert.equal(capturedAccess?.datasourceAccess?.dataSourceIds, undefined);
      assert.ok(capturedAccess?.datasourceAccess?.verifiedAt);
    }, undefined, service, {
      auth: authService("route-security"),
      projects: projectService("viewer", "route-security")
    });
  });

  it("simulates object security only with a freshly resolved account principal", async () => {
    const base = createStaticObjectService(objectRecords());
    let capturedAccess: PlatformObjectSetAccessRequest | undefined;
    let resolvedUserId = "";
    const service: PlatformObjectService = {
      ...base,
      explainSecurity: async (objectTypeId, objectId, access) => {
        capturedAccess = access;
        return {
          ok: true,
          kind: "object_security_explain",
          generatedAt: "2026-08-11T00:00:00.000Z",
          objectTypeId,
          objectId,
          principalId: access?.principal?.id,
          decision: {
            ok: false,
            mode: "object_policy",
            objectPolicyIds: ["sales-policy"],
            propertyPolicyIds: [],
            redactedPropertyIds: [],
            reason: "simulated denial"
          },
          record: {
            objectTypeId,
            objectId,
            properties: { secret: "must-not-leak-through-simulation" }
          }
        };
      }
    };
    const auth: PlatformAuthService = {
      ...authService("route-security", "route-security", [], ["ontology.object-security.manage"]),
      resolveObjectSecurityPrincipal: async (userId) => {
        resolvedUserId = userId;
        return { id: userId, markingIds: ["SERVER_RESOLVED"], source: "verified_session" };
      }
    };
    await withObjectApi(async ({ request }) => {
      const denied = await request(
        "/api/objects/security/explain?projectId=project-one",
        {
          method: "POST",
          body: { objectTypeId: "Sales", objectId: "SO-1" }
        }
      );
      assert.equal(denied.status, 403);
      assert.match(String(denied.body.error), /project owner or delegated/i);
    }, undefined, service, {
      auth,
      projects: projectService("member", "route-security")
    });

    await withObjectApi(async ({ request }) => {
      const response = await request(
        "/api/objects/security/explain?projectId=project-one",
        {
          method: "POST",
          body: {
            objectTypeId: "Sales",
            objectId: "SO-1",
            principalId: "target-user",
            principal: { id: "forged", markingIds: ["FORGED"] }
          }
        }
      );
      assert.equal(response.status, 200);
      assert.equal(response.body.kind, "object_security_explain");
      assert.equal(response.body.record, undefined);
      assert.equal(resolvedUserId, "target-user");
      assert.equal(capturedAccess?.principal?.id, "target-user");
      assert.deepEqual(capturedAccess?.principal?.markingIds, ["SERVER_RESOLVED"]);
      assert.equal(capturedAccess?.datasourceAccess?.source, "project_acl");
    }, undefined, service, {
      auth,
      projects: projectService("member", "route-security", ["ontology.object-security.manage"])
    });
  });

  it("uses the authenticated session principal instead of body actor when saving ObjectSet policies", async () => {
    let capturedRequest: PlatformObjectSetPolicySaveRequest | undefined;
    const service = capturingObjectService((request) => {
      capturedRequest = request;
    });

    await withObjectApi(async ({ request }) => {
      const response = await request("/api/object-sets/policies", {
        method: "POST",
        body: {
          policyId: "custom-sensitive",
          label: "Custom Sensitive",
          modes: ["read"],
          groupIds: ["operators"],
          expectedUpdatedAt: null,
          actor: "spoofed-admin"
        }
      });

      assert.equal(response.status, 200);
      assert.equal(capturedRequest?.actor, "route-security");
      assert.deepEqual(capturedRequest?.groupIds, ["operators"]);
      assert.equal((response.body.policy as { updatedBy?: string }).updatedBy, "route-security");
    }, undefined, service, {
      auth: authService("route-security", "route-security", [], ["object-sets:policy:write"])
    });
  });

  it("requires an ObjectSet policy version token at the HTTP boundary", async () => {
    await withObjectApi(async ({ request }) => {
      const response = await request("/api/object-sets/policies", {
        method: "POST",
        body: {
          policyId: "missing-version-policy",
          modes: ["read"]
        }
      });

      assert.equal(response.status, 400);
      assert.match(String(response.body.error), /expectedUpdatedAt is required/);
    }, undefined, undefined, {
      auth: authService("route-security", "route-security", [], ["object-sets:policy:write"])
    });
  });

  it("serves a metadata-only group directory to ObjectSet policy managers", async () => {
    const auth = authService("policy-manager", "policy-manager", [], ["object-sets:policy:write"]);
    let capturedActor: string | undefined;
    let capturedQuery: Record<string, unknown> | undefined;
    auth.listProjectPrincipals = async (actor, query) => {
      capturedActor = actor.userId;
      capturedQuery = query as Record<string, unknown>;
      return {
        ok: true,
        kind: "platform_project_principals",
        generatedAt: "2026-08-12T00:00:00.000Z",
        total: 1,
        items: [{
          principalId: "group-reviewers",
          principalType: "group",
          displayName: "Reviewers",
          status: "active"
        }],
        page: { limit: 100, nextCursor: null }};
    };
    await withObjectApi(async ({ request }) => {
      const response = await request("/api/object-sets/policy-groups");
      assert.equal(response.status, 200);
      assert.deepEqual(response.body.items, [{
        principalId: "group-reviewers",
        principalType: "group",
        displayName: "Reviewers",
        status: "active"
      }]);
      assert.equal(capturedActor, "policy-manager");
      assert.deepEqual(capturedQuery, { limit: 100, principalType: "group" });
    }, undefined, undefined, { auth });
  });

  it("does not expose the ObjectSet policy group directory to ordinary ObjectSet writers", async () => {
    const auth = authService("object-writer", "object-writer", [], ["object-sets:write:all"]);
    auth.listProjectPrincipals = async () => {
      throw new Error("group directory must not be called");
    };
    await withObjectApi(async ({ request }) => {
      const response = await request("/api/object-sets/policy-groups");
      assert.equal(response.status, 403);
      assert.equal(response.body.error, "saved ObjectSet policy management access denied");
    }, undefined, undefined, { auth });
  });

  it("rejects retired role-based ObjectSet policy sharing at the HTTP boundary", async () => {
    await withObjectApi(async ({ request }) => {
      const response = await request("/api/object-sets/policies", {
        method: "POST",
        body: {
          policyId: "legacy-role-policy",
          modes: ["read"],
          expectedUpdatedAt: null,
          roles: ["operator"]
        }
      });

      assert.equal(response.status, 400);
      assert.match(String(response.body.error), /roles are retired/i);
    }, undefined, undefined, {
      auth: authService("route-security", "route-security", [], ["object-sets:policy:write"])
    });
  });

  it("rejects unknown or disabled ObjectSet policy groups", async () => {
    const auth = authService("route-security", "route-security", [], ["object-sets:policy:write"]);
    auth.validateObjectSecurityReferences = async () => ({
      ok: true,
      kind: "platform_object_security_reference_validation",
      generatedAt: "2026-08-12T00:00:00.000Z",
      unknownUserIds: [],
      disabledUserIds: [],
      unknownGroupIds: ["missing-group"],
      disabledGroupIds: ["disabled-group"],
      unknownRoleIds: [],
      unknownPermissionIds: []
    });
    await withObjectApi(async ({ request }) => {
      const response = await request("/api/object-sets/policies", {
        method: "POST",
        body: {
          policyId: "invalid-group-policy",
          modes: ["read"],
          expectedUpdatedAt: null,
          groupIds: ["missing-group", "disabled-group"]
        }
      });

      assert.equal(response.status, 409);
      assert.match(String(response.body.error), /missing-group/);
      assert.match(String(response.body.error), /disabled-group/);
    }, undefined, undefined, { auth });
  });

  it("passes the authenticated session tenant to ObjectSet policy services", async () => {
    let capturedAccess: PlatformObjectSetAccessRequest | undefined;
    const service = capturingObjectService((_request, access) => {
      capturedAccess = access;
    });

    await withObjectApi(async ({ request }) => {
      const response = await request("/api/object-sets/policies", {
        method: "POST",
        body: {
          policyId: "tenant-policy",
          label: "Tenant Policy",
          modes: ["read"],
          expectedUpdatedAt: null
        }
      });

      assert.equal(response.status, 200);
      assert.equal(capturedAccess?.organizationId, "org-route");
      assert.equal(capturedAccess?.spaceId, "space-route");
    }, undefined, service, {
      auth: authService("tenant-security", "tenant-security", [], ["object-sets:policy:write"], "org-route", "space-route")
    });
  });

  it("uses the authenticated session principal instead of request headers for ObjectSet policy writes", async () => {
    let capturedRequest: PlatformObjectSetPolicySaveRequest | undefined;
    const service = capturingObjectService((request) => {
      capturedRequest = request;
    });

    await withObjectApi(async ({ request }) => {
      const response = await request("/api/object-sets/policies", {
        method: "POST",
        headers: {
          "X-Platform-Principal": "header-security",
          "X-Platform-Roles": "security"
        },
        body: {
          policyId: "session-sensitive",
          label: "Session Sensitive",
          modes: ["read"],
          groupIds: ["operators"],
          expectedUpdatedAt: null,
          actor: "body-spoof"
        }
      });

      assert.equal(response.status, 200);
      assert.equal(capturedRequest?.actor, "session-security");
      assert.equal((response.body.policy as { updatedBy?: string }).updatedBy, "session-security");
    }, undefined, service, {
      auth: authService("session-security", "session-security", [], ["object-sets:policy:write"])
    });
  });

  it("returns route errors for invalid object requests", async () => {
    await withObjectApi(async ({ request }) => {
      let response = await request("/api/objects/query", {
        method: "POST",
        body: "{"
      });
      assert.equal(response.status, 400);
      assert.equal(response.body.error, "invalid JSON request body");

      response = await request("/api/object-links/traverse", {
        method: "POST",
        body: { objectTypeId: "part" }
      });
      assert.equal(response.status, 400);
      assert.equal(response.body.error, "invalid request body");
      assert.equal(response.body.code, "INVALID_REQUEST_SCHEMA");
      assert.deepEqual((response.body.issues as Array<{ path: string }>).map((issue) => issue.path), [
        "objectId",
        "linkTypeId"
      ]);
    });
  });

  it("keeps interactive access but rejects an unselected object type under an application token", async () => {
    const requirements: Array<{ operation: string; resourceIds: string[] }> = [];
    const authorizeToken: DeveloperApplicationService["authorizeToken"] = async (_token, requirement) => {
      const resourceIds = requirement.resources?.map(({ id }) => id) ?? [];
      requirements.push({ operation: requirement.operation, resourceIds });
      if (resourceIds.some((resourceId) => resourceId !== "part")) {
        throw new DeveloperApplicationError("application token resource is not allowed", 403, "APPLICATION_RESOURCE_FORBIDDEN");
      }
      return {} as never;
    };
    const developerApplications = {
      authorizeToken
    } as unknown as DeveloperApplicationService;
    await withObjectApi(async ({ request }) => {
      const scopedSales = "/api/objects/Sales/SO-1?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent";
      const interactive = await request(scopedSales);
      assert.equal(interactive.status, 200);

      const restricted = await request(scopedSales, {
        headers: { "X-Foundry-Application-Token": "fat1.restricted.signature" }
      });
      assert.equal(restricted.status, 403);
      assert.equal(restricted.body.code, "APPLICATION_RESOURCE_FORBIDDEN");

      const restrictedChoropleth = await request("/api/objects/choropleth?projectId=project-one", {
        method: "POST",
        headers: { "X-Foundry-Application-Token": "fat1.restricted.signature" },
        body: {
          factObjectTypeId: "part",
          regionPropertyId: "regionCode",
          regionObjectTypeId: "RegionShape",
          regionIdentityPropertyId: "regionCode",
          regionShapeBindingId: "boundary",
          value: { kind: "standard", metric: { operation: "count" } }
        }
      });
      assert.equal(restrictedChoropleth.status, 403);
      assert.equal(restrictedChoropleth.body.code, "APPLICATION_RESOURCE_FORBIDDEN");
      assert.deepEqual(requirements, [{
        operation: "objects.read",
        resourceIds: ["Sales"]
      }, {
        operation: "objects.query",
        resourceIds: ["part", "RegionShape"]
      }]);

      const maintenancePreflight = await request(
        "/api/object-sets/saved/set-one/index-rebuild-preflight?at=2026-07-20T11:30:00Z&objectTypeId=part&longitudePropertyId=lon&latitudePropertyId=lat&projectId=project-one",
        { headers: { "X-Foundry-Application-Token": "fat1.restricted.signature" } }
      );
      assert.equal(maintenancePreflight.status, 403);
      assert.match(String(maintenancePreflight.body.error), /application token cannot access/i);
    }, undefined, undefined, { developerApplications });
  });

  it("publishes and reads Object Tiles through authenticated project scope", async () => {
    const base = createStaticObjectService(objectRecords());
    const observedAccess: PlatformObjectSetAccessRequest[] = [];
    const observedTileRequests: PlatformMapObjectTileReadRequest[] = [];
    const service: PlatformObjectService = {
      ...base,
      objectTileProvider: async (request, access) => {
        observedAccess.push(access ?? {});
        return {
          ok: true,
          kind: "map_object_tile_provider",
          generatedAt: "2026-07-27T00:00:00.000Z",
          provider: {
            providerId: "provider-one",
            objectSetId: "set-one",
            objectSetGeneratedAt: "2026-07-27T00:00:00.000Z",
            objectTypeId: request.query.objectTypeId!,
            bindingIds: request.bindingIds,
            sourceId: "object-tiles-provider-one",
            sourceLayer: "objects",
            urlTemplate: "/api/object-tiles/set-one/WyJwb3NpdGlvbiJd/{z}/{x}/{y}.mvt?projectId=project-one",
            minZoom: 0,
            maxZoom: 22,
            featureLimit: 20_000,
            refreshAfterSeconds: 30,
            coverage: {
              objectSetMembers: 1,
              indexedObjects: 1,
              spatialObjects: 1,
              spatialFeatures: 1,
              state: "available"
            }
          }
        };
      },
      objectTile: async (tileRequest, access) => {
        observedTileRequests.push(tileRequest);
        observedAccess.push(access ?? {});
        return {
          content: Uint8Array.from([0x1a, 0x02]),
          objectSetGeneratedAt: "2026-07-27T00:00:00.000Z",
          etag: "\"object-tile-one\""
        };
      }
    };
    await withObjectApi(async ({ request }) => {
      const provider = await request("/api/object-tiles/providers?projectId=project-one", {
        method: "POST",
        body: {
          query: { objectTypeId: "part" },
          bindingIds: ["position"]
        }
      });
      assert.equal(provider.status, 201);
      assert.equal(provider.body.kind, "map_object_tile_provider");

      const tile = await request("/api/object-tiles/set-one/WyJwb3NpdGlvbiJd/10/812/505.mvt?projectId=project-one&objectSetVersion=2026-07-27T00%3A00%3A00.000Z");
      assert.equal(tile.status, 200);
      assert.deepEqual([...tile.content], [0x1a, 0x02]);
      assert.equal(tile.headers.get("content-type"), "application/vnd.mapbox-vector-tile");
      assert.equal(
        tile.headers.get("cache-control"),
        "private, max-age=30, stale-while-revalidate=120"
      );
      assert.equal(tile.headers.get("etag"), "\"object-tile-one\"");
      assert.equal(tile.headers.get("x-object-set-generated-at"), "2026-07-27T00:00:00.000Z");
      assert.deepEqual(observedTileRequests, [{
        objectSetId: "set-one",
        objectSetGeneratedAt: "2026-07-27T00:00:00.000Z",
        bindingIds: ["position"],
        z: 10,
        x: 812,
        y: 505
      }]);
      assert.deepEqual(observedAccess.map(({ projectId, mode }) => ({ projectId, mode })), [
        { projectId: "project-one", mode: "read" },
        { projectId: "project-one", mode: "read" }
      ]);
    }, undefined, service);
  });
});

async function withObjectApi(run: (context: {
  request: (path: string, options?: ApiRequestOptions) => Promise<ApiResponse>;
  service: PlatformObjectService;
}) => Promise<void>, providers?: PlatformObjectProviderRegistryResponse, serviceOverride?: PlatformObjectService, options: {
  auth?: PlatformAuthService;
  developerApplications?: DeveloperApplicationService;
  projects?: PlatformProjectService;
  persistence?: PlatformPersistenceService;
} = {}): Promise<void> {
  const service = serviceOverride ?? createStaticObjectService(objectRecords(), providers);
  const server = createServer((request, response) => {
    void (async () => {
      const handled = await handleObjectRoutes(
        request,
        response,
        new URL(request.url ?? "/", "http://127.0.0.1"),
        {
          objects: service,
          projects: options.projects ?? projectService("owner", "route-security"),
          developerApplications: options.developerApplications,
          persistence: options.persistence,
          auth: options.auth ?? authService("route-security", "route-security", [], ["platform.admin"])
        }
      );
      if (!handled) {
        response.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
        response.end(JSON.stringify({ error: "not found" }));
      }
    })().catch((error: unknown) => {
      response.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
      response.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
    });
  });

  try {
    await listen(server);
    const { port } = server.address() as AddressInfo;
    await run({
      service,
      request: async (path, options = {}) => {
        const hasBody = options.body !== undefined;
        const response = await fetch(`http://127.0.0.1:${port}${path}`, {
          method: options.method ?? "GET",
          headers: hasBody
            ? { "Content-Type": "application/json", ...options.headers }
            : options.headers,
          body: hasBody
            ? typeof options.body === "string"
              ? options.body
              : JSON.stringify(options.body)
            : undefined
        });
        const content = new Uint8Array(await response.arrayBuffer());
        const contentType = response.headers.get("content-type") ?? "";
        return {
          status: response.status,
          body: contentType.includes("application/json")
            ? JSON.parse(new TextDecoder().decode(content)) as JsonObject
            : {},
          content,
          headers: response.headers
        };
      }
    });
  } finally {
    await close(server);
  }
}

function authService(
  userId: string,
  username = userId,
  roles: string[] = [],
  permissions: string[] = [],
  organizationId = "org-route",
  defaultSpaceId = "space-route"
): PlatformAuthService {
  return {
    validateObjectSecurityReferences: async () => ({
      ok: true,
      kind: "platform_object_security_reference_validation",
      generatedAt: "2026-08-12T00:00:00.000Z",
      unknownUserIds: [],
      disabledUserIds: [],
      unknownGroupIds: [],
      disabledGroupIds: [],
      unknownRoleIds: [],
      unknownPermissionIds: []
    }),
    currentSession: async () => ({
      ok: true,
      authenticated: true,
      user: {
        userId,
        username,
        displayName: username,
        ...(organizationId ? { organizationId } : {}),
        ...(defaultSpaceId ? { defaultSpaceId } : {}),
        status: "active",
        roles,
        groups: [],
        permissions,
        createdAt: "2026-06-05T00:00:00.000Z",
        updatedAt: "2026-06-05T00:00:00.000Z"
      },
      principal: {
        id: userId,
        displayName: username,
        roles,
        groups: [],
        permissions,
        source: "verified_session"
      },
      session: {
        sessionId: `session-${userId}`,
        userId,
        organizationId,
        spaceId: defaultSpaceId,
        issuedAt: "2026-06-05T00:00:00.000Z",
        expiresAt: "2026-06-05T01:00:00.000Z",
        lastSeenAt: "2026-06-05T00:00:00.000Z",
        credentialSource: "cookie",
        authenticationMethods: ["password", "totp"],
        assurance: "multi_factor"
      },
      auth: {
        ok: true,
        kind: "platform_auth_status",
        generatedAt: "2026-06-05T00:00:00.000Z",
        enabled: true,
        requireLogin: true,
        bootstrapRequired: false,
        users: {
          total: 1,
          active: 1,
          disabled: 0
        },
        sessions: {
          active: 1
        },
        persistence: {
          backend: "postgres"
        },
        cookie: {
          name: "platform_session",
          secure: false,
          sameSite: "Lax",
          httpOnly: true,
          maxAgeSeconds: 3600
        }
      }
    })
  } as unknown as PlatformAuthService;
}

function projectService(
  role: PlatformProjectRole,
  memberUserId: string,
  capabilities: PlatformProjectOntologyCapability[] = []
): PlatformProjectService {
  const unused = async (): Promise<never> => {
    throw new Error("not used");
  };
  return {
    listProjects: unused,
    getProject: async (projectId: string, options: PlatformProjectAccessOptions = {}) => ({
      ok: true,
      kind: "platform_project",
      generatedAt: "2026-06-06T00:00:00.000Z",
      project: options.unrestricted || options.actor === memberUserId
        ? projectRecord(projectId, memberUserId, role, capabilities)
        : null
    }),
    createProject: unused,
    listProjectMembers: unused,
    updateProjectMember: unused,
    removeProjectMember: unused,
    listResourceTypes: unused,
    listResources: async (projectId: string, options: PlatformProjectAccessOptions = {}) => ({
      ok: true,
      kind: "platform_project_resources",
      generatedAt: "2026-06-06T00:00:00.000Z",
      total: options.unrestricted || options.actor === memberUserId ? 2 : 0,
      items: options.unrestricted || options.actor === memberUserId
        ? [projectResource(projectId, "resource-one"), projectResource(projectId, "resource-two")]
        : [],
      page: { limit: 100, nextCursor: null }}),
    getResource: async (projectId: string, resourceId: string, options: PlatformProjectAccessOptions = {}) => ({
      ok: true,
      kind: "platform_project_resource",
      generatedAt: "2026-06-06T00:00:00.000Z",
      resource: options.unrestricted || options.actor === memberUserId
        ? projectResource(projectId, resourceId)
        : null
    }),
    createResource: unused,
    updateResource: unused,
    archiveResource: unused,
    listResourceFiles: unused,
    readResourceFile: unused
  } as unknown as PlatformProjectService;
}

function projectRecord(
  projectId: string,
  memberUserId: string,
  role: PlatformProjectRole,
  capabilities: PlatformProjectOntologyCapability[] = []
): PlatformProjectRecord {
  return {
    projectId,
    name: "Project One",
    portfolio: "Tests",
    role: "owner",
    status: "active",
    icon: "folder-close",
    createdAt: "2026-06-06T00:00:00.000Z",
    createdBy: memberUserId,
    updatedAt: "2026-06-06T00:00:00.000Z",
    updatedBy: memberUserId,
    tags: [],
    members: [{
      principalId: memberUserId,
      role,
      ...(capabilities.length ? { capabilities } : {}),
      addedAt: "2026-06-06T00:00:00.000Z",
      addedBy: memberUserId
    }]
  };
}

function projectResource(projectId: string, resourceId: string): PlatformProjectResourceRecord {
  return {
    resourceId,
    projectId,
    kind: "workspace",
    resourceType: "runtime-agent",
    name: "Resource One",
    status: "active",
    icon: "cube",
    tags: [],
    createdAt: "2026-06-06T00:00:00.000Z",
    createdBy: "route-security",
    updatedAt: "2026-06-06T00:00:00.000Z",
    updatedBy: "route-security",
    metadata: {}
  };
}

function capturingObjectService(
  onPolicySave: (request: PlatformObjectSetPolicySaveRequest, access?: PlatformObjectSetAccessRequest) => void
): PlatformObjectService {
  const service = createStaticObjectService(objectRecords());
  return {
    ...service,
    saveObjectSetPolicy: async (request, access) => {
      onPolicySave(request, access);
      return service.saveObjectSetPolicy!(request, access);
    }
  };
}

function objectIds(body: JsonObject): string[] {
  const records = (body.kind === "object_link_traversal" ? body.records : body.items) as PlatformObjectRecord[];
  return records.map((record) => record.objectId);
}

function providerIds(body: JsonObject): string[] {
  const providers = body.providers as Array<{ id: string }>;
  return providers.map((provider) => provider.id);
}

function objectRecords(): PlatformObjectRecord[] {
  return [
    {
      objectTypeId: "part",
      objectId: "P-100",
      displayName: "Pump Housing",
      properties: { number: "P-100", state: "Released", family: "pump", kernel: objectKernel("P-100") },
      timeSeries: {
        properties: {
          temperature: Array.from({ length: 6 }, (_, index) => ({
            timestamp: `2026-07-25T00:00:0${index}.000Z`,
            value: 10 + index
          }))
        }
      },
      links: { "described-by": ["DOC-1", "DOC-2", "DOC-MISSING", "DOC-1"] }
    },
    {
      objectTypeId: "part",
      objectId: "P-101",
      displayName: "Pump Impeller",
      properties: { number: "P-101", state: "Released", family: "pump" }
    },
    {
      objectTypeId: "part",
      objectId: "P-102",
      displayName: "Valve Body",
      properties: { number: "P-102", state: "Draft", family: "valve" }
    },
    {
      objectTypeId: "document",
      objectId: "DOC-1",
      displayName: "Pump Housing Spec",
      properties: { number: "DOC-1" },
      links: { references: ["P-100"] }
    },
    {
      objectTypeId: "document",
      objectId: "DOC-2",
      displayName: "Pump Drawing",
      properties: { number: "DOC-2" },
      links: { references: ["P-100"] }
    },
    {
      objectTypeId: "Sales",
      objectId: "SO-1",
      displayName: "Project One Sale",
      properties: { order_id: "SO-1", amount: 100 },
      source: {
        sourceSystem: "foundry-project-files",
        dataSourceId: "dataset:project-one:resource-one",
        recordId: "SO-1"
      }
    },
    {
      objectTypeId: "Sales",
      objectId: "SO-1",
      displayName: "Project Two Sale",
      properties: { order_id: "SO-1", amount: 200 },
      source: {
        sourceSystem: "foundry-project-files",
        dataSourceId: "dataset:project-two:resource-two",
        recordId: "SO-1"
      }
    }
  ];
}

function objectKernel(objectId: string) {
  return platformDatasetKernelMetadata({
    lineage: {
      upstream: [{
        provider: "object_index",
        sourceId: "route-test-source"
      }],
      downstream: [{
        datasetId: "dataset:parts",
        objectTypeId: "part"
      }],
      evidence: [`object-record:${objectId}`]
    }
  });
}

function windchillRouteRecords(): PlatformObjectRecord[] {
  return [{
    objectTypeId: "WindchillDocument",
    objectId: "0000000085",
    displayName: "WCAI-CREO-SW-MICRO - sw_micro_",
    properties: {
      number: "0000000085",
      name: "WCAI-CREO-SW-MICRO - sw_micro_",
      documentType: "General",
      folder: "/WCAI Creo Native Engineering"
    },
    source: {
      sourceSystem: "windchill",
      dataSourceId: "entityset:DocMgmt/Documents",
      providerId: "data-connection.windchill.artifact.WindchillDocument"
    },
    updatedAt: "2026-06-13T00:00:01.000Z"
  }, {
    objectTypeId: "WindchillCadDocument",
    objectId: "ECAD-CONTENT-DEFINITION_TEMPLATE",
    displayName: "ECAD - Content Definition",
    properties: {
      number: "ECAD-CONTENT-DEFINITION_TEMPLATE",
      name: "ECAD - Content Definition",
      cadType: "ECAD Definition",
      authoringApplication: "ECAD Neutral"
    },
    source: {
      sourceSystem: "windchill",
      dataSourceId: "entityset:CADDocumentMgmt/CADDocuments",
      providerId: "data-connection.windchill.artifact.WindchillCadDocument"
    },
    updatedAt: "2026-06-13T00:00:01.000Z"
  }];
}

function windchillRouteProviderRegistry(): PlatformObjectProviderRegistryResponse {
  const providers: PlatformObjectProviderRegistryResponse["providers"] = [{
    id: "data-connection.windchill.artifact.WindchillDocument",
    objectTypeId: "WindchillDocument",
    dataSourceId: "entityset:DocMgmt/Documents",
    mode: "derived",
    primaryKey: "number",
    displayField: "name",
    links: []
  }, {
    id: "data-connection.windchill.artifact.WindchillCadDocument",
    objectTypeId: "WindchillCadDocument",
    dataSourceId: "entityset:CADDocumentMgmt/CADDocuments",
    mode: "derived",
    primaryKey: "number",
    displayField: "name",
    links: []
  }];
  return {
    ok: true,
    kind: "object_provider_registry",
    generatedAt: "2026-06-13T00:00:00.000Z",
    summary: {
      providers: providers.length,
      objectTypes: providers.length,
      dataSources: providers.length,
      links: 0,
      modes: { derived: providers.length }
    },
    providers
  };
}

function providerRegistry(): PlatformObjectProviderRegistryResponse {
  const providers: PlatformObjectProviderRegistryResponse["providers"] = [
    objectProvider("global-sales", "source.global"),
    objectProvider("project-one-sales", "dataset:project-one:resource-one"),
    objectProvider("project-two-sales", "dataset:project-two:resource-two")
  ];
  return {
    ok: true,
    kind: "object_provider_registry",
    generatedAt: "2026-06-03T00:00:00.000Z",
    summary: {
      providers: providers.length,
      objectTypes: 1,
      dataSources: providers.length,
      links: 0,
      modes: { dataset: providers.length }
    },
    providers
  };
}

function objectProvider(id: string, dataSourceId: string): PlatformObjectProviderRegistryResponse["providers"][number] {
  return {
    id,
    objectTypeId: "Sales",
    dataSourceId,
    mode: "dataset",
    primaryKey: "order_id",
    displayField: "order_id",
    lineage: {
      providerVersion: "object-route-provider-test-v1",
      pluginId: id
    },
    links: []
  };
}

async function listen(server: Server): Promise<void> {
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
}

async function close(server: Server): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => {
      if (error) reject(error);
      else resolve();
    });
  });
}
