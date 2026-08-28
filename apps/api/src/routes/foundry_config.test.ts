import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { createMemoryPlatformPersistence } from "../core/persistence/platform_persistence_memory.test_support.js";
import {
  listPlatformDatasetKernelActiveViewTestRecords
} from "../core/persistence/platform_dataset_kernel_projection_test_support.js";
import { createOntologyOverlayPromotionMetadata } from "../platform/foundry-config/foundry_config_overlay_artifacts.js";
import type { PlatformPersistenceService } from "../core/persistence/platform_persistence_service.js";
import {
  approveFoundryConfigOntologyOverlayImport,
  createFoundryConfigDraft,
  createObjectTypesDeleteDraft,
  createOntologyResourcesDeleteDraft,
  exportFoundryConfigOntologyOverlays,
  getFoundryConfigDraft,
  getFoundryConfigWorkspace,
  getOntologyWorkingState,
  getOntologyWorkingStateHistory,
  importFoundryConfigOntologyOverlays,
  listFoundryConfigDrafts,
  listFoundryConfigOntologyOverlayApprovals,
  listOntologyWorkingStates,
  publishFoundryConfigDraft,
  previewObjectTypesDeleteDraft,
  previewOntologyResourcesDeleteDraft,
  rebuildFoundryConfigOntologyDefinitionProjections,
  rejectFoundryConfigDraft,
  rebaseOntologyWorkingState,
  resolveOntologyWorkingStateConflicts,
  saveOntologySchemaMigrationPlan,
  reviewOntologyWorkingStateResource,
  requestFoundryConfigDraftReview,
  validateFoundryConfigDraft
} from "../platform/foundry-config/foundry_config.js";
import type {
  FoundryConfigDraftKind,
  FoundryConfigDraftCreateRequest,
  FoundryConfigDraftRecord,
  FoundryConfigDraftStatus,
  FoundryConfigOntologyOverlayApprovalRecord,
  FoundryConfigOntologyOverlayBundle,
  FoundryConfigTransitionRequest
} from "../platform/foundry-config/foundry_config_types.js";
import type { FoundryConfigValidationContext } from "../platform/foundry-config/foundry_config.js";
import type { PlatformTenantScope } from "../platform/tenancy/platform_tenant_scope.js";
import type { ActionTypeRegistryResponse } from "#shared/actions";
import type { OntologyRegistryResponse } from "#shared/ontology";
import type { PlatformFoundryConfigService } from "../core/runtime/platform_runtime_services.js";
import {
  PLATFORM_PERMISSION_ONTOLOGY_EDIT,
  PLATFORM_PERMISSION_PLATFORM_ADMIN,
  type PlatformAuthService,
  type PlatformAuthUser
} from "../platform/identity/platform_auth.js";
import type {
  PlatformProjectOntologyCapability,
  PlatformProjectOntologyResourceAccessPolicy,
  PlatformProjectRecord,
  PlatformProjectResourceRecord,
  PlatformProjectRole,
  PlatformProjectService
} from "../platform/projects/platform_project_contract.js";
import { handleFoundryConfigRoutes } from "./foundry_config.js";

type JsonObject = Record<string, unknown>;

interface ApiResponse {
  status: number;
  body: JsonObject;
}

interface ApiRequestOptions {
  method?: string;
  body?: unknown;
  headers?: Record<string, string>;
}

describe("foundry config routes", () => {
  it("binds Foundry Config writes and reads to the authenticated request tenant", async () => {
    const tenant = { organizationId: "org-route", spaceId: "space-route" };
    await withFoundryConfigApi(async ({ request, service }) => {
      const created = await request("/api/foundry-config/drafts", {
        method: "POST",
        body: { title: "Tenant Route Draft", projectId: "project-one", payload: {} }
      });
      assert.equal(created.status, 201, JSON.stringify(created.body));

      const visible = await service.forTenant(tenant).listDrafts({ limit: 10, projectId: "project-one" });
      const hidden = await service.listDrafts({ limit: 10, projectId: "project-one" });
      assert.deepEqual(visible.map((draft) => draft.title), ["Tenant Route Draft"]);
      assert.deepEqual(hidden, []);
    }, {
      auth: authService(authUser({
        userId: "route-admin",
        username: "route-admin",
        displayName: "Route Admin",
        organizationId: tenant.organizationId,
        defaultSpaceId: tenant.spaceId,
        permissions: [PLATFORM_PERMISSION_PLATFORM_ADMIN]
      }), { principalPermissions: [PLATFORM_PERMISSION_PLATFORM_ADMIN] })
    });
  });

  it("returns a 400 route error for malformed JSON bodies", async () => {
    await withFoundryConfigApi(async ({ request }) => {
      const response = await request("/api/foundry-config/ontology-overlays/approve", {
        method: "POST",
        body: "{"
      });
      assert.equal(response.status, 400);
      assert.equal(response.body.error, "invalid JSON request body");
    });
  });

  it("filters drafts and workspace summaries by project resource scope", async () => {
    await withFoundryConfigApi(async ({ request, tempRoot, persistence }) => {
      await createFoundryConfigDraft(tempRoot, {
        kind: "ontology_object_type",
        objectType: objectTypePayload("ScopedAsset", "Scoped Asset"),
        projectId: "project-one",
        resourceId: "file-one",
        resourceName: "Sales.csv",
        createdBy: "test-seed"
      }, {}, persistence);
      await createFoundryConfigDraft(tempRoot, {
        kind: "ontology_object_type",
        objectType: objectTypePayload("OtherAsset", "Other Asset"),
        projectId: "project-two",
        resourceId: "file-two",
        resourceName: "Other.csv",
        createdBy: "test-seed"
      }, {}, persistence);

      let response = await request("/api/foundry-config/drafts?projectId=project-one&resourceId=file-one");
      assert.equal(response.status, 200);
      const drafts = response.body.items as FoundryConfigDraftRecord[];
      assert.equal(drafts.length, 1);
      assert.equal(drafts[0].projectId, "project-one");
      assert.equal(drafts[0].resourceId, "file-one");
      assert.equal(drafts[0].resourceName, "Sales.csv");
      assert.deepEqual(drafts[0].payload.projectBinding as JsonObject, {
        projectId: "project-one",
        resourceId: "file-one",
        resourceName: "Sales.csv"
      });

      response = await request("/api/foundry-config/workspace?projectId=project-one");
      assert.equal(response.status, 200);
      assert.deepEqual(response.body.summary, {
        total: 1,
        draft: 1,
        validated: 0,
        in_review: 0,
        published: 0,
        rejected: 0
      });
    });
  });

  it("filters restricted ontology drafts from list, workspace, and direct reads", async () => {
    const memberId = "route-member";
    const resourceAccess: PlatformProjectOntologyResourceAccessPolicy[] = [{
      resourceKind: "object_type",
      resourceId: "HiddenAsset",
      inheritance: "restricted",
      grants: []
    }];
    await withFoundryConfigApi(async ({ request, tempRoot, persistence }) => {
      const visible = await createFoundryConfigDraft(tempRoot, {
        kind: "ontology_object_type",
        objectType: objectTypePayload("VisibleAsset", "Visible Asset"),
        projectId: "project-one",
        createdBy: "test-seed"
      }, {}, persistence);
      const hidden = await createFoundryConfigDraft(tempRoot, {
        kind: "ontology_object_type",
        objectType: objectTypePayload("HiddenAsset", "Hidden Asset"),
        projectId: "project-one",
        createdBy: "test-seed"
      }, {}, persistence);

      const listed = await request("/api/foundry-config/drafts?projectId=project-one");
      assert.equal(listed.status, 200);
      assert.deepEqual(
        (listed.body.items as FoundryConfigDraftRecord[]).map((draft) => draft.draftId),
        [visible.draft.draftId]
      );

      const workspace = await request("/api/foundry-config/workspace?projectId=project-one");
      assert.equal(workspace.status, 200);
      assert.equal((workspace.body.summary as JsonObject).total, 1);
      assert.deepEqual(
        (workspace.body.drafts as FoundryConfigDraftRecord[]).map((draft) => draft.draftId),
        [visible.draft.draftId]
      );

      const direct = await request(
        `/api/foundry-config/drafts/${encodeURIComponent(hidden.draft.draftId)}?projectId=project-one`
      );
      assert.equal(direct.status, 404);
      assert.equal(direct.body.error, "foundry config draft resource was not found");
    }, {
      projects: projectAccessService("member", memberId, undefined, [], resourceAccess),
      auth: authService(authUser({
        userId: memberId,
        username: memberId,
        displayName: "Route Member",
        permissions: []
      }))
    });
  });

  it("returns draft list cursors for project-scoped pages", async () => {
    await withFoundryConfigApi(async ({ request, tempRoot, persistence }) => {
      await createFoundryConfigDraft(tempRoot, {
        kind: "ontology_object_type",
        objectType: objectTypePayload("FirstAsset", "First Asset"),
        projectId: "project-one",
        resourceId: "file-one",
        createdBy: "test-seed"
      }, {}, persistence);
      await createFoundryConfigDraft(tempRoot, {
        kind: "ontology_object_type",
        objectType: objectTypePayload("SecondAsset", "Second Asset"),
        projectId: "project-one",
        resourceId: "file-one",
        createdBy: "test-seed"
      }, {}, persistence);

      const first = await request("/api/foundry-config/drafts?projectId=project-one&resourceId=file-one&limit=1");
      assert.equal(first.status, 200);
      assert.equal((first.body.items as FoundryConfigDraftRecord[]).length, 1);
      const firstPage = first.body.page as JsonObject;
      assert.equal(typeof firstPage.nextCursor, "string");

      const second = await request(`/api/foundry-config/drafts?projectId=project-one&resourceId=file-one&limit=1&cursor=${encodeURIComponent(firstPage.nextCursor as string)}`);
      assert.equal(second.status, 200);
      assert.equal((second.body.items as FoundryConfigDraftRecord[]).length, 1);
      assert.notEqual(
        (second.body.items as FoundryConfigDraftRecord[])[0].draftId,
        (first.body.items as FoundryConfigDraftRecord[])[0].draftId
      );
    });
  });

  it("preflights and creates one project-scoped draft for a bulk object deletion", async () => {
    await withFoundryConfigApi(async ({ request }) => {
      const data = {
        objectTypeIds: ["Ticket", "User"],
        projectId: "project-one",
        notes: ["Bulk deletion requested from Workflow Lineage"]
      };
      const preflight = await request("/api/foundry-config/drafts/object-types/delete/preflight", {
        method: "POST",
        body: data
      });
      assert.equal(preflight.status, 200);
      assert.equal(preflight.body.kind, "foundry_config_object_types_delete_preflight");
      assert.equal((preflight.body.objectTypes as unknown[]).length, 2);

      const created = await request("/api/foundry-config/drafts/object-types/delete", {
        method: "POST",
        body: data
      });
      assert.equal(created.status, 201);
      const draft = created.body.draft as FoundryConfigDraftRecord;
      assert.equal(draft.kind, "ontology");
      assert.equal(draft.projectId, "project-one");
      assert.deepEqual(draft.payload.deletedObjectTypes, ["Ticket", "User"]);
      assert.equal((draft.payload.objectTypes as unknown[]).length, 2);
    });
  });

  it("denies a bulk ontology mutation when one selected Object Type is view-only", async () => {
    const memberId = "route-member";
    await withFoundryConfigApi(async ({ request }) => {
      const body = { objectTypeIds: ["Ticket", "User"], projectId: "project-one" };
      const preflight = await request("/api/foundry-config/drafts/object-types/delete/preflight", {
        method: "POST",
        body
      });
      assert.equal(preflight.status, 200);

      const denied = await request("/api/foundry-config/drafts/object-types/delete", {
        method: "POST",
        body
      });
      assert.equal(denied.status, 403);
      assert.equal(
        denied.body.error,
        "foundry config ontology requires ontology edit permission for object_type Ticket"
      );
    }, {
      projects: projectAccessService("member", memberId, undefined, [PLATFORM_PERMISSION_ONTOLOGY_EDIT], [{
        resourceKind: "object_type",
        resourceId: "Ticket",
        inheritance: "restricted",
        grants: [{ principalId: memberId, capabilities: ["view"] }]
      }]),
      auth: authService(authUser({
        userId: memberId,
        username: memberId,
        displayName: "Route Member",
        permissions: [PLATFORM_PERMISSION_ONTOLOGY_EDIT]
      }), { principalPermissions: [PLATFORM_PERMISSION_ONTOLOGY_EDIT] })
    });
  });

  it("does not let an Action draft bypass its restricted primary Object Type", async () => {
    const memberId = "route-member";
    await withFoundryConfigApi(async ({ request }) => {
      const denied = await request("/api/foundry-config/drafts", {
        method: "POST",
        body: {
          kind: "action_type",
          title: "Update restricted asset",
          projectId: "project-one",
          payload: {
            id: "update_restricted_asset",
            ontology: {
              primaryObjectType: "Asset",
              affectedObjectTypes: ["Asset"],
              effectObjectTypes: ["Asset"]
            }
          }
        }
      });
      assert.equal(denied.status, 403);
      assert.equal(
        denied.body.error,
        "foundry config ontology requires ontology edit permission for object_type Asset"
      );
    }, {
      projects: projectAccessService("member", memberId, undefined, [PLATFORM_PERMISSION_ONTOLOGY_EDIT], [{
        resourceKind: "object_type",
        resourceId: "Asset",
        inheritance: "restricted",
        grants: [{ principalId: memberId, capabilities: ["view"] }]
      }]),
      auth: authService(authUser({
        userId: memberId,
        username: memberId,
        displayName: "Route Member",
        permissions: [PLATFORM_PERMISSION_ONTOLOGY_EDIT]
      }), { principalPermissions: [PLATFORM_PERMISSION_ONTOLOGY_EDIT] })
    });
  });

  it("preflights and creates one proposal for mixed object and action deletion", async () => {
    await withFoundryConfigApi(async ({ request }) => {
      const data = {
        objectTypeIds: ["Ticket"],
        actionTypeIds: ["close_ticket"],
        projectId: "project-one",
        notes: ["Bulk deletion requested from Workflow Lineage"]
      };
      const preflight = await request("/api/foundry-config/drafts/ontology-resources/delete/preflight", {
        method: "POST",
        body: data
      });
      assert.equal(preflight.status, 200);
      assert.equal(preflight.body.kind, "foundry_config_ontology_resources_delete_preflight");
      assert.equal((preflight.body.actionTypes as unknown[]).length, 1);
      assert.equal((preflight.body.deletionImpact as { resourceCount?: number }).resourceCount, 2);

      const created = await request("/api/foundry-config/drafts/ontology-resources/delete", {
        method: "POST",
        body: data
      });
      assert.equal(created.status, 201);
      const draft = created.body.draft as FoundryConfigDraftRecord;
      assert.equal(draft.kind, "ontology");
      assert.deepEqual(draft.payload.deletedObjectTypes, ["Ticket"]);
      assert.deepEqual(draft.payload.deletedActionTypes, ["close_ticket"]);
    }, { validationContext: { actions: deleteRouteActionRegistry } });
  });

  it("accepts canonical action type ids in governed deletion proposals", async () => {
    await withFoundryConfigApi(async ({ request }) => {
      const data = {
        objectTypeIds: [],
        actionTypeIds: ["ontology:FlightTrainingIncidentReport:create"],
        linkTypeIds: [],
        projectId: "project-one"
      };
      const preflight = await request("/api/foundry-config/drafts/ontology-resources/delete/preflight", {
        method: "POST",
        body: data
      });
      assert.equal(preflight.status, 200);
      assert.deepEqual(
        (preflight.body.actionTypes as Array<{ actionTypeId: string }>).map((item) => item.actionTypeId),
        data.actionTypeIds
      );

      const created = await request("/api/foundry-config/drafts/ontology-resources/delete", {
        method: "POST",
        body: data
      });
      assert.equal(created.status, 201);
      const draft = created.body.draft as FoundryConfigDraftRecord;
      assert.deepEqual(draft.payload.deletedActionTypes, data.actionTypeIds);
    }, { validationContext: { actions: deleteRouteActionRegistry } });
  });

  it("checks every selected Action Type before mixed ontology resource deletion", async () => {
    const memberId = "route-member";
    const body = {
      objectTypeIds: ["Ticket"],
      actionTypeIds: ["close_ticket"],
      projectId: "project-one"
    };
    await withFoundryConfigApi(async ({ request }) => {
      const concealed = await request("/api/foundry-config/drafts/ontology-resources/delete/preflight", {
        method: "POST",
        body
      });
      assert.equal(concealed.status, 404);
      assert.equal(
        concealed.body.error,
        "foundry config ontology resource delete preflight resource was not found"
      );

      const denied = await request("/api/foundry-config/drafts/ontology-resources/delete", {
        method: "POST",
        body
      });
      assert.equal(denied.status, 403);
      assert.equal(
        denied.body.error,
        "foundry config ontology requires ontology edit permission for action_type close_ticket"
      );
    }, {
      projects: projectAccessService("member", memberId, undefined, [PLATFORM_PERMISSION_ONTOLOGY_EDIT], [{
        resourceKind: "action_type",
        resourceId: "close_ticket",
        inheritance: "restricted",
        grants: []
      }]),
      auth: authService(authUser({
        userId: memberId,
        username: memberId,
        displayName: "Route Member",
        permissions: [PLATFORM_PERMISSION_ONTOLOGY_EDIT]
      }), { principalPermissions: [PLATFORM_PERMISSION_ONTOLOGY_EDIT] }),
      validationContext: { actions: deleteRouteActionRegistry }
    });
  });

  it("requires project scope for Foundry Config workspace and draft reads", async () => {
    await withFoundryConfigApi(async ({ request }) => {
      let response = await request("/api/foundry-config/workspace");
      assert.equal(response.status, 400);
      assert.equal(response.body.error, "foundry config read access requires projectId");

      response = await request("/api/foundry-config/drafts?status=draft");
      assert.equal(response.status, 400);
      assert.equal(response.body.error, "foundry config read access requires projectId");
    });
  });

  it("checks project resource access before scoped draft reads", async () => {
    const reads: Array<{ projectId: string; actor?: string }> = [];
    await withFoundryConfigApi(async ({ request, tempRoot, persistence }) => {
      await createFoundryConfigDraft(tempRoot, {
        kind: "ontology_object_type",
        objectType: objectTypePayload("ScopedAsset", "Scoped Asset"),
        projectId: "project-one",
        resourceId: "file-one",
        resourceType: "dataset",
        resourceName: "Sales.csv",
        createdBy: "test-seed"
      }, {}, persistence);

      const response = await request("/api/foundry-config/drafts?projectId=project-one&resourceId=file-one&resourceType=dataset");
      assert.equal(response.status, 200);
      assert.equal((response.body.items as FoundryConfigDraftRecord[]).length, 1);
      assert.deepEqual(reads, [
        { projectId: "project-one", actor: "route-viewer" }
      ]);
    }, {
      auth: authService(authUser({
        userId: "route-viewer",
        username: "route-viewer",
        displayName: "Route Viewer"
      })),
      projects: projectServiceForFoundryConfig(reads)
    });
  });

  it("accepts projectBinding on shared draft create requests", async () => {
    const reads: Array<{ projectId: string; actor?: string }> = [];
    await withFoundryConfigApi(async ({ request }) => {
      const response = await request("/api/foundry-config/drafts", {
        method: "POST",
        body: {
          kind: "ontology_object_type",
          objectType: objectTypePayload("BoundAsset", "Bound Asset"),
          projectBinding: {
            projectId: "project-one",
            resourceId: "file-one",
            resourceType: "dataset",
            resourceName: "Sales.csv"
          }
        }
      });

      assert.equal(response.status, 201);
      const draft = response.body.draft as FoundryConfigDraftRecord;
      assert.equal(draft.kind, "ontology_object_type");
      assert.equal(draft.projectId, "project-one");
      assert.equal(draft.resourceId, "file-one");
      assert.equal(draft.resourceType, "dataset");
      assert.deepEqual(draft.payload.projectBinding as JsonObject, {
        projectId: "project-one",
        resourceId: "file-one",
        resourceType: "dataset",
        resourceName: "Sales.csv"
      });
      assert.deepEqual(reads, [{ projectId: "project-one", actor: "route-creator" }]);
    }, {
      auth: authService(authUser({
        userId: "route-creator",
        username: "route-creator",
        displayName: "Route Creator",
        permissions: [PLATFORM_PERMISSION_ONTOLOGY_EDIT]
      })),
      projects: projectServiceForFoundryConfig(reads)
    });
  });

  it("requires matching project scope for draft id routes", async () => {
    await withFoundryConfigApi(async ({ request, service, tempRoot, persistence }) => {
      const { draft } = await service.createDraft({
        kind: "ontology_object_type",
        objectType: objectTypePayload("ScopedAsset", "Scoped Asset"),
        projectId: "project-one",
        resourceId: "file-one",
        resourceType: "dataset",
        resourceName: "Sales.csv",
        createdBy: "test-seed"
      });

      let response = await request(`/api/foundry-config/drafts/${draft.draftId}`);
      assert.equal(response.status, 400);
      assert.equal(response.body.error, "foundry config draft access requires projectId");

      response = await request(`/api/foundry-config/drafts/${draft.draftId}?projectId=project-two`);
      assert.equal(response.status, 404);
      assert.equal(response.body.error, "foundry config draft not found");

      response = await request(`/api/foundry-config/drafts/${draft.draftId}?projectId=project-one&resourceId=file-two`);
      assert.equal(response.status, 404);
      assert.equal(response.body.error, "foundry config project resource not found");

      response = await request(`/api/foundry-config/drafts/${draft.draftId}?projectId=project-one&resourceId=file-one&resourceType=dataset`);
      assert.equal(response.status, 200);
      assert.equal((response.body.draft as FoundryConfigDraftRecord).draftId, draft.draftId);

      for (const action of ["validate", "review", "publish", "reject"]) {
        response = await request(`/api/foundry-config/drafts/${draft.draftId}/${action}`, {
          method: "POST",
          body: {}
        });
        assert.equal(response.status, 400);
        assert.equal(response.body.error, "foundry config draft access requires projectId");

        response = await request(`/api/foundry-config/drafts/${draft.draftId}/${action}?projectId=project-two`, {
          method: "POST",
          body: {}
        });
        assert.equal(response.status, 404);
        assert.equal(response.body.error, "foundry config draft not found");
      }

      const unchanged = await getFoundryConfigDraft(tempRoot, draft.draftId, {}, persistence);
      assert.equal(unchanged.status, "draft");

      response = await request(`/api/foundry-config/drafts/${draft.draftId}/validate?projectId=project-one&resourceId=file-one&resourceType=dataset`, {
        method: "POST",
        body: {}
      });
      assert.equal(response.status, 200);
      assert.equal((response.body.draft as FoundryConfigDraftRecord).status, "validated");
    });
  });

  it("publishes ontology draft transitions through DatasetKernel", async () => {
    await withFoundryConfigApi(async ({ request, persistence, service }) => {
      let response = await request("/api/foundry-config/drafts", {
        method: "POST",
        body: {
          kind: "ontology_object_type",
          objectType: objectTypePayload("PublishedRouteAsset", "Published Route Asset"),
          projectId: "project-one",
          resourceId: "file-one",
          resourceType: "dataset",
          resourceName: "Sales.csv",
          createdBy: "route-admin"
        }
      });
      assert.equal(response.status, 201);
      const draft = response.body.draft as FoundryConfigDraftRecord;

      response = await request(
        `/api/foundry-config/drafts/${draft.draftId}/review?projectId=project-one&resourceId=file-one&resourceType=dataset`,
        { method: "POST", body: {} }
      );
      assert.equal(response.status, 200);
      const proposal = response.body.draft as FoundryConfigDraftRecord;
      assert.equal(proposal.status, "in_review");

      const resourceReview = await service.reviewOntologyWorkingStateResource(
        draft.draftId,
        {
          actor: "route-reviewer",
          resource: proposal.ontologyWorkingState!.affectedResources[0]!,
          decision: "approved",
          expectedRevision: proposal.revision
        },
        {
          organizationId: "platform",
          spaceId: "platform-default",
          projectId: "project-one",
          resourceId: "file-one",
          resourceType: "dataset"
        }
      );
      assert.equal(resourceReview.workingState.mergeChecks.approvals, "passed");

      response = await request(
        `/api/foundry-config/drafts/${draft.draftId}/publish?projectId=project-one&resourceId=file-one&resourceType=dataset`,
        { method: "POST", body: {} }
      );

      assert.equal(response.status, 200);
      assert.equal((response.body.draft as FoundryConfigDraftRecord).status, "published");
      const writeProjection = response.body.writeProjection as {
        projectionPlan: { provider: string; status: string };
        activeView: { dataset: { datasetId: string }; rowCount: number; transactionId: string };
        rowEvents: unknown[];
      };
      assert.equal(writeProjection.projectionPlan.provider, "ontology_projection");
      assert.equal(writeProjection.projectionPlan.status, "ready");
      assert.equal(writeProjection.activeView.dataset.datasetId, "ontology-projection");
      assert.equal(writeProjection.activeView.rowCount, 1);
      assert.equal(writeProjection.rowEvents.length, 1);
      const publishReceipt = response.body.publishReceipt as { status: string; provider: string; transactionId: string };
      assert.equal(publishReceipt.status, "published");
      assert.equal(publishReceipt.provider, "ontology_projection");
      assert.equal(publishReceipt.transactionId, writeProjection.activeView.transactionId);
      const activeView = response.body.activeView as { transactionId: string; rowCount: number };
      assert.equal(activeView.transactionId, writeProjection.activeView.transactionId);
      assert.equal(activeView.rowCount, 1);

      const persistedActiveViews = await listPlatformDatasetKernelActiveViewTestRecords(persistence, {
        datasetId: "ontology-projection",
        limit: 1
      });
      assert.equal(persistedActiveViews[0]?.payload.transactionId, writeProjection.activeView.transactionId);
      assert.equal(persistedActiveViews[0]?.payload.rowCount, 1);
    });
  });

  it("requires control-plane access for ontology overlay endpoints", async () => {
    await withFoundryConfigApi(async ({ request }) => {
      const viewerHeaders = {
        "X-Platform-Principal": "route-viewer",
        "X-Platform-Roles": "operator"
      };

      let response = await request("/api/foundry-config/ontology-overlays/export", {
      });
      assert.equal(response.status, 403);
      assert.equal(response.body.error, "foundry config overlay control plane requires admin permission");

      response = await request("/api/foundry-config/ontology-overlays/projections/rebuild", {
        method: "POST"
      });
      assert.equal(response.status, 403);

      response = await request("/api/foundry-config/ontology-overlays/preview", {
        method: "POST",
        body: { bundle: null }
      });
      assert.equal(response.status, 403);

      response = await request("/api/foundry-config/ontology-overlays/approvals?limit=5");
      assert.equal(response.status, 403);
    }, {
      auth: authService(authUser({
        userId: "route-viewer",
        username: "route-viewer",
        displayName: "Route Viewer",
        roles: ["operator"]
      }))
    });
  });

  it("uses authenticated session permissions for ontology overlay control-plane routes", async () => {
    await withFoundryConfigApi(async ({ request }) => {
      const response = await request("/api/foundry-config/ontology-overlays/projections/rebuild", {
        method: "POST"
      });

      assert.equal(response.status, 403);
      assert.equal(response.body.error, "foundry config overlay control plane requires admin permission");
    }, {
      auth: authService(authUser({
        userId: "session_viewer",
        username: "session-viewer",
        displayName: "Session Viewer"
      }))
    });

    await withEnv("PLATFORM_PROMOTION_SIGNING_SECRET", "route-test-signing-secret", async () => {
      await withFoundryConfigApi(async ({ request }) => {
        const response = await request("/api/foundry-config/ontology-overlays/approve", {
          method: "POST",
          body: {
            bundle: signedOntologyOverlayBundle(),
            approvedBy: "body-spoof",
            changeTicket: "CHG-SESSION",
            notes: ["session controls the actor"]
          }
        });

        assert.equal(response.status, 200);
        const approval = response.body.approval as FoundryConfigOntologyOverlayApprovalRecord | undefined;
        assert.ok(approval);
        assert.equal(approval.approvedBy, "session_admin");
      }, {
        auth: authService(authUser({
          userId: "session_admin",
          username: "session-admin",
          displayName: "Session Admin"
        }), {
          principalPermissions: [PLATFORM_PERMISSION_PLATFORM_ADMIN]
        })
      });
    });
  });

  it("uses authenticated session project actors for scoped draft writes", async () => {
    await withFoundryConfigApi(async ({ request }) => {
      const response = await request("/api/foundry-config/drafts", {
        method: "POST",
        headers: { "X-Platform-Principal": "header-member" },
        body: {
          kind: "ontology_object_type",
          createdBy: "body-spoof",
          objectType: objectTypePayload("ViewerDraft", "Viewer Draft"),
          projectBinding: {
            projectId: "project-one",
            resourceId: "file-one",
            resourceType: "dataset",
            resourceName: "Sales.csv"
          }
        }
      });

      assert.equal(response.status, 403);
      assert.equal(response.body.error, "foundry config ontology project write access is forbidden");
    }, {
      auth: authService(authUser({
        userId: "viewer_user",
        username: "viewer-user",
        displayName: "Viewer User"
      })),
      projects: projectAccessService("viewer", "viewer_user")
    });

    await withFoundryConfigApi(async ({ request }) => {
      const response = await request("/api/foundry-config/drafts", {
        method: "POST",
        headers: { "X-Platform-Principal": "header-member" },
        body: {
          kind: "ontology_object_type",
          createdBy: "body-spoof",
          objectType: objectTypePayload("MemberDraft", "Member Draft"),
          projectBinding: {
            projectId: "project-one",
            resourceId: "file-one",
            resourceType: "dataset",
            resourceName: "Sales.csv"
          }
        }
      });

      assert.equal(response.status, 201);
      const draft = response.body.draft as FoundryConfigDraftRecord;
      assert.equal(draft.createdBy, "member_user");
      assert.equal(draft.projectId, "project-one");
      assert.equal(draft.resourceId, "file-one");
    }, {
      auth: authService(authUser({
        userId: "member_user",
        username: "member-user",
        displayName: "Member User",
        permissions: [PLATFORM_PERMISSION_ONTOLOGY_EDIT]
      })),
      projects: projectAccessService("member", "member_user")
    });
  });

  it("allows project owners or explicitly delegated members to create object security policy drafts", async () => {
    const body = {
      kind: "ontology_object_type" as const,
      objectType: {
        ...objectTypePayload("SecuredAsset", "Secured Asset"),
        security: {
          inheritance: "override",
          objectPolicies: [{ id: "asset-read", label: "Asset read", status: "ready" }],
          propertyPolicies: []
        }
      },
      projectId: "project-one"
    };

    await withFoundryConfigApi(async ({ request }) => {
      const denied = await request("/api/foundry-config/drafts/object-types", { method: "POST", body });
      assert.equal(denied.status, 403);
      assert.match(String(denied.body.error), /project owner or delegated/i);
    }, {
      auth: authService(authUser({
        userId: "member_user",
        username: "member-user",
        displayName: "Member User"
      })),
      projects: projectAccessService("member", "member_user")
    });

    await withFoundryConfigApi(async ({ request }) => {
      const allowed = await request("/api/foundry-config/drafts/object-types", { method: "POST", body });
      assert.equal(allowed.status, 201);
      assert.equal((allowed.body.draft as FoundryConfigDraftRecord).createdBy, "owner_user");
    }, {
      auth: authService(authUser({
        userId: "owner_user",
        username: "owner-user",
        displayName: "Owner User"
      }), { principalPermissions: ["ontology.object-security.manage"] }),
      projects: projectAccessService("owner", "owner_user")
    });

    await withFoundryConfigApi(async ({ request }) => {
      const deniedWithoutProjectDelegation = await request(
        "/api/foundry-config/drafts/object-types",
        { method: "POST", body }
      );
      assert.equal(deniedWithoutProjectDelegation.status, 403);
      assert.match(String(deniedWithoutProjectDelegation.body.error), /project owner or delegated/i);
    }, {
      auth: authService(authUser({
        userId: "security_editor",
        username: "security-editor",
        displayName: "Security Editor"
      }), { principalPermissions: ["ontology.object-security.manage"] }),
      projects: projectAccessService("member", "security_editor", undefined, [])
    });

    await withFoundryConfigApi(async ({ request }) => {
      const delegated = await request("/api/foundry-config/drafts/object-types", { method: "POST", body });
      assert.equal(delegated.status, 201);
      assert.equal((delegated.body.draft as FoundryConfigDraftRecord).createdBy, "security_editor");
    }, {
      auth: authService(authUser({
        userId: "security_editor",
        username: "security-editor",
        displayName: "Security Editor"
      }), { principalPermissions: ["ontology.object-security.manage"] }),
      projects: projectAccessService("member", "security_editor")
    });
  });

  it("serves owner-scoped security references and rejects unresolved draft grants", async () => {
    const owner = authUser({
      userId: "owner_user",
      username: "owner-user",
      displayName: "Owner User"
    });
    const auth = authService(owner, { principalPermissions: ["ontology.object-security.manage"] });
    auth.objectSecurityReferenceCatalog = async () => ({
      ok: true,
      kind: "platform_object_security_reference_catalog",
      generatedAt: "2026-08-11T00:00:00.000Z",
      roles: [{
        id: "operator",
        label: "Operator",
        description: "Operator",
        permissions: ["logic.run"],
        builtIn: true
      }],
      permissions: [{
        id: "logic.run",
        label: "Run Logic",
        description: "Run Logic",
        category: "Logic"
      }]
    });
    auth.validateObjectSecurityReferences = async () => ({
      ok: true,
      kind: "platform_object_security_reference_validation",
      generatedAt: "2026-08-11T00:00:00.000Z",
      unknownUserIds: [],
      disabledUserIds: [],
      unknownGroupIds: ["missing-group"],
      disabledGroupIds: [],
      unknownRoleIds: [],
      unknownPermissionIds: []
    });

    await withFoundryConfigApi(async ({ request }) => {
      const catalog = await request("/api/foundry-config/object-security/reference-catalog?projectId=project-one");
      assert.equal(catalog.status, 200);
      assert.deepEqual((catalog.body.roles as Array<{ id: string }>).map((role) => role.id), ["operator"]);

      const rejected = await request("/api/foundry-config/drafts/object-types", {
        method: "POST",
        body: {
          kind: "ontology_object_type",
          projectId: "project-one",
          objectType: {
            ...objectTypePayload("SecuredAsset", "Secured Asset"),
            security: {
              inheritance: "override",
              objectPolicies: [{
                id: "asset-read",
                label: "Asset read",
                status: "ready",
                principalRequirements: { groupIds: ["missing-group"] }
              }],
              propertyPolicies: []
            }
          }
        }
      });
      assert.equal(rejected.status, 409);
      assert.match(String(rejected.body.error), /unknown groups: missing-group/i);
    }, {
      auth,
      projects: projectAccessService("owner", "owner_user")
    });
  });

  it("revalidates security references before draft lifecycle transitions", async () => {
    const owner = authUser({
      userId: "owner_user",
      username: "owner-user",
      displayName: "Owner User"
    });
    const auth = authService(owner, { principalPermissions: ["ontology.object-security.manage"] });
    let validationCount = 0;
    auth.validateObjectSecurityReferences = async () => {
      validationCount += 1;
      return {
        ok: true,
        kind: "platform_object_security_reference_validation",
        generatedAt: "2026-08-11T00:00:00.000Z",
        unknownUserIds: [],
        disabledUserIds: [],
        unknownGroupIds: [],
        disabledGroupIds: [],
        unknownRoleIds: [],
        unknownPermissionIds: validationCount > 1 ? ["retired.permission"] : []
      };
    };

    await withFoundryConfigApi(async ({ request }) => {
      const created = await request("/api/foundry-config/drafts/object-types", {
        method: "POST",
        body: {
          kind: "ontology_object_type",
          projectId: "project-one",
          objectType: {
            ...objectTypePayload("SecuredAsset", "Secured Asset"),
            security: {
              inheritance: "override",
              objectPolicies: [{
                id: "asset-read",
                label: "Asset read",
                status: "ready",
                principalRequirements: { permissionIds: ["retired.permission"] }
              }],
              propertyPolicies: []
            }
          }
        }
      });
      assert.equal(created.status, 201);
      const draftId = (created.body.draft as FoundryConfigDraftRecord).draftId;

      const validation = await request(
        `/api/foundry-config/drafts/${encodeURIComponent(draftId)}/validate?projectId=project-one`,
        { method: "POST" }
      );
      assert.equal(validation.status, 409);
      assert.match(String(validation.body.error), /unknown permissions: retired.permission/i);
      assert.equal(validationCount, 2);
    }, {
      auth,
      projects: projectAccessService("owner", "owner_user")
    });
  });

  it("generates idempotent OpenApply Action drafts from the project-owned source contract", async () => {
    const tenant = { organizationId: "org-openapply", spaceId: "space-openapply" };
    const source = openApplyConfiguredSourceResource({
      resourceConfigJson: JSON.stringify([{
        id: "families",
        name: "Families",
        path: "/families",
        idField: "id",
        updatedAtField: "updated_at",
        writebackPathTemplate: "/families/{id}",
        writebackFields: ["preferredLanguage"]
      }]),
      actionBindingsJson: JSON.stringify([{
        actionTypeId: "update_openapply_family_profile",
        title: "Update OpenApply family profile",
        objectRef: "resource:families",
        objectTypeId: "SchoolFamilyProfile",
        allowedGroups: ["admissions_officers", "admissions_managers"],
        approvalGroups: ["admissions_managers"],
        writableProperties: [{ id: "preferredLanguage", label: "Preferred language", type: "string" }]
      }])
    });
    await withFoundryConfigApi(async ({ request, service }) => {
      const body = { projectId: "project-one", sourceResourceId: source.resourceId };
      const preflight = await request("/api/foundry-config/drafts/openapply-actions/preflight", { method: "POST", body });
      assert.equal(preflight.status, 200, JSON.stringify(preflight.body));
      assert.equal(preflight.body.status, "ready");
      assert.equal(preflight.body.mutatesState, false);
      assert.equal((preflight.body.actions as unknown[]).length, 1);
      assert.equal((await service.forTenant(tenant).listDrafts({ limit: 20, projectId: "project-one" })).length, 0);
      const first = await request("/api/foundry-config/drafts/openapply-actions", { method: "POST", body });
      const replay = await request("/api/foundry-config/drafts/openapply-actions", { method: "POST", body });

      assert.equal(first.status, 201, JSON.stringify(first.body));
      assert.equal(first.body.kind, "openapply_action_drafts");
      assert.equal(first.body.reviewRequired, true);
      assert.equal(first.body.published, false);
      const firstDraft = (first.body.drafts as FoundryConfigDraftRecord[])[0]!;
      const replayDraft = (replay.body.drafts as FoundryConfigDraftRecord[])[0]!;
      assert.equal(replay.status, 201, JSON.stringify(replay.body));
      assert.equal(replayDraft.draftId, firstDraft.draftId);
      assert.equal(firstDraft.status, "draft");
      assert.equal(firstDraft.createdBy, "route-admin");
      assert.equal(firstDraft.resourceId, source.resourceId);
      assert.equal((firstDraft.payload.executor as { dataConnection?: { sourceId?: string } }).dataConnection?.sourceId, source.resourceId);
      const drafts = await service.forTenant(tenant).listDrafts({
        limit: 20,
        projectId: "project-one",
        resourceId: source.resourceId,
        kind: "action_type"
      });
      assert.equal(drafts.length, 1);
    }, {
      projects: projectAccessService("owner", "route-admin", source),
      auth: authService(authUser({
        userId: "route-admin",
        username: "route-admin",
        displayName: "Route Admin",
        organizationId: tenant.organizationId,
        defaultSpaceId: tenant.spaceId,
        permissions: [PLATFORM_PERMISSION_PLATFORM_ADMIN]
      }), { principalPermissions: [PLATFORM_PERMISSION_PLATFORM_ADMIN] })
    });
  });

  it("refuses OpenApply Action authoring when the configured source lacks governed bindings", async () => {
    const tenant = { organizationId: "org-openapply-missing", spaceId: "space-openapply-missing" };
    const source = openApplyConfiguredSourceResource({
      resourceConfigJson: "[]"
    });
    await withFoundryConfigApi(async ({ request, service }) => {
      const preflight = await request("/api/foundry-config/drafts/openapply-actions/preflight", {
        method: "POST",
        body: { projectId: "project-one", sourceResourceId: source.resourceId }
      });
      assert.equal(preflight.status, 200, JSON.stringify(preflight.body));
      assert.equal(preflight.body.status, "blocked");
      assert.equal(preflight.body.mutatesState, false);
      assert.deepEqual(preflight.body.blockers, ["actionBindingsJson is required"]);
      const response = await request("/api/foundry-config/drafts/openapply-actions", {
        method: "POST",
        body: { projectId: "project-one", sourceResourceId: source.resourceId }
      });
      assert.equal(response.status, 409, JSON.stringify(response.body));
      assert.match(String(response.body.error), /requires resourceConfigJson and actionBindingsJson/);
      assert.equal((await service.forTenant(tenant).listDrafts({ limit: 20, projectId: "project-one" })).length, 0);
    }, {
      projects: projectAccessService("owner", "route-admin", source),
      auth: authService(authUser({
        userId: "route-admin",
        username: "route-admin",
        displayName: "Route Admin",
        organizationId: tenant.organizationId,
        defaultSpaceId: tenant.spaceId,
        permissions: [PLATFORM_PERMISSION_PLATFORM_ADMIN]
      }), { principalPermissions: [PLATFORM_PERMISSION_PLATFORM_ADMIN] })
    });
  });

  it("approves, lists, and imports signed ontology overlay bundles", async () => {
    await withEnv("PLATFORM_PROMOTION_SIGNING_SECRET", "route-test-signing-secret", async () => {
      await withFoundryConfigApi(async ({ request }) => {
        const bundle = signedOntologyOverlayBundle();

        let response = await request("/api/foundry-config/ontology-overlays/approve", {
          method: "POST",
          body: {
            bundle,
            approvedBy: "route-approver",
            changeTicket: "CHG-1001",
            notes: ["ready for import"]
          }
        });
        assert.equal(response.status, 200);
        assert.equal(response.body.kind, "foundry_config_ontology_overlay_approval");
        assert.equal(response.body.ok, true);
        const approval = response.body.approval as FoundryConfigOntologyOverlayApprovalRecord | undefined;
        assert.ok(approval);
        assert.equal(approval.status, "approved");
        assert.equal(approval.approvedBy, "route-admin");
        assert.equal(approval.changeTicket, "CHG-1001");
        assert.equal(approval.artifact.signatureVerified, true);

        response = await request("/api/foundry-config/ontology-overlays/approvals?limit=5");
        assert.equal(response.status, 200);
        let approvals = response.body.approvals as FoundryConfigOntologyOverlayApprovalRecord[];
        assert.equal(approvals.length, 1);
        assert.equal(approvals[0].approvalId, approval.approvalId);
        assert.equal(approvals[0].status, "approved");

        response = await request("/api/foundry-config/ontology-overlays/import", {
          method: "POST",
          body: {
            bundle,
            approvalId: approval.approvalId,
            requireApproval: true,
            actor: "route-importer"
          }
        });
        assert.equal(response.status, 200);
        assert.equal(response.body.kind, "foundry_config_ontology_overlay_import");
        assert.equal(response.body.ok, true);
        assert.equal(response.body.imported, 1);
        assert.equal(response.body.skipped, 0);
        assert.deepEqual(response.body.errors, []);
        const writeProjection = response.body.writeProjection as {
          projectionPlan: { provider: string; status: string };
          activeView: { dataset: { datasetId: string }; rowCount: number; transactionId: string };
          rowEvents: unknown[];
        };
        assert.equal(writeProjection.projectionPlan.provider, "ontology_projection");
        assert.equal(writeProjection.projectionPlan.status, "ready");
        assert.equal(writeProjection.activeView.dataset.datasetId, "ontology-projection");
        assert.equal(writeProjection.activeView.rowCount, 1);
        assert.equal(writeProjection.rowEvents.length, 1);
        const publishReceipt = response.body.publishReceipt as { status: string; provider: string; transactionId: string };
        assert.equal(publishReceipt.status, "published");
        assert.equal(publishReceipt.provider, "ontology_projection");
        assert.equal(publishReceipt.transactionId, writeProjection.activeView.transactionId);
        const activeView = response.body.activeView as { transactionId: string; rowCount: number };
        assert.equal(activeView.transactionId, writeProjection.activeView.transactionId);
        assert.equal(activeView.rowCount, 1);
        const importedApproval = response.body.approval as FoundryConfigOntologyOverlayApprovalRecord | undefined;
        assert.ok(importedApproval);
        assert.equal(importedApproval.status, "imported");
        assert.equal(importedApproval.imported, 1);
        assert.equal(importedApproval.importedBy, "route-admin");

        response = await request("/api/foundry-config/ontology-overlays/approvals?limit=5");
        assert.equal(response.status, 200);
        approvals = response.body.approvals as FoundryConfigOntologyOverlayApprovalRecord[];
        assert.equal(approvals.length, 1);
        assert.equal(approvals[0].status, "imported");
        assert.equal(approvals[0].imported, 1);
      });
    });
  });

  it("routes ontology projection rebuild through Foundry Config", async () => {
    await withFoundryConfigApi(async ({ request }) => {
      const response = await request("/api/foundry-config/ontology-overlays/projections/rebuild", {
        method: "POST"
      });

      assert.equal(response.status, 200);
      assert.equal(response.body.kind, "foundry_config_ontology_projection_rebuild");
      assert.equal(Object.hasOwn(response.body, "skipped"), false);
      assert.equal(Object.hasOwn(response.body, "reason"), false);
      assert.equal(response.body.persistence, "postgres");
      const publishReceipt = response.body.publishReceipt as { status: string; provider: string };
      assert.equal(publishReceipt.status, "published");
      assert.equal(publishReceipt.provider, "ontology_projection");
      const writeProjection = response.body.writeProjection as {
        projectionPlan: { provider: string; status: string };
        activeView: { rowCount: number };
        rowEvents: unknown[];
      };
      assert.equal(writeProjection.projectionPlan.provider, "ontology_projection");
      assert.equal(writeProjection.projectionPlan.status, "ready");
      assert.equal(writeProjection.activeView.rowCount, 0);
      assert.equal(writeProjection.rowEvents.length, 0);
    });
  });
});

async function withFoundryConfigApi(run: (context: {
  request: (path: string, options?: ApiRequestOptions) => Promise<ApiResponse>;
  persistence: PlatformPersistenceService;
  service: PlatformFoundryConfigService;
  tempRoot: string;
}) => Promise<void>, options: { projects?: PlatformProjectService; auth?: PlatformAuthService; validationContext?: FoundryConfigValidationContext } = {}): Promise<void> {
  const tempRoot = await mkdtemp(join(tmpdir(), "foundry-platform-foundry-config-routes-"));
  const persistence = createMemoryPlatformPersistence();
  const validationContext: FoundryConfigValidationContext = {
    ontology: () => routeOntologyRegistry(),
    objectIndex: {
      read: async () => ({ state: { status: "ready" }, objectTypes: {} })
    },
    ...options.validationContext
  };
  const service = routeFoundryConfigService(tempRoot, persistence, validationContext);
  const server = createServer((request, response) => {
    void (async () => {
      const handled = await handleFoundryConfigRoutes(
        request,
        response,
        new URL(request.url ?? "/", "http://127.0.0.1"),
        {
          foundryConfig: service,
          projects: options.projects ?? projectAccessService("owner", "route-admin"),
          auth: options.auth ?? authService(authUser({
            userId: "route-admin",
            username: "route-admin",
            displayName: "Route Admin",
            permissions: [PLATFORM_PERMISSION_PLATFORM_ADMIN]
          }), {
            principalPermissions: [PLATFORM_PERMISSION_PLATFORM_ADMIN]
          })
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
      persistence,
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
        return {
          status: response.status,
          body: await response.json() as JsonObject
        };
      },
      tempRoot
    });
  } finally {
    await close(server);
    await rm(tempRoot, { recursive: true, force: true });
  }
}

function projectServiceForFoundryConfig(reads: Array<{ projectId: string; actor?: string }>): PlatformProjectService {
  const resource: PlatformProjectResourceRecord = {
    resourceId: "file-one",
    projectId: "project-one",
    name: "Sales.csv",
    kind: "file",
    resourceType: "dataset",
    status: "active",
    icon: "th",
    createdAt: "2026-05-31T00:00:00.000Z",
    createdBy: "route-owner",
    updatedAt: "2026-05-31T00:00:00.000Z",
    updatedBy: "route-owner",
    fileNames: ["Sales.csv"],
    fileCount: 1,
    tags: [],
    metadata: {}
  };
  const unused = async (): Promise<never> => {
    throw new Error("not used");
  };
  return {
    listProjects: unused,
    getProject: async (projectId, options = {}) => ({
      ok: true,
      kind: "platform_project",
      generatedAt: "2026-05-31T00:00:00.000Z",
      project: options.unrestricted
        ? projectRecord(projectId, "route-admin", "owner")
        : options.actor
          ? projectRecord(projectId, options.actor, "member")
          : null
    }),
    createProject: unused,
    listProjectMembers: unused,
    updateProjectMember: unused,
    removeProjectMember: unused,
    listResourceTypes: unused,
    listResources: async (projectId, options = {}) => {
      reads.push({
        projectId,
        ...(options.actor ? { actor: options.actor } : {})
      });
      if (!options.actor && !options.unrestricted) {
        const error = new Error("project resource read is forbidden") as Error & { status?: number };
        error.status = 403;
        throw error;
      }
      return {
        ok: true,
        kind: "platform_project_resources",
        generatedAt: "2026-05-31T00:00:00.000Z",
        projectId,
        total: 1,
        items: [resource],
        page: { limit: 100, nextCursor: null }};
    },
    createResource: unused,
    getResource: async (projectId, resourceId, options = {}) => {
      const matched = (() => {
        if (options.actor) {
          reads.push({ projectId, actor: options.actor });
        }
        return resourceId === resource.resourceId && (options.actor || options.unrestricted) ? resource : null;
      })();
      if (!matched) {
        const error = new Error("project resource not found") as Error & { status?: number };
        error.status = 404;
        throw error;
      }
      return {
        ok: true,
        kind: "platform_project_resource",
        generatedAt: "2026-06-05T00:00:00.000Z",
        projectId,
        resource: matched
      };
    },
    updateResource: unused,
    archiveResource: unused,
    listResourceFiles: unused,
    readResourceFile: unused
  };
}

function projectAccessService(
  role: PlatformProjectRole,
  memberUserId: string,
  selectedResource?: PlatformProjectResourceRecord,
  capabilities?: PlatformProjectOntologyCapability[],
  ontologyResourceAccess: PlatformProjectOntologyResourceAccessPolicy[] = []
): PlatformProjectService {
  const resource: PlatformProjectResourceRecord = selectedResource ?? {
    resourceId: "file-one",
    projectId: "project-one",
    name: "Sales.csv",
    kind: "file",
    resourceType: "dataset",
    status: "active",
    icon: "th",
    createdAt: "2026-05-31T00:00:00.000Z",
    createdBy: "route-owner",
    updatedAt: "2026-05-31T00:00:00.000Z",
    updatedBy: "route-owner",
    fileNames: ["Sales.csv"],
    fileCount: 1,
    tags: [],
    metadata: {}
  };
  const unused = async (): Promise<never> => {
    throw new Error("not used");
  };
  return {
    listProjects: unused,
    getProject: async (projectId, options = {}) => ({
      ok: true,
      kind: "platform_project",
      generatedAt: "2026-06-05T00:00:00.000Z",
      project: options.unrestricted || options.actor === memberUserId
        ? projectRecord(projectId, memberUserId, role, capabilities, ontologyResourceAccess)
        : null
    }),
    createProject: unused,
    listProjectMembers: unused,
    updateProjectMember: unused,
    removeProjectMember: unused,
    listResourceTypes: unused,
    listResources: async (projectId, options = {}) => ({
      ok: true,
      kind: "platform_project_resources",
      generatedAt: "2026-06-05T00:00:00.000Z",
      projectId,
      total: options.actor === memberUserId || options.unrestricted ? 1 : 0,
      items: options.actor === memberUserId || options.unrestricted ? [resource] : [],
      page: { limit: 100, nextCursor: null }}),
    createResource: unused,
    getResource: async (projectId, resourceId, options = {}) => {
      const matched = resourceId === resource.resourceId && (options.actor === memberUserId || options.unrestricted)
        ? resource
        : null;
      if (!matched) {
        const error = new Error("project resource not found") as Error & { status?: number };
        error.status = 404;
        throw error;
      }
      return {
        ok: true,
        kind: "platform_project_resource",
        generatedAt: "2026-06-05T00:00:00.000Z",
        projectId,
        resource: matched
      };
    },
    updateResource: unused,
    archiveResource: unused,
    listResourceFiles: unused,
    readResourceFile: unused
  };
}

function openApplyConfiguredSourceResource(configuration: Record<string, string>): PlatformProjectResourceRecord {
  return {
    resourceId: "data-connection-project-one-openapply",
    projectId: "project-one",
    name: "Hong Kong OpenApply",
    kind: "link",
    resourceType: "data-connection-source",
    status: "active",
    icon: "database",
    createdAt: "2026-08-09T00:00:00.000Z",
    createdBy: "route-admin",
    updatedAt: "2026-08-09T00:00:00.000Z",
    updatedBy: "route-admin",
    fileNames: [],
    fileCount: 0,
    tags: ["data-connection", "openapply-public-api", "configured-source"],
    metadata: {
      dataConnection: {
        kind: "data_connection.configured_source",
        sourceTypeId: "openapply-public-api",
        connectionMode: "direct",
        egressPolicyId: "openapply-hk-egress",
        credentialMode: "apiToken",
        configuration,
        locationPath: "Hong Kong/OpenApply",
        savedAt: "2026-08-09T00:00:00.000Z"
      }
    }
  };
}

function projectRecord(
  projectId: string,
  memberUserId: string,
  role: PlatformProjectRole,
  capabilities: PlatformProjectOntologyCapability[] = [
    "ontology.edit",
    "ontology.review",
    "ontology.publish",
    "ontology.object-security.manage"
  ],
  ontologyResourceAccess: PlatformProjectOntologyResourceAccessPolicy[] = []
): PlatformProjectRecord {
  return {
    projectId,
    name: "Project One",
    portfolio: "Tests",
    role: "owner",
    status: "active",
    icon: "folder-close",
    createdAt: "2026-06-05T00:00:00.000Z",
    createdBy: "owner_user",
    updatedAt: "2026-06-05T00:00:00.000Z",
    updatedBy: "owner_user",
    tags: [],
    ...(ontologyResourceAccess.length ? { ontologyResourceAccess } : {}),
    members: [{
      principalId: memberUserId,
      role,
      capabilities,
      addedAt: "2026-06-05T00:00:00.000Z",
      addedBy: "owner_user"
    }]
  };
}

function authService(
  user: PlatformAuthUser | undefined,
  options: { principalPermissions?: string[] } = {}
): PlatformAuthService {
  return {
    currentSession: async () => ({
      ok: true,
      authenticated: Boolean(user),
      ...(user ? { user } : {}),
      ...(user ? {
        session: {
          organizationId: user.organizationId ?? "platform",
          spaceId: user.defaultSpaceId ?? "platform-default",
          assurance: "multi_factor" as const
        }
      } : {}),
      ...(user ? {
        principal: {
          id: user.userId,
          displayName: user.displayName,
          roles: user.roles,
          groups: user.groups,
          permissions: options.principalPermissions ?? user.permissions,
          source: "verified_session"
        }
      } : {}),
      auth: {
        ok: true,
        kind: "platform_auth_status",
        generatedAt: "2026-06-05T00:00:00.000Z",
        enabled: true,
        requireLogin: true,
        bootstrapRequired: false,
        users: {
          total: user ? 1 : 0,
          active: user ? 1 : 0,
          disabled: 0
        },
        sessions: {
          active: user ? 1 : 0
        },
        persistence: {
          backend: "postgres"
        },
        cookie: {
          name: "platform_identity_session",
          secure: false,
          sameSite: "Lax",
          httpOnly: true,
          maxAgeSeconds: 3600
        }
      }
    })
  } as unknown as PlatformAuthService;
}

function authUser(patch: Partial<PlatformAuthUser>): PlatformAuthUser {
  return {
    userId: "user_1",
    username: "user1",
    displayName: "User 1",
    organizationId: "platform",
    defaultSpaceId: "platform-default",
    status: "active",
    roles: [],
    groups: [],
    permissions: [],
    createdAt: "2026-06-05T00:00:00.000Z",
    updatedAt: "2026-06-05T00:00:00.000Z",
    ...patch
  };
}

function routeFoundryConfigService(
  tempRoot: string,
  persistence: PlatformPersistenceService,
  validationContext: FoundryConfigValidationContext = {},
  tenantLocked = false
): PlatformFoundryConfigService {
  const notUsed = async () => {
    throw new Error("not used");
  };
  const scoped = <T extends object>(value: T): T & PlatformTenantScope => (
    tenantLocked ? { ...value, ...validationContext.tenant } : { ...validationContext.tenant, ...value }
  ) as T & PlatformTenantScope;
  return {
    forTenant: (tenant) => routeFoundryConfigService(tempRoot, persistence, {
      ...validationContext,
      tenant: { ...validationContext.tenant, ...tenant }
    }, true),
    workspace: (options = {}) => getFoundryConfigWorkspace(tempRoot, {}, persistence, scoped(options)),
    listDrafts: (options) => listFoundryConfigDrafts(tempRoot, scoped({
      limit: options.limit,
      cursor: options.cursor,
      status: options.status as FoundryConfigDraftStatus | undefined,
      kind: options.kind as FoundryConfigDraftKind | undefined,
      projectId: options.projectId,
      resourceId: options.resourceId,
      resourceType: options.resourceType
    }), {}, persistence),
    createDraft: (body, options) => createFoundryConfigDraft(
      tempRoot,
      body as FoundryConfigDraftCreateRequest,
      {},
      persistence,
      validationContext,
      options
    ),
    createObjectTypeDraft: (body) => createFoundryConfigDraft(tempRoot, {
      ...body,
      kind: "ontology_object_type",
      payload: body.objectType ?? body.payload ?? body
    } as FoundryConfigDraftCreateRequest, {}, persistence, validationContext),
    previewObjectTypeDeleteDraft: notUsed,
    createObjectTypeDeleteDraft: notUsed,
    previewObjectTypesDeleteDraft: (body) => previewObjectTypesDeleteDraft(body, validationContext),
    createObjectTypesDeleteDraft: (body) => createObjectTypesDeleteDraft(tempRoot, body, {}, persistence, validationContext),
    previewOntologyResourcesDeleteDraft: (body) => previewOntologyResourcesDeleteDraft(body, validationContext),
    createOntologyResourcesDeleteDraft: (body) => createOntologyResourcesDeleteDraft(tempRoot, body, {}, persistence, validationContext),
    getDraft: (draftId, filters = {}) => getFoundryConfigDraft(tempRoot, draftId, {}, persistence, scoped(filters)),
    listOntologyWorkingStates: (options) => listOntologyWorkingStates(tempRoot, scoped(options), {}, persistence, validationContext),
    getOntologyWorkingState: (workingStateId, filters = {}) => getOntologyWorkingState(tempRoot, workingStateId, {}, persistence, validationContext, scoped(filters)),
    getOntologyWorkingStateHistory: (workingStateId, options = {}, filters = {}) => getOntologyWorkingStateHistory(tempRoot, workingStateId, scoped(options), {}, persistence, validationContext, scoped(filters)),
    rebaseOntologyWorkingState: (workingStateId, body, filters = {}) => rebaseOntologyWorkingState(tempRoot, workingStateId, body, {}, persistence, validationContext, scoped(filters)),
    resolveOntologyWorkingStateConflicts: (workingStateId, body, filters = {}) => resolveOntologyWorkingStateConflicts(tempRoot, workingStateId, body, {}, persistence, validationContext, scoped(filters)),
    saveOntologySchemaMigrationPlan: (workingStateId, body, filters = {}) => saveOntologySchemaMigrationPlan(tempRoot, workingStateId, body, {}, persistence, validationContext, scoped(filters)),
    reviewOntologyWorkingStateResource: (workingStateId, body, filters = {}) => reviewOntologyWorkingStateResource(tempRoot, workingStateId, body, {}, persistence, validationContext, scoped(filters)),
    validateDraft: (draftId, filters = {}) => validateFoundryConfigDraft(tempRoot, draftId, {}, persistence, validationContext, scoped(filters)),
    requestReview: (draftId, body, filters = {}) => requestFoundryConfigDraftReview(tempRoot, draftId, body as FoundryConfigTransitionRequest, {}, persistence, validationContext, scoped(filters)),
    publishDraft: (draftId, body, filters = {}) => publishFoundryConfigDraft(tempRoot, draftId, body as FoundryConfigTransitionRequest, {}, persistence, validationContext, scoped(filters)),
    rejectDraft: (draftId, body, filters = {}) => rejectFoundryConfigDraft(tempRoot, draftId, body as FoundryConfigTransitionRequest, {}, persistence, scoped(filters)),
    exportOntologyOverlays: () => exportFoundryConfigOntologyOverlays(tempRoot, {}, persistence, validationContext.tenant),
    rebuildOntologyProjections: () => rebuildFoundryConfigOntologyDefinitionProjections(tempRoot, {}, persistence, validationContext),
    previewOntologyOverlayImport: notUsed,
    approveOntologyOverlayImport: (body) => approveFoundryConfigOntologyOverlayImport(tempRoot, body, {}, persistence, validationContext),
    listOntologyOverlayApprovals: (options) => listFoundryConfigOntologyOverlayApprovals(tempRoot, scoped(options), {}, persistence),
    importOntologyOverlays: (body) => importFoundryConfigOntologyOverlays(tempRoot, body, {}, persistence, validationContext)
  };
}

function routeOntologyRegistry(): OntologyRegistryResponse {
  return {
    ok: true,
    kind: "ontology_registry",
    generatedAt: "2026-07-17T00:00:00.000Z",
    version: "ontology-route-v1",
    summary: {
      nodeTypes: 0,
      linkTypes: 0,
      dataSources: 0,
      queryPatterns: 0,
      implementedLinks: 0,
      sampleNodes: 0
    },
    objectTypes: [],
    links: [],
    dataSources: [],
    sourceMappings: [],
    queryPatterns: [],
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

function objectTypePayload(id: string, label: string): Record<string, unknown> {
  return {
    id,
    label,
    primaryKey: "id",
    keyProperties: ["id"],
    properties: [
      { id: "id", label: "ID", type: "string", required: true }
    ],
    dataSources: [],
    tools: []
  };
}

function deleteRouteActionRegistry(): ActionTypeRegistryResponse {
  return {
    actionTypes: [
      {
        id: "close_ticket",
        title: "Close ticket",
        objectTypes: ["Ticket"],
        ontology: { primaryObjectType: "Ticket", affectedObjectTypes: ["Ticket"], effectObjectTypes: ["Ticket"] }
      },
      {
        id: "ontology:FlightTrainingIncidentReport:create",
        title: "Create Flight Training Incident Report with AIP",
        objectTypes: ["FlightTrainingIncidentReport"],
        ontology: {
          primaryObjectType: "FlightTrainingIncidentReport",
          affectedObjectTypes: ["FlightTrainingIncidentReport"],
          effectObjectTypes: ["FlightTrainingIncidentReport"]
        }
      }
    ]
  } as ActionTypeRegistryResponse;
}

function signedOntologyOverlayBundle(): FoundryConfigOntologyOverlayBundle {
  const overlay: FoundryConfigDraftRecord = {
    draftId: "route-overlay-part",
    kind: "ontology_object_type",
    title: "Route Overlay Part",
    status: "published",
    createdAt: "2026-05-24T00:00:00.000Z",
    updatedAt: "2026-05-24T00:00:00.000Z",
    createdBy: "source-runtime",
    payload: {
      id: "RouteOverlayPart",
      name: "Route Overlay Part",
      label: "Route Overlay Part",
      pluralLabel: "Route Overlay Parts",
      description: "Imported through Foundry Config route tests",
      primaryKey: "number",
      displayField: "name",
      keyProperties: ["number"],
      properties: [
        { id: "number", label: "Number", type: "string", required: true },
        { id: "name", label: "Name", type: "string" }
      ],
      dataSources: [],
      tools: [],
      actionIds: []
    },
    notes: [],
    publishedAt: "2026-05-24T00:00:00.000Z",
    publishedBy: "source-runtime",
    publishedVersion: "route-overlay-v1"
  };
  const generatedAt = "2026-05-24T00:00:01.000Z";
  const bundleWithoutPromotion: Omit<FoundryConfigOntologyOverlayBundle, "promotion"> = {
    ok: true,
    kind: "foundry_config_ontology_overlay_bundle",
    version: "foundry-config-ontology-overlays-v1",
    generatedAt,
    namespace: "source-runtime",
    source: "foundry-config",
    summary: {
      overlays: 1,
      ontologyObjectTypeDrafts: 1,
      ontologyDrafts: 0,
      latestPublishedAt: overlay.publishedAt,
      latestPublishedVersion: overlay.publishedVersion
    },
    overlays: [overlay]
  };
  return {
    ...bundleWithoutPromotion,
    promotion: createOntologyOverlayPromotionMetadata(bundleWithoutPromotion, generatedAt, "route-test")
  };
}

async function withEnv(name: string, value: string, run: () => Promise<void>): Promise<void> {
  const previous = process.env[name];
  process.env[name] = value;
  try {
    await run();
  } finally {
    if (previous === undefined) {
      delete process.env[name];
    } else {
      process.env[name] = previous;
    }
  }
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
