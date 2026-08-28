import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import type { ActionTypeRegistryResponse } from "#shared/actions";
import type { LogicRegistryResponse } from "#shared/logic";
import type { OntologyRegistryResponse } from "#shared/ontology";
import {
  platformDatasetKernelWriteProjectionFromOntologyProjectionRebuild
} from "#shared/platform-dataset-kernel";
import {
  appendPlatformDatasetKernelProjectionTestEntry
} from "../core/persistence/platform_dataset_kernel_projection_test_support.js";
import { createMemoryPlatformPersistence } from "../core/persistence/platform_persistence_memory.test_support.js";
import {
  ontologyHealthPersistenceNamespace,
  ontologyHealthReplaceOperation,
  ontologyVersionActivationOperation
} from "../ontology/lifecycle/ontology_lifecycle_model.js";
import type {
  PlatformPersistenceRecordQuery,
  PlatformPersistenceTransactionQuery
} from "../core/persistence/platform_persistence_primitives.js";
import type { PlatformPersistenceService } from "../core/persistence/platform_persistence_service.js";
import type {
  PlatformActionService,
  PlatformFoundryConfigService,
  PlatformLogicService,
  PlatformObjectService,
  PlatformOntologyService
} from "../core/runtime/platform_runtime_services.js";
import type { FoundryConfigDraftRecord } from "../platform/foundry-config/foundry_config_types.js";
import type { PlatformActionBranchService } from "../actions/branching/action_branch_service.js";
import { routeErrorBody, routeErrorStatus } from "../http/route_helpers.js";
import type { PlatformAuthService } from "../platform/identity/platform_auth.js";
import { PLATFORM_PERMISSION_PLATFORM_ADMIN } from "../platform/identity/platform_auth.js";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectOntologyResourceAccessPolicy,
  PlatformProjectRecord,
  PlatformProjectRole,
  PlatformProjectService
} from "../platform/projects/platform_project_contract.js";
import type { PipelineWorkspaceState } from "#shared/pipeline";
import { ontologyProjectDatasetDataSourceId } from "../ontology/registry/platform_ontology_dataset_sources.js";
import { handleOntologyRoutes } from "./ontology.js";

type JsonObject = Record<string, unknown>;
const TEST_ONTOLOGY_ROUTE_TENANT = {
  organizationId: "org-ontology-routes-test",
  spaceId: "space-ontology-routes-test"
} as const;

describe("ontology routes", () => {
  it("requires a verified session before reading ontology metadata", async () => {
    await withOntologyApi(async ({ request }) => {
      const response = await request("/api/ontology");
      assert.equal(response.status, 401);
      assert.equal(response.body.error, "authentication required");
    });

    await withOntologyApi(async ({ request }) => {
      const response = await request("/api/ontology");
      assert.equal(response.status, 200);
      assert.equal(response.body.kind, "ontology_registry");
    }, authService("ontology-user"));
  });

  it("does not expose project ontology metadata to an authenticated non-member", async () => {
    await withOntologyApi(async ({ request }) => {
      const response = await request("/api/ontology?projectId=project-one");
      assert.equal(response.status, 403);
      assert.equal(response.body.error, "ontology project access is forbidden");
    }, {
      auth: authService("outsider"),
      projects: projectService("viewer", "project-member")
    });
  });

  it("filters restricted Object Types unless the current user or group has view access", async () => {
    const projects = projectService("viewer", "ontology-user");
    projects.getProject = async (projectId: string) => ({
      ok: true,
      kind: "platform_project",
      generatedAt: "2026-08-02T00:00:00.000Z",
      project: {
        ...projectRecord(projectId, "ontology-user", "viewer"),
        ontologyResourceAccess: [{
          resourceKind: "object_type",
          resourceId: "Asset",
          inheritance: "restricted",
          grants: [{ principalId: "asset-readers", capabilities: ["view"] }]
        }]
      }
    });

    await withOntologyApi(async ({ request }) => {
      const response = await request("/api/ontology?projectId=project-one");
      assert.equal(response.status, 200);
      assert.deepEqual(response.body.objectTypes, []);
    }, { auth: authService("ontology-user"), projects });

    await withOntologyApi(async ({ request }) => {
      const response = await request("/api/ontology?projectId=project-one");
      assert.equal(response.status, 200);
      assert.deepEqual((response.body.objectTypes as Array<JsonObject>).map((item) => item.id), ["Asset"]);
    }, {
      auth: authService("ontology-user", [], { groups: ["asset-readers"] }),
      projects
    });
  });

  it("supports project-scoped Ontology branch selection and archive safeguards", async () => {
    const persistence = createMemoryPlatformPersistence();
    await withOntologyApi(async ({ request }) => {
      let response = await request("/api/ontology/branches?projectId=project-one");
      assert.equal(response.status, 200);
      assert.deepEqual((response.body.branches as Array<JsonObject>).map((branch) => branch.branchId), ["main"]);

      response = await request("/api/ontology/branches?projectId=project-one", {
        method: "POST",
        body: {
          projectId: "project-one",
          name: "feature/asset-schema",
          title: "Asset schema",
          fromBranchId: "main"
        }
      });
      assert.equal(response.status, 201);
      const created = response.body.branch as JsonObject;
      assert.equal(created.name, "feature/asset-schema");
      assert.equal(created.sourceBranchId, "main");

      response = await request(`/api/ontology/branches/${encodeURIComponent(String(created.branchId))}?projectId=project-one`);
      assert.equal(response.status, 200);
      assert.equal((response.body.branch as JsonObject).branchId, created.branchId);

      response = await request(`/api/ontology/branches/${encodeURIComponent(String(created.branchId))}?projectId=project-one`, {
        method: "DELETE",
        body: { projectId: "project-one", expectedUpdatedAt: created.updatedAt }
      });
      assert.equal(response.status, 200);
      const archived = response.body.branch as JsonObject;
      assert.equal(archived.status, "archived");

      response = await request("/api/ontology/branches?projectId=project-one&includeArchived=true");
      assert.deepEqual(
        (response.body.branches as Array<JsonObject>).map((branch) => [branch.name, branch.status]),
        [["main", "active"], ["feature/asset-schema", "archived"]]
      );

      response = await request(`/api/ontology/branches/${encodeURIComponent(String(created.branchId))}/restore?projectId=project-one`, {
        method: "POST",
        body: { projectId: "project-one", expectedUpdatedAt: archived.updatedAt }
      });
      assert.equal(response.status, 200);
      assert.equal((response.body.branch as JsonObject).status, "active");

      response = await request("/api/ontology/branches/main?projectId=project-one", {
        method: "DELETE",
        body: { projectId: "project-one" }
      });
      assert.equal(response.status, 409);
    }, {
      auth: authService("ontology-user", ["ontology.edit"]),
      projects: projectService("owner", "ontology-user"),
      persistence
    });
  });

  it("projects branch working-state ontology drafts into branch reads", async () => {
    const persistence = createMemoryPlatformPersistence();
    let branchDraft: FoundryConfigDraftRecord | undefined;
    let foundryConfig: PlatformFoundryConfigService;
    foundryConfig = {
      forTenant: () => foundryConfig,
      listDrafts: async (options: { branchId?: string }) =>
        branchDraft && options.branchId === branchDraft.branchId ? [branchDraft] : []
    } as unknown as PlatformFoundryConfigService;

    await withOntologyApi(async ({ request }) => {
      const createdBranch = await request("/api/ontology/branches?projectId=project-one", {
        method: "POST",
        body: {
          projectId: "project-one",
          name: "feature/branch-read",
          title: "Branch read",
          fromBranchId: "main"
        }
      });
      assert.equal(createdBranch.status, 201);
      const branch = createdBranch.body.branch as JsonObject;
      const baseObjectType = ontologyRegistry().objectTypes[0]!;
      branchDraft = {
        draftId: "branch-read-draft",
        kind: "ontology_object_type",
        title: "Branched Asset",
        status: "draft",
        createdAt: "2026-08-02T00:00:00.000Z",
        updatedAt: "2026-08-02T00:01:00.000Z",
        createdBy: "ontology-user",
        projectId: "project-one",
        branchId: String(branch.branchId),
        payload: {
          ...baseObjectType,
          label: "Branched Asset",
          description: "Only visible on the feature branch."
        } as unknown as Record<string, unknown>,
        notes: []
      };

      const response = await request(`/api/ontology?projectId=project-one&branchId=${encodeURIComponent(String(branch.branchId))}`);
      assert.equal(response.status, 200, JSON.stringify(response.body));
      assert.equal((response.body.objectTypes as Array<JsonObject>)[0]?.label, "Branched Asset");
      assert.match(String(response.body.version), /\+branch:ontology-branch-/);
    }, {
      auth: authService("ontology-user", ["ontology.edit"]),
      projects: projectService("owner", "ontology-user"),
      persistence,
      foundryConfig
    });
  });

  it("enriches visible object types with scoped provider runtime evidence", async () => {
    const observed: Array<{ scope?: string; projectId?: string; mode?: string; principal?: string }> = [];
    const objects = {
      providers: async (scope: { scope?: string; projectId?: string }, access?: { mode?: string; principal?: { id?: string } }) => {
        observed.push({
          scope: scope.scope,
          projectId: scope.projectId,
          mode: access?.mode,
          principal: access?.principal?.id
        });
        return {
          ok: true as const,
          kind: "object_provider_registry" as const,
          generatedAt: "2026-08-02T00:00:00.000Z",
          summary: { providers: 1, objectTypes: 1, dataSources: 1, links: 0, modes: { dataset: 1 } },
          providers: [{
            id: "provider-asset",
            objectTypeId: "Asset",
            dataSourceId: "source.assets",
            mode: "dataset" as const,
            primaryKey: "asset_id",
            displayField: "asset_id",
            links: []
          }]
        };
      }
    } as unknown as PlatformObjectService;

    await withOntologyApi(async ({ request }) => {
      const response = await request("/api/ontology?projectId=project-one");
      assert.equal(response.status, 200);
      assert.deepEqual((response.body.objectTypes as Array<JsonObject>)[0]?.runtime, {
        recordsPreviewAvailable: true,
        observedAt: "2026-08-02T00:00:00.000Z",
        objectStorageStatus: "ready",
        schemaStatus: "ready"
      });
    }, {
      auth: authService("ontology-user"),
      projects: projectService("viewer", "ontology-user"),
      objects
    });
    assert.deepEqual(observed, [{ scope: "project", projectId: "project-one", mode: "read", principal: "ontology-user" }]);
  });

  it("projects a scoped successful pipeline resource onto its ontology output", async () => {
    const dataSourceId = ontologyProjectDatasetDataSourceId("project-one", "pipeline-resource");
    const resourceReads: Array<{ projectId: string; resourceId: string; actor?: string; organizationId?: string }> = [];
    const projects = projectService("viewer", "ontology-user");
    projects.getResource = async (projectId, resourceId, options = {}) => {
      resourceReads.push({ projectId, resourceId, actor: options.actor, organizationId: options.organizationId });
      return {
        ok: true,
        kind: "platform_project_resource",
        generatedAt: "2026-08-02T00:00:00.000Z",
        resource: {
          projectId,
          resourceId,
          resourceType: "data-pipeline",
          name: "Asset pipeline",
          status: "active",
          kind: "workspace",
          icon: "data-lineage",
          createdAt: "2026-08-02T00:00:00.000Z",
          createdBy: "pipeline-owner",
          updatedAt: "2026-08-02T01:00:00.000Z",
          updatedBy: "pipeline-owner",
          tags: [],
          metadata: { pipelineWorkspace: pipelineWorkspaceForRouteTest() }
        }
      };
    };
    const objects = {
      providers: async () => ({
        ok: true as const,
        kind: "object_provider_registry" as const,
        generatedAt: "2026-08-02T00:00:00.000Z",
        summary: { providers: 1, objectTypes: 1, dataSources: 1, links: 0, modes: { dataset: 1 } },
        providers: [{
          id: "provider-asset",
          objectTypeId: "Asset",
          dataSourceId,
          mode: "dataset" as const,
          primaryKey: "asset_id",
          displayField: "asset_id",
          links: []
        }]
      })
    } as unknown as PlatformObjectService;

    await withOntologyApi(async ({ request }) => {
      const response = await request("/api/ontology?projectId=project-one");
      assert.equal(response.status, 200);
      assert.deepEqual((response.body.objectTypes as Array<JsonObject>)[0]?.runtime, {
        recordsPreviewAvailable: true,
        observedAt: "2026-08-02T01:00:00.000Z",
        objectStorageStatus: "ready",
        schemaStatus: "ready",
        pipelineStages: [
          { id: "pipeline", status: "ready" },
          { id: "objectStorageV2", status: "ready" }
        ]
      });
    }, { auth: authService("ontology-user"), projects, objects });

    assert.deepEqual(resourceReads, [{
      projectId: "project-one",
      resourceId: "pipeline-resource",
      actor: "ontology-user",
      organizationId: TEST_ONTOLOGY_ROUTE_TENANT.organizationId
    }]);
  });

  it("preserves provider runtime evidence when pipeline enrichment is unavailable", async () => {
    const objects = {
      providers: async () => ({
        ok: true as const,
        kind: "object_provider_registry" as const,
        generatedAt: "2026-08-02T02:00:00.000Z",
        summary: { providers: 1, objectTypes: 1, dataSources: 1, links: 0, modes: { dataset: 1 } },
        providers: [{
          id: "provider-asset",
          objectTypeId: "Asset",
          // Keep provider evidence valid for its own projection while forcing
          // the optional pipeline binding parser down its failure path.
          dataSourceId: undefined as unknown as string,
          mode: "dataset" as const,
          primaryKey: "asset_id",
          displayField: "asset_id",
          links: []
        }]
      })
    } as unknown as PlatformObjectService;

    await withOntologyApi(async ({ request }) => {
      const response = await request("/api/ontology?projectId=project-one");
      assert.equal(response.status, 200);
      assert.deepEqual((response.body.objectTypes as Array<JsonObject>)[0]?.runtime, {
        recordsPreviewAvailable: true,
        observedAt: "2026-08-02T02:00:00.000Z",
        objectStorageStatus: "ready",
        schemaStatus: "ready"
      });
    }, {
      auth: authService("ontology-user"),
      projects: projectService("viewer", "ontology-user"),
      objects
    });
  });

  it("exposes the canonical Ontology Manager catalog as an owned route", async () => {
    await withOntologyApi(async ({ request }) => {
      const response = await request("/api/ontology/catalog");
      assert.equal(response.status, 200);
      assert.equal(response.body.kind, "ontology_catalog");
      assert.deepEqual(
        (response.body.canonicalObjectTypes as Array<{ id?: string }>).map((item) => item.id),
        ["Asset"]
      );
      assert.deepEqual(response.body.sourceMappings, []);
      assert.deepEqual(response.body.healthIssues, []);
      assert.deepEqual(response.body.summary, {
        canonicalObjectTypes: 1,
        draftObjectTypes: 0,
        draftLinks: 0,
        sourceMappings: 0,
        links: 0,
        healthIssues: 0,
        blockingHealthIssues: 0
      });
    }, authService("ontology-user"));
  });

  it("keeps registry and catalog GET requests side-effect free", async () => {
    let refreshCount = 0;
    const service: PlatformOntologyService = {
      refresh: async () => {
        refreshCount += 1;
        await new Promise((resolve) => setTimeout(resolve, 10));
        return {
          ok: true,
          generatedAt: "2026-06-06T00:00:00.000Z",
          overlays: 0,
          errors: [],
          warnings: []
        };
      },
      registry: () => ontologyRegistry()
    };
    await withOntologyApi(async ({ request }) => {
      const [registry, catalog] = await Promise.all([
        request("/api/ontology"),
        request("/api/ontology/catalog")
      ]);
      assert.equal(registry.status, 200);
      assert.equal(catalog.status, 200);
      assert.equal(refreshCount, 0);
    }, { auth: authService("ontology-user"), ontology: service });
  });

  it("exposes project-scoped working states and uses the verified actor for rebase", async () => {
    const calls: Array<{
      operation: string;
      workingStateId?: string;
      actor?: string;
      expectedRevision?: number;
      decision?: string;
      administrativeOverrideReason?: string;
      instructionCount?: number;
      accessActor?: string;
      actorGroups?: string[];
      organizationId?: string;
      spaceId?: string;
    }> = [];
    const boundTenants: Array<{ organizationId?: string; spaceId?: string }> = [];
    const workingState = {
      workingStateId: "working-1",
      draftKind: "ontology_object_type",
      title: "Update Asset",
      projectId: "project-one",
      branchId: "proposal-one",
      baseVersion: "test",
      currentVersion: "test-v2",
      workingVersion: "ontology-working:working-1:r3",
      revision: 3,
      phase: "draft",
      stale: true,
      rebaseRequired: true,
      affectedResources: [{ kind: "object_type", id: "Asset" }],
      changes: { id: "Asset" },
      conflicts: [],
      canRequestReview: false,
      canPublish: false,
      createdAt: "2026-06-06T00:00:00.000Z",
      updatedAt: "2026-06-06T00:00:00.000Z",
      createdBy: "author"
    } as const;
    const branchCalls: Array<Record<string, string>> = [];
    const actionBranches: PlatformActionBranchService = {
      providerKind: "global_branching",
      get: async (input) => {
        branchCalls.push(input);
        return {
          source: "global_branching",
          branchName: input.branchName,
          projectId: input.projectId,
          organizationId: input.organizationId,
          spaceId: input.spaceId,
          branchOwnerId: "branch-owner",
          authorizedActorId: input.actor,
          status: "active",
          indexedObjectTypeIds: ["Asset"],
          catalogRevision: "catalog-v17"
        };
      }
    };
    let foundryConfig: PlatformFoundryConfigService;
    foundryConfig = {
      forTenant: (tenant: { organizationId?: string; spaceId?: string }) => {
        boundTenants.push(tenant);
        return foundryConfig;
      },
      listOntologyWorkingStates: async () => {
        calls.push({ operation: "list" });
        return {
          ok: true,
          kind: "ontology_working_states",
          generatedAt: "2026-06-06T00:00:00.000Z",
          currentVersion: "test-v2",
          summary: { total: 1, draft: 1, validated: 0, inReview: 0, conflicted: 1, published: 0, rejected: 0 },
          workingStates: [workingState]
        };
      },
      getOntologyWorkingState: async (workingStateId: string) => {
        calls.push({ operation: "get", workingStateId });
        return { ok: true, kind: "ontology_working_state", generatedAt: "2026-06-06T00:00:00.000Z", workingState };
      },
      getOntologyWorkingStateHistory: async (workingStateId: string) => {
        calls.push({ operation: "history", workingStateId });
        return {
          ok: true,
          kind: "ontology_working_state_history",
          generatedAt: "2026-06-06T00:00:00.000Z",
          workingStateId,
          events: [{
            eventId: "event-1",
            eventType: "draft.published",
            workingStateId,
            actor: "recorded-actor",
            createdAt: "2026-06-06T00:00:00.000Z",
            payload: {
              ontologyVersionId: "ontology-version-1",
              publishedVersion: "published-version-1",
              secretDefinition: { apiKey: "must-not-leak" },
              projectId: "project-one",
              nested: { hidden: true }
            }
          }]
        };
      },
      rebaseOntologyWorkingState: async (
        workingStateId: string,
        body: { actor?: string; expectedRevision?: number },
        filters?: Parameters<PlatformFoundryConfigService["rebaseOntologyWorkingState"]>[2]
      ) => {
        calls.push({
          operation: "rebase",
          workingStateId,
          actor: body.actor,
          expectedRevision: body.expectedRevision,
          accessActor: filters?.actor,
          actorGroups: filters?.actorGroups,
          organizationId: filters?.organizationId,
          spaceId: filters?.spaceId
        });
        return { ok: true, kind: "ontology_working_state", generatedAt: "2026-06-06T00:00:00.000Z", workingState: { ...workingState, stale: false, rebaseRequired: false } };
      },
      reviewOntologyWorkingStateResource: async (
        workingStateId: string,
        body: { actor?: string; expectedRevision?: number; decision?: string; administrativeOverrideReason?: string },
        filters?: Parameters<PlatformFoundryConfigService["reviewOntologyWorkingStateResource"]>[2]
      ) => {
        calls.push({
          operation: "resource-review",
          workingStateId,
          actor: body.actor,
          expectedRevision: body.expectedRevision,
          decision: body.decision,
          administrativeOverrideReason: body.administrativeOverrideReason,
          accessActor: filters?.actor,
          actorGroups: filters?.actorGroups,
          organizationId: filters?.organizationId,
          spaceId: filters?.spaceId
        });
        return { ok: true, kind: "ontology_working_state", generatedAt: "2026-06-06T00:00:00.000Z", workingState };
      },
      saveOntologySchemaMigrationPlan: async (
        workingStateId: string,
        body: { actor?: string; expectedRevision?: number; instructions?: unknown[] },
        filters?: Parameters<PlatformFoundryConfigService["saveOntologySchemaMigrationPlan"]>[2]
      ) => {
        calls.push({
          operation: "schema-migration-plan",
          workingStateId,
          actor: body.actor,
          expectedRevision: body.expectedRevision,
          instructionCount: body.instructions?.length,
          accessActor: filters?.actor,
          actorGroups: filters?.actorGroups,
          organizationId: filters?.organizationId,
          spaceId: filters?.spaceId
        });
        return { ok: true, kind: "ontology_working_state", generatedAt: "2026-06-06T00:00:00.000Z", workingState };
      },
      resolveOntologyWorkingStateConflicts: async (
        workingStateId: string,
        body: { actor?: string; expectedRevision?: number },
        filters?: Parameters<PlatformFoundryConfigService["resolveOntologyWorkingStateConflicts"]>[2]
      ) => {
        calls.push({
          operation: "resolve-conflicts",
          workingStateId,
          actor: body.actor,
          expectedRevision: body.expectedRevision,
          accessActor: filters?.actor,
          actorGroups: filters?.actorGroups,
          organizationId: filters?.organizationId,
          spaceId: filters?.spaceId
        });
        return { ok: true, kind: "ontology_working_state", generatedAt: "2026-06-06T00:00:00.000Z", workingState: { ...workingState, conflicts: [] } };
      }
    } as unknown as PlatformFoundryConfigService;

    await withOntologyApi(async ({ request }) => {
      let response = await request("/api/ontology/working-states");
      assert.equal(response.status, 400);
      assert.equal(response.body.error, "ontology working state access requires projectId");

      response = await request("/api/ontology/working-states?projectId=project-one");
      assert.equal(response.status, 200);
      assert.equal(response.body.kind, "ontology_working_states");
      assert.deepEqual(boundTenants.at(-1), {
        organizationId: "org-ontology",
        spaceId: "space-ontology"
      });

      response = await request("/api/ontology/working-states/working-1?projectId=project-one");
      assert.equal(response.status, 200);
      assert.equal((response.body.workingState as JsonObject).workingStateId, "working-1");

      response = await request("/api/ontology/working-states/working-1/history?projectId=project-one");
      assert.equal(response.status, 200);
      assert.equal(response.body.kind, "ontology_working_state_history");
      assert.deepEqual((response.body.events as Array<JsonObject>)[0]?.payload, {
        ontologyVersionId: "ontology-version-1",
        publishedVersion: "published-version-1"
      });

      response = await request("/api/ontology/working-states/working-1/preview-status?projectId=project-one");
      assert.equal(response.status, 200);
      assert.deepEqual(response.body, {
        ok: true,
        kind: "ontology_working_state_preview_status",
        generatedAt: response.body.generatedAt,
        workingStateId: "working-1",
        branchId: "proposal-one",
        status: "ready",
        source: "global_branching",
        objectTypes: [{ objectTypeId: "Asset", indexed: true }],
        catalogRevision: "catalog-v17"
      });
      assert.deepEqual(branchCalls, [{
        branchName: "proposal-one",
        projectId: "project-one",
        organizationId: "org-ontology",
        spaceId: "space-ontology",
        actor: "ontology-user"
      }]);

      response = await request("/api/ontology/working-states/working-1/rebase?projectId=project-one", {
        method: "POST",
        body: { actor: "spoofed-actor", expectedRevision: 3 }
      });
      assert.equal(response.status, 200);
      assert.deepEqual(calls.at(-1), {
        operation: "rebase",
        workingStateId: "working-1",
        actor: "ontology-user",
        expectedRevision: 3,
        accessActor: "ontology-user",
        actorGroups: ["group-operators"],
        organizationId: "org-ontology",
        spaceId: "space-ontology"
      });

      response = await request("/api/ontology/working-states/working-1/resource-reviews?projectId=project-one", {
        method: "POST",
        body: {
          actor: "spoofed-reviewer",
          resource: { kind: "object_type", id: "Asset", projectId: "project-one" },
          decision: "approved",
          expectedRevision: 3
        }
      });
      assert.equal(response.status, 200);
      assert.deepEqual(calls.at(-1), {
        operation: "resource-review",
        workingStateId: "working-1",
        actor: "ontology-user",
        expectedRevision: 3,
        decision: "approved",
        administrativeOverrideReason: undefined,
        accessActor: "ontology-user",
        actorGroups: ["group-operators"],
        organizationId: "org-ontology",
        spaceId: "space-ontology"
      });

      response = await request("/api/ontology/working-states/working-1/resource-reviews?projectId=project-one", {
        method: "POST",
        body: {
          resource: { kind: "object_type", id: "Asset", projectId: "project-one" },
          decision: "approved",
          administrativeOverrideReason: "Single-admin break-glass approval",
          expectedRevision: 3
        }
      });
      assert.equal(response.status, 403);
      assert.equal(response.body.error, "platform administrator permission is required for ontology author self-approval");

      response = await request("/api/ontology/working-states/working-1/schema-migration-plan?projectId=project-one", {
        method: "POST",
        body: {
          actor: "spoofed-migration-owner",
          instructions: [{
            changeId: "property-change",
            strategy: "drop_property_edits",
            justification: "Verified replacement"
          }],
          expectedRevision: 3
        }
      });
      assert.equal(response.status, 200);
      assert.deepEqual(calls.at(-1), {
        operation: "schema-migration-plan",
        workingStateId: "working-1",
        actor: "ontology-user",
        expectedRevision: 3,
        instructionCount: 1,
        accessActor: "ontology-user",
        actorGroups: ["group-operators"],
        organizationId: "org-ontology",
        spaceId: "space-ontology"
      });

      response = await request("/api/ontology/working-states/working-1/resolve-conflicts?projectId=project-one", {
        method: "POST",
        body: {
          actor: "spoofed-resolver",
          resolutions: [{
            resource: { kind: "object_type", id: "Asset", projectId: "project-one" },
            strategy: "keep_working"
          }],
          expectedRevision: 3
        }
      });
      assert.equal(response.status, 200);
      assert.deepEqual(calls.at(-1), {
        operation: "resolve-conflicts",
        workingStateId: "working-1",
        actor: "ontology-user",
        expectedRevision: 3,
        accessActor: "ontology-user",
        actorGroups: ["group-operators"],
        organizationId: "org-ontology",
        spaceId: "space-ontology"
      });
    }, {
      auth: authService("ontology-user", ["ontology.edit", "ontology.review"], {
        organizationId: "org-ontology",
        defaultSpaceId: "space-ontology",
        groups: ["group-operators"]
      }),
      projects: projectService("owner", "ontology-user"),
      foundryConfig,
      actionBranches
    });

    await withOntologyApi(async ({ request }) => {
      const response = await request("/api/ontology/working-states/working-1/preview-status?projectId=project-one");
      assert.equal(response.status, 200);
      assert.equal(response.body.status, "unavailable");
      assert.equal(response.body.source, "none");
      assert.equal(response.body.reason, "provider_unavailable");
      assert.deepEqual(response.body.objectTypes, [{ objectTypeId: "Asset", indexed: false }]);
    }, {
      auth: authService("ontology-user", ["ontology.edit", "ontology.review"], {
        organizationId: "org-ontology",
        defaultSpaceId: "space-ontology",
        groups: ["group-operators"]
      }),
      projects: projectService("owner", "ontology-user"),
      foundryConfig
    });

    await withOntologyApi(async ({ request }) => {
      const denied = await request("/api/ontology/working-states/working-1/rebase?projectId=project-one", {
        method: "POST",
        body: { expectedRevision: 3 }
      });
      assert.equal(denied.status, 403);
      assert.equal(
        denied.body.error,
        "ontology working state rebase requires ontology edit permission for object_type Asset"
      );
    }, {
      auth: authService("ontology-user", ["ontology.edit"]),
      projects: projectService("member", "ontology-user", [{
        resourceKind: "object_type",
        resourceId: "Asset",
        inheritance: "restricted",
        grants: [{ principalId: "ontology-user", capabilities: ["view"] }]
      }]),
      foundryConfig
    });

    await withOntologyApi(async ({ request }) => {
      const response = await request("/api/ontology/working-states/working-1/resource-reviews?projectId=project-one", {
        method: "POST",
        body: {
          resource: { kind: "object_type", id: "Asset", projectId: "project-one" },
          decision: "approved",
          administrativeOverrideReason: "Single-admin break-glass approval",
          expectedRevision: 3
        }
      });
      assert.equal(response.status, 200);
      assert.deepEqual(calls.at(-1), {
        operation: "resource-review",
        workingStateId: "working-1",
        actor: "platform-admin",
        expectedRevision: 3,
        decision: "approved",
        administrativeOverrideReason: "Single-admin break-glass approval",
        accessActor: "platform-admin",
        actorGroups: undefined,
        organizationId: "org-ontology-routes-test",
        spaceId: "space-ontology-routes-test"
      });
    }, {
      auth: authService("platform-admin", ["platform.admin"]),
      projects: projectService("owner", "platform-admin"),
      foundryConfig
    });

    const newlyCreatedWorkingState = {
      ...workingState,
      title: "Create New Asset",
      affectedResources: [{ kind: "object_type", id: "NewAsset" }]
    } as const;
    let newResourceFoundryConfig: PlatformFoundryConfigService;
    newResourceFoundryConfig = {
      ...foundryConfig,
      forTenant: () => newResourceFoundryConfig,
      getOntologyWorkingState: async () => ({
        ok: true,
        kind: "ontology_working_state",
        generatedAt: "2026-06-06T00:00:00.000Z",
        workingState: newlyCreatedWorkingState
      }),
      reviewOntologyWorkingStateResource: async (workingStateId: string, body: { actor?: string; expectedRevision?: number; decision?: string; administrativeOverrideReason?: string }) => {
        calls.push({ operation: "resource-review", workingStateId, actor: body.actor, expectedRevision: body.expectedRevision, decision: body.decision, administrativeOverrideReason: body.administrativeOverrideReason });
        return { ok: true, kind: "ontology_working_state", generatedAt: "2026-06-06T00:00:00.000Z", workingState: newlyCreatedWorkingState };
      }
    } as unknown as PlatformFoundryConfigService;
    await withOntologyApi(async ({ request }) => {
      const response = await request("/api/ontology/working-states/working-1/resource-reviews?projectId=project-one", {
        method: "POST",
        body: {
          resource: { kind: "object_type", id: "NewAsset", projectId: "project-one" },
          decision: "approved",
          administrativeOverrideReason: "Single-admin break-glass approval",
          expectedRevision: 3
        }
      });
      assert.equal(response.status, 200);
      assert.deepEqual(calls.at(-1), {
        operation: "resource-review",
        workingStateId: "working-1",
        actor: "platform-admin",
        expectedRevision: 3,
        decision: "approved",
        administrativeOverrideReason: "Single-admin break-glass approval"
      });
    }, {
      auth: authService("platform-admin", ["platform.admin"]),
      projects: projectService("owner", "platform-admin"),
      foundryConfig: newResourceFoundryConfig
    });

    await withOntologyApi(async ({ request }) => {
      const readable = await request("/api/ontology/working-states?projectId=project-one");
      assert.equal(readable.status, 200);
      const blocked = await request("/api/ontology/working-states/working-1/rebase?projectId=project-one", {
        method: "POST",
        body: { expectedRevision: 3 }
      });
      assert.equal(blocked.status, 403);
      assert.equal(blocked.body.error, "ontology working state rebase project write access is forbidden");
    }, {
      auth: authService("ontology-viewer"),
      projects: projectService("viewer", "ontology-viewer"),
      foundryConfig
    });
  });

  it("checks every affected resource before rebasing a multi-resource working state", async () => {
    const workingState = {
      workingStateId: "working-multi",
      draftKind: "ontology",
      title: "Update Asset and RestrictedAsset",
      projectId: "project-one",
      baseVersion: "test",
      currentVersion: "test-v2",
      workingVersion: "ontology-working:working-multi:r1",
      revision: 1,
      phase: "draft",
      stale: true,
      rebaseRequired: true,
      affectedResources: [
        { kind: "object_type", id: "Asset" },
        { kind: "object_type", id: "RestrictedAsset" }
      ],
      changes: {},
      conflicts: [],
      canRequestReview: false,
      canPublish: false,
      createdAt: "2026-06-06T00:00:00.000Z",
      updatedAt: "2026-06-06T00:00:00.000Z",
      createdBy: "ontology-user"
    } as const;
    let rebaseCalls = 0;
    let foundryConfig: PlatformFoundryConfigService;
    foundryConfig = {
      forTenant: () => foundryConfig,
      getOntologyWorkingState: async () => ({
        ok: true,
        kind: "ontology_working_state",
        generatedAt: "2026-06-06T00:00:00.000Z",
        workingState
      }),
      rebaseOntologyWorkingState: async () => {
        rebaseCalls += 1;
        return {
          ok: true,
          kind: "ontology_working_state",
          generatedAt: "2026-06-06T00:00:00.000Z",
          workingState
        };
      }
    } as unknown as PlatformFoundryConfigService;

    await withOntologyApi(async ({ request }) => {
      const denied = await request("/api/ontology/working-states/working-multi/rebase?projectId=project-one", {
        method: "POST",
        body: { expectedRevision: 1 }
      });
      assert.equal(denied.status, 403);
      assert.equal(
        denied.body.error,
        "ontology working state rebase requires ontology edit permission for object_type RestrictedAsset"
      );
      assert.equal(rebaseCalls, 0);
    }, {
      auth: authService("ontology-user", ["ontology.edit"]),
      projects: projectService("member", "ontology-user", [{
        resourceKind: "object_type",
        resourceId: "RestrictedAsset",
        inheritance: "restricted",
        grants: [{ principalId: "ontology-user", capabilities: ["view"] }]
      }]),
      foundryConfig
    });
  });

  it("requires a verified session before creating object type previews", async () => {
    await withOntologyApi(async ({ request }) => {
      const response = await request("/api/ontology/object-types/creation-preview", {
        method: "POST",
        body: { name: "Inspection" }
      });
      assert.equal(response.status, 401);
      assert.equal(response.body.error, "authentication required");
    });

    await withOntologyApi(async ({ request }) => {
      const response = await request("/api/ontology/object-types/creation-preview", {
        method: "POST",
        body: {
          name: "Inspection",
          developmentStatus: "promoted",
          displayVisibility: "hidden",
          properties: [{ id: "id", type: "string", developmentStatus: "example" }]
        }
      });
      assert.equal(response.status, 200);
      assert.equal(response.body.kind, "ontology_object_type_creation_preview");
      const normalized = response.body.normalized as {
        developmentStatus?: unknown;
        displayVisibility?: unknown;
        properties?: Array<{ developmentStatus?: unknown }>;
      };
      assert.equal(normalized.developmentStatus, "promoted");
      assert.equal(normalized.displayVisibility, "prominent");
      assert.equal(normalized.properties?.[0]?.developmentStatus, "example");

      const invalidPropertyStatus = await request("/api/ontology/object-types/creation-preview", {
        method: "POST",
        body: {
          name: "Inspection",
          properties: [{ id: "id", type: "string", developmentStatus: "promoted" }]
        }
      });
      assert.equal(invalidPropertyStatus.status, 400);
      assert.equal(typeof invalidPropertyStatus.body.error, "string");
      assert.match(invalidPropertyStatus.body.error as string, /developmentStatus has an unsupported value/u);
    }, authService("ontology-user"));
  });

  it("keeps a draft author able to review a new object before it enters the active registry", async () => {
    const persistence = createMemoryPlatformPersistence();
    const workingState = {
      workingStateId: "water-quality-window-working",
      draftKind: "ontology_object_type",
      title: "Water quality evidence window",
      projectId: "project-one",
      baseVersion: "registry-v1",
      currentVersion: "registry-v1",
      workingVersion: "ontology-working:water-quality-window-working:r1",
      revision: 1,
      phase: "validated",
      stale: false,
      rebaseRequired: false,
      affectedResources: [{ kind: "object_type", id: "WaterQualityEvidenceWindow" }],
      changes: { id: "WaterQualityEvidenceWindow" },
      conflicts: [],
      breakingChanges: [],
      schemaMigrationIssues: [],
      protectionPolicies: [],
      resourceReviews: [],
      policyIssues: [],
      mergeChecks: {},
      canRequestReview: true,
      canPublish: false,
      createdAt: "2026-06-06T00:00:00.000Z",
      updatedAt: "2026-06-06T00:00:00.000Z",
      createdBy: "pipeline-owner"
    } as const;
    let foundryConfig: PlatformFoundryConfigService;
    foundryConfig = {
      forTenant: () => foundryConfig,
      listOntologyWorkingStates: async () => ({
        ok: true,
        kind: "ontology_working_states",
        generatedAt: "2026-06-06T00:00:00.000Z",
        currentVersion: "registry-v1",
        summary: { total: 1, draft: 0, validated: 1, inReview: 0, conflicted: 0, published: 0, rejected: 0 },
        workingStates: [workingState]
      })
    } as unknown as PlatformFoundryConfigService;

    await withOntologyApi(async ({ request }) => {
      const visible = await request("/api/ontology/working-states?projectId=project-one");
      assert.equal(visible.status, 200);
      assert.equal((visible.body.workingStates as unknown[]).length, 1);
    }, {
      auth: authService("pipeline-owner"),
      projects: projectService("owner", "pipeline-owner", [{
        resourceKind: "object_type",
        resourceId: "WaterQualityEvidenceWindow",
        inheritance: "restricted",
        grants: []
      }]),
      persistence,
      foundryConfig
    });

    await withOntologyApi(async ({ request }) => {
      const hidden = await request("/api/ontology/working-states?projectId=project-one");
      assert.equal(hidden.status, 200);
      assert.deepEqual(hidden.body.workingStates, []);
    }, {
      auth: authService("other-user"),
      projects: projectService("viewer", "other-user", [{
        resourceKind: "object_type",
        resourceId: "WaterQualityEvidenceWindow",
        inheritance: "restricted",
        grants: []
      }]),
      persistence,
      foundryConfig
    });
  });

  it("limits full ontology registry scope to platform admins", async () => {
    await withOntologyApi(async ({ request }) => {
      const blocked = await request("/api/ontology?scope=all");
      assert.equal(blocked.status, 403);
      assert.equal(blocked.body.error, "platform admin permission is required for full ontology registry scope");
    }, { auth: authService("ontology-user") });

    await withOntologyApi(async ({ request }) => {
      const allowed = await request("/api/ontology?scope=all");
      assert.equal(allowed.status, 200);
      assert.equal(allowed.body.kind, "ontology_registry");
    }, { auth: authService("admin", ["platform.admin"]) });
  });

  it("exposes Ontology Manager auxiliary resource routes", async () => {
    await withOntologyApi(async ({ request }) => {
      const sharedProperties = await request("/api/ontology/shared-properties");
      const groups = await request("/api/ontology/groups");
      const interfaces = await request("/api/ontology/interfaces");
      const valueTypes = await request("/api/ontology/value-types");
      const repositories = await request("/api/ontology/code-repositories");

      assert.equal(sharedProperties.status, 200);
      const [sharedStatus] = sharedProperties.body.sharedProperties as Array<Record<string, unknown>>;
      assert.equal(sharedStatus?.id, "shared-property:status");
      assert.equal(sharedStatus?.apiName, "status");
      assert.deepEqual(sharedStatus?.objectTypeIds, ["Asset"]);
      assert.deepEqual(sharedStatus?.propertyIds, ["Asset.status"]);
      assert.equal(sharedStatus?.valueTypeId, "value-type:asset-status");

      const [operationsGroup] = groups.body.groups as Array<Record<string, unknown>>;
      assert.equal(operationsGroup?.id, "operations");
      assert.equal(operationsGroup?.apiName, "operations");
      assert.equal(operationsGroup?.searchable, true);
      assert.equal(operationsGroup?.filterable, true);

      const [assetInterface] = interfaces.body.interfaces as Array<Record<string, unknown>>;
      assert.equal(assetInterface?.id, "asset-resource");
      assert.equal(assetInterface?.apiName, "assetResource");
      assert.deepEqual(assetInterface?.implementedBy, ["Asset"]);
      assert.deepEqual((assetInterface?.propertyRequirements as Array<Record<string, unknown>>).map((property) => ({
        propertyId: property.propertyId,
        required: property.required
      })), [
        { propertyId: "asset_id", required: true },
        { propertyId: "status", required: false }
      ]);

      const [assetStatusValueType] = valueTypes.body.valueTypes as Array<Record<string, unknown>>;
      assert.equal(assetStatusValueType?.id, "value-type:asset-status");
      assert.equal(assetStatusValueType?.apiName, "assetStatus");
      assert.equal(assetStatusValueType?.version, "v1");
      assert.equal(assetStatusValueType?.previewValue, "active");
      assert.deepEqual(assetStatusValueType?.constraints, ["enum:active|retired"]);
      assert.deepEqual((assetStatusValueType?.constraintDefinitions as Array<Record<string, unknown>>).map((constraint) => constraint.kind), ["enum"]);

      const [activeRegistry] = repositories.body.repositories as Array<Record<string, unknown>>;
      assert.equal(activeRegistry?.id, "ontology-as-code:active-registry");
      assert.equal(activeRegistry?.apiName, "activeOntologyRegistry");
      assert.equal(activeRegistry?.repositoryId, "config/ontology");
      assert.deepEqual(activeRegistry?.filePaths, ["object-types/Asset.json"]);
      assert.deepEqual(activeRegistry?.ontologyImports, {
        objectTypeIds: ["Asset"],
        linkTypeIds: [],
        interfaceIds: ["asset-resource"]
      });
    }, authService("ontology-user"));
  });

  it("exposes persisted ontology projection active views on read routes", async () => {
    const persistenceQueries: Array<{ kind: "records" | "transactions"; query: JsonObject }> = [];
    const persistence = recordingPersistence(await ontologyProjectionPersistence(), persistenceQueries);
    await withOntologyApi(async ({ request }) => {
      const objectTypes = await request("/api/ontology/object-types");
      const body = objectTypes.body as {
        kernel?: { activeView?: { dataset?: { datasetId?: string }; transactionId?: string } };
        storage?: { activeView?: { viewId?: string; rowCount?: number } };
      };

      assert.equal(objectTypes.status, 200);
      assert.equal(body.kernel?.activeView?.dataset?.datasetId, "ontology-projection");
      assert.equal(body.kernel?.activeView?.transactionId, "ontology-projection:route-snapshot");
      assert.equal(body.storage?.activeView?.viewId, "ontology-projection:active-view");
      assert.equal(body.storage?.activeView?.rowCount, 1);
      assert.equal(persistenceQueries.some(({ query }) =>
        query.namespace === "foundry" &&
        query.area === "dataset-kernel" &&
        Array.isArray(query.payloadTextFilters) &&
        query.payloadTextFilters.some((filter) =>
          typeof filter === "object" &&
          filter !== null &&
          Array.isArray((filter as { path?: unknown }).path) &&
          ((filter as { path?: unknown[] }).path ?? []).join(".") === "dataset.datasetId" &&
          (filter as { equals?: unknown }).equals === "ontology-projection"
        ) &&
        query.organizationId === "org-ontology" &&
        query.spaceId === "space-ontology"
      ), true);
    }, {
      auth: authService("ontology-user", [], {
        organizationId: "org-ontology",
        defaultSpaceId: "space-ontology"
      }),
      persistence
    });
  });

  it("keeps ontology routes available when projection active view persistence is unavailable", async () => {
    const persistence = {
      ...createMemoryPlatformPersistence(),
      listRecords: async () => {
        throw new Error("configured postgres persistence is not ready");
      }
    } as PlatformPersistenceService;

    await withOntologyApi(async ({ request }) => {
      const response = await request("/api/ontology/object-types");
      const body = response.body as {
        kernel?: { activeView?: unknown };
        objectTypes?: unknown[];
        storage?: { activeView?: unknown };
      };

      assert.equal(response.status, 200);
      assert.equal(body.kernel?.activeView, undefined);
      assert.equal(body.storage?.activeView, undefined);
      assert.equal((body.objectTypes ?? []).length, 1);
    }, {
      auth: authService("ontology-user"),
      persistence
    });
  });

  it("exposes immutable ontology version history and the active pointer", async () => {
    const persistence = createMemoryPlatformPersistence();
    const activation = ontologyVersionActivationOperation({
      draft: {
        draftId: "ontology-draft-1",
        kind: "ontology",
        title: "Publish Asset",
        status: "published",
        revision: 1,
        createdAt: "2026-07-17T00:00:00.000Z",
        updatedAt: "2026-07-17T00:00:00.000Z",
        createdBy: "author",
        payload: { objectTypes: [{ id: "Asset" }] },
        ontologyWorkingState: {
          baseVersion: "registry-v1",
          affectedResources: [{ kind: "object_type", id: "Asset", resourceId: "Asset" }],
          baseSnapshots: []
        },
        notes: []
      },
      publishedVersion: "foundry-config-v1",
      publishedAt: "2026-07-17T00:00:00.000Z",
      publishedBy: "reviewer",
      namespace: "foundry-platform",
      tenant: TEST_ONTOLOGY_ROUTE_TENANT
    });
    await persistence.writeBatch([activation]);

    await withOntologyApi(async ({ request }) => {
      const forbidden = await request("/api/ontology/versions");
      assert.equal(forbidden.status, 403);
      assert.equal(forbidden.body.error, "global ontology version history requires platform admin permission");
      const activeForbidden = await request("/api/ontology/versions/active");
      assert.equal(activeForbidden.status, 403);
      assert.equal(activeForbidden.body.error, "global ontology active version requires platform admin permission");
    }, {
      auth: authService("ontology-user"),
      persistence,
      namespace: "foundry-platform"
    });

    await withOntologyApi(async ({ request }) => {
      const versions = await request("/api/ontology/versions");
      assert.equal(versions.status, 200);
      assert.equal((versions.body.activeVersion as JsonObject).versionId, activation.version.versionId);
      assert.equal((versions.body.versions as Array<JsonObject>)[0]?.state, "active");

      const active = await request("/api/ontology/versions/active");
      assert.equal(active.status, 200);
      assert.equal((active.body.version as JsonObject).contentHash, activation.version.contentHash);
    }, {
      auth: authService("ontology-admin", [PLATFORM_PERMISSION_PLATFORM_ADMIN]),
      persistence,
      namespace: "foundry-platform"
    });
  });

  it("publishes exact project counts only from the active ontology index frame", async () => {
    const persistence = createMemoryPlatformPersistence();
    const activation = ontologyVersionActivationOperation({
      draft: {
        draftId: "ontology-counts-v1",
        kind: "ontology",
        title: "Publish Asset counts",
        status: "published",
        revision: 1,
        createdAt: "2026-07-18T00:00:00.000Z",
        updatedAt: "2026-07-18T00:00:00.000Z",
        createdBy: "author",
        payload: { objectTypes: [{ id: "Asset" }] },
        ontologyWorkingState: {
          baseVersion: "registry-v1",
          affectedResources: [{ kind: "object_type", id: "Asset", resourceId: "Asset" }],
          baseSnapshots: []
        },
        notes: []
      },
      publishedVersion: "foundry-config-counts-v1",
      publishedAt: "2026-07-18T00:00:00.000Z",
      publishedBy: "reviewer",
      namespace: "foundry-platform",
      tenant: TEST_ONTOLOGY_ROUTE_TENANT
    });
    await persistence.writeBatch([
      activation,
      {
        kind: "object-index.replace",
        namespace: "foundry-platform",
        ...TEST_ONTOLOGY_ROUTE_TENANT,
        indexedAt: "2026-07-18T00:05:00.000Z",
        providers: [],
        objects: [{
          objectTypeId: "Asset",
          objectId: "asset-1",
          displayName: "Asset 1",
          properties: { asset_id: "asset-1" },
          source: {
            dataSourceId: "dataset:project-one:asset-resource",
            providerId: "asset-provider"
          },
          updatedAt: "2026-07-18T00:05:00.000Z"
        }],
        links: [],
        snapshot: {
          snapshotId: "object-index-counts-v1",
          ontologyVersionId: activation.version.versionId,
          indexedAt: "2026-07-18T00:05:00.000Z",
          totalObjects: 1,
          totalLinks: 0,
          objectTypes: { Asset: 1 }
        }
      }
    ]);

    await withOntologyApi(async ({ request }) => {
      const ready = await request("/api/ontology?projectId=project-one");
      assert.equal(ready.status, 200);
      assert.equal((ready.body.objectIndex as JsonObject).status, "ready");
      assert.equal((ready.body.objectTypes as Array<JsonObject>)[0]?.objectCount, 1);
      assert.equal((ready.body.objectTypes as Array<JsonObject>)[0]?.objectCountStatus, "ready");
    }, {
      auth: authService("ontology-user"),
      projects: projectService("owner", "ontology-user"),
      persistence,
      namespace: "foundry-platform"
    });

    const nextActivation = ontologyVersionActivationOperation({
      draft: {
        draftId: "ontology-counts-v2",
        kind: "ontology",
        title: "Publish Asset counts v2",
        status: "published",
        revision: 2,
        createdAt: "2026-07-18T01:00:00.000Z",
        updatedAt: "2026-07-18T01:00:00.000Z",
        createdBy: "author",
        payload: { objectTypes: [{ id: "Asset", description: "v2" }] },
        ontologyWorkingState: {
          baseVersion: activation.version.versionId,
          affectedResources: [{ kind: "object_type", id: "Asset", resourceId: "Asset" }],
          baseSnapshots: []
        },
        notes: []
      },
      publishedVersion: "foundry-config-counts-v2",
      publishedAt: "2026-07-18T01:00:00.000Z",
      publishedBy: "reviewer",
      parent: activation.activation,
      namespace: "foundry-platform",
      tenant: TEST_ONTOLOGY_ROUTE_TENANT
    });
    await persistence.writeBatch([nextActivation]);

    await withOntologyApi(async ({ request }) => {
      const stale = await request("/api/ontology?projectId=project-one");
      assert.equal(stale.status, 200);
      assert.equal((stale.body.objectIndex as JsonObject).status, "stale");
      assert.equal((stale.body.objectTypes as Array<JsonObject>)[0]?.objectCount, undefined);
      assert.equal((stale.body.objectTypes as Array<JsonObject>)[0]?.objectCountStatus, "stale");
    }, {
      auth: authService("ontology-user"),
      projects: projectService("owner", "ontology-user"),
      persistence,
      namespace: "foundry-platform"
    });
  });

  it("evaluates and persists ontology health under project write access", async () => {
    const persistence = createMemoryPlatformPersistence();
    const registry = promotionRouteRegistry();
    registry.sourceMappings[0]!.status = "stale";
    registry.sourceMappings[0]!.observedAt = "2026-06-01T00:00:00.000Z";
    registry.dataSources[0]!.status = "blocked";
    await persistence.writeBatch([ontologyVersionActivationOperation({
      draft: {
        draftId: "foreign-health-version",
        kind: "ontology",
        title: "Foreign project health version",
        status: "published",
        revision: 1,
        createdAt: "2026-07-19T00:00:00.000Z",
        updatedAt: "2026-07-19T00:00:00.000Z",
        createdBy: "foreign-author",
        projectId: "project-two",
        payload: { objectTypes: [{ id: "Foreign" }] },
        ontologyWorkingState: {
          baseVersion: "registry-v0",
          affectedResources: [{ kind: "object_type", id: "Foreign" }],
          baseSnapshots: []
        },
        notes: []
      },
      publishedVersion: "foreign-health-v1",
      publishedAt: "2026-07-19T00:00:00.000Z",
      publishedBy: "foreign-reviewer",
      namespace: "foundry-platform",
      tenant: TEST_ONTOLOGY_ROUTE_TENANT
    })]);
    await withOntologyApi(async ({ request }) => {
      const globalHealth = await request("/api/ontology/health");
      assert.equal(globalHealth.status, 403);
      assert.equal(globalHealth.body.error, "global ontology health requires platform admin permission");

      const evaluated = await request("/api/ontology/health/evaluate?projectId=project-one", { method: "POST" });
      assert.equal(evaluated.status, 200);
      assert.equal(evaluated.body.kind, "ontology_health");
      assert.ok(Number((evaluated.body.summary as JsonObject).total) > 0);
      assert.equal(
        (evaluated.body.observations as Array<JsonObject>).some((observation) => observation.ontologyVersionId !== undefined),
        false
      );

      const health = await request("/api/ontology/health?projectId=project-one");
      assert.equal(health.status, 200);
      assert.deepEqual(health.body.summary, evaluated.body.summary);
      assert.ok((health.body.observations as Array<JsonObject>).some((item) => item.code === "source_inaccessible"));

      const issue = (health.body.observations as Array<JsonObject>)
        .find((item) => item.code === "source_inaccessible");
      assert.ok(issue?.issueId);
      const acknowledged = await request(
        `/api/ontology/health/${encodeURIComponent(String(issue.issueId))}?projectId=project-one`,
        {
          method: "PUT",
          body: {
            projectId: "project-one",
            status: "acknowledged"
          }
        }
      );
      assert.equal(acknowledged.status, 200);
      const acknowledgedIssue = (acknowledged.body.observations as Array<JsonObject>)
        .find((item) => item.issueId === issue.issueId);
      assert.equal(acknowledgedIssue?.status, "acknowledged");
      assert.equal(acknowledgedIssue?.owner, "ontology-user");

      const invalidWaiver = await request(
        `/api/ontology/health/${encodeURIComponent(String(issue.issueId))}?projectId=project-one`,
        {
          method: "PUT",
          body: {
            projectId: "project-one",
            status: "waived"
          }
        }
      );
      assert.equal(invalidWaiver.status, 400);

      const cleanup = await request("/api/ontology/cleanup?projectId=project-one");
      assert.equal(cleanup.status, 200);
      const assetCandidate = (cleanup.body.candidates as Array<JsonObject>)
        .find((candidate) => candidate.objectTypeId === "Asset");
      assert.ok(assetCandidate);
      assert.ok((assetCandidate.flags as Array<JsonObject>)
        .some((flag) => flag.id === "stale_datasource"));
    }, {
      auth: authService("ontology-user", ["ontology.edit"]),
      projects: projectService("owner", "ontology-user"),
      persistence,
      ontology: { registry: () => registry }
    });
  });

  it("checks every selected Object Type before recording a cleanup action", async () => {
    const persistence = createMemoryPlatformPersistence();
    await withOntologyApi(async ({ request }) => {
      const denied = await request("/api/ontology/cleanup/actions?projectId=project-one", {
        method: "POST",
        body: {
          projectId: "project-one",
          objectTypeIds: ["Asset", "RestrictedAsset"],
          action: "deleted"
        }
      });
      assert.equal(denied.status, 403);
      assert.equal(
        denied.body.error,
        "ontology cleanup requires ontology edit permission for object_type RestrictedAsset"
      );
    }, {
      auth: authService("ontology-user", ["ontology.edit"]),
      projects: projectService("member", "ontology-user", [{
        resourceKind: "object_type",
        resourceId: "RestrictedAsset",
        inheritance: "restricted",
        grants: [{ principalId: "ontology-user", capabilities: ["view"] }]
      }]),
      persistence
    });
  });

  it("keeps project-visible Action and Logic health records while hiding foreign records", async () => {
    const persistence = createMemoryPlatformPersistence();
    const healthNamespace = ontologyHealthPersistenceNamespace("foundry-platform", "project-one");
    const issue = (resourceKind: "action_type" | "function", resourceId: string) => ({
      issueId: `${resourceKind}:${resourceId}`,
      code: "unsafe_breaking_usage" as const,
      detail: "test auxiliary health issue",
      resourceId,
      resourceKind,
      severity: "warning" as const,
      blocksPublication: false,
      evidence: [],
      status: "open" as const,
      firstObservedAt: "2026-07-20T00:00:00.000Z",
      lastObservedAt: "2026-07-20T00:00:00.000Z",
      occurrenceCount: 1
    });
    await persistence.writeBatch([{
      kind: "ontology-health.observations.replace",
      namespace: healthNamespace,
      ...TEST_ONTOLOGY_ROUTE_TENANT,
      evaluatedAt: "2026-07-20T00:00:00.000Z",
      observations: [
        issue("action_type", "visible-action"),
        issue("action_type", "foreign-action"),
        issue("function", "visible-function"),
        issue("function", "foreign-function")
      ]
    }]);

    const actionRegistry = {
      ok: true,
      kind: "action_type_registry",
      generatedAt: "2026-07-20T00:00:00.000Z",
      version: "actions-v1",
      actionTypes: [
        { id: "visible-action", projectId: "project-one" },
        { id: "foreign-action", projectId: "project-two" }
      ],
      summary: { actionTypes: 2, executorV0Supported: 0, blocked: 0, approvalRequired: 0, roleProtected: 0, markingProtected: 0 },
      validation: { ok: true, errors: [], warnings: [] }
    } as unknown as ActionTypeRegistryResponse;
    const actions = {
      registryForScope: (scope: { projectId?: string }) => ({
        ...actionRegistry,
        actionTypes: actionRegistry.actionTypes.filter((action) => !scope.projectId || action.projectId === scope.projectId)
      })
    } as unknown as PlatformActionService;
    const logicRegistry = {
      ok: true,
      generatedAt: "2026-07-20T00:00:00.000Z",
      version: "logic-v1",
      functions: [
        { id: "visible-function", projectBinding: { projectId: "project-one" } },
        { id: "foreign-function", projectBinding: { projectId: "project-two" } }
      ],
      functionInterfaces: [],
      evalSuites: [],
      gaps: [],
      nextActions: []
    } as unknown as LogicRegistryResponse;
    const logic = {
      registry: async () => logicRegistry
    } as unknown as PlatformLogicService;

    await withOntologyApi(async ({ request }) => {
      const health = await request("/api/ontology/health?projectId=project-one");
      assert.equal(health.status, 200);
      assert.deepEqual(
        (health.body.observations as Array<JsonObject>).map((observation) => observation.resourceId),
        ["visible-action", "visible-function"]
      );
    }, {
      auth: authService("ontology-user"),
      projects: projectService("owner", "ontology-user"),
      persistence,
      ontology: { registry: () => promotionRouteRegistry() },
      actions,
      logic,
      namespace: "foundry-platform"
    });
  });

  it("rejects ontology health mutations from project viewers", async () => {
    await withOntologyApi(async ({ request }) => {
      const readable = await request("/api/ontology/health?projectId=project-one");
      assert.equal(readable.status, 200);

      const blocked = await request("/api/ontology/health/evaluate?projectId=project-one", {
        method: "POST"
      });
      assert.equal(blocked.status, 403);
      assert.equal(blocked.body.error, "ontology health evaluation project write access is forbidden");

      const triageBlocked = await request("/api/ontology/health/issue-one?projectId=project-one", {
        method: "PUT",
        body: {
          projectId: "project-one",
          status: "acknowledged"
        }
      });
      assert.equal(triageBlocked.status, 403);
      assert.equal(triageBlocked.body.error, "ontology health triage project write access is forbidden");
    }, {
      auth: authService("ontology-viewer"),
      projects: projectService("viewer", "ontology-viewer"),
      persistence: createMemoryPlatformPersistence()
    });
  });

  it("does not allow project health triage to mutate an observation outside the active registry", async () => {
    const persistence = createMemoryPlatformPersistence();
    const outsideRegistry = promotionRouteRegistry();
    outsideRegistry.sourceMappings[0]!.id = "mapping:outside-project";
    outsideRegistry.sourceMappings[0]!.projectId = "project-two";
    outsideRegistry.sourceMappings[0]!.status = "stale";
    outsideRegistry.sourceMappings[0]!.observedAt = "2026-06-01T00:00:00.000Z";
    const healthOperation = ontologyHealthReplaceOperation(outsideRegistry, {
      evaluatedAt: "2026-06-20T00:00:00.000Z",
      namespace: ontologyHealthPersistenceNamespace("foundry-platform", "project-two"),
      tenant: TEST_ONTOLOGY_ROUTE_TENANT
    });
    const outsideIssue = healthOperation.observations.find((observation) => observation.code === "source_schema_change");
    assert.ok(outsideIssue?.issueId);
    await persistence.writeBatch([healthOperation]);

    await withOntologyApi(async ({ request }) => {
      const blocked = await request(
        `/api/ontology/health/${encodeURIComponent(String(outsideIssue!.issueId))}?projectId=project-one`,
        {
          method: "PUT",
          body: {
            projectId: "project-one",
            status: "acknowledged"
          }
        }
      );
      assert.equal(blocked.status, 404);
      const healthStore = persistence.ontologyDefinitions;
      assert.ok(healthStore?.listHealthObservations);
      const stored = await healthStore.listHealthObservations(
        ontologyHealthPersistenceNamespace("foundry-platform", "project-two"),
        1000,
        TEST_ONTOLOGY_ROUTE_TENANT
      );
      assert.equal(stored?.find((observation) => observation.issueId === outsideIssue!.issueId)?.status, "open");
    }, {
      auth: authService("ontology-user", ["ontology.edit"]),
      projects: projectService("owner", "ontology-user"),
      persistence,
      namespace: "foundry-platform",
      ontology: { registry: () => promotionRouteRegistry() }
    });
  });

  it("creates a governed source-promotion working state without activating the mapping", async () => {
    const calls: Array<{ operation: string; actor?: string; mappingStatus?: string }> = [];
    const boundTenants: Array<{ organizationId?: string; spaceId?: string }> = [];
    let foundryConfig: PlatformFoundryConfigService;
    foundryConfig = {
      forTenant: (tenant: { organizationId?: string; spaceId?: string }) => {
        boundTenants.push(tenant);
        return foundryConfig;
      },
      createDraft: async (request: { createdBy?: string; payload?: Record<string, unknown> }) => {
        const mappings = request.payload?.sourceMappings as Array<{ status?: string }> | undefined;
        calls.push({ operation: "create", actor: request.createdBy, mappingStatus: mappings?.at(-1)?.status });
        return { draft: { draftId: "promotion-draft-1" } };
      },
      getOntologyWorkingState: async (workingStateId: string) => ({
        ok: true,
        kind: "ontology_working_state",
        generatedAt: "2026-07-17T00:00:00.000Z",
        workingState: {
          workingStateId,
          draftKind: "ontology",
          title: "Promote Asset source",
          projectId: "project-one",
          baseVersion: "registry-v1",
          currentVersion: "registry-v1",
          workingVersion: "ontology-working:promotion-draft-1:r1",
          revision: 1,
          phase: "draft",
          stale: false,
          rebaseRequired: false,
          affectedResources: [{ kind: "source_mapping", id: "mapping:asset-source" }],
          changes: {},
          conflicts: [],
          canRequestReview: false,
          canPublish: false,
          createdAt: "2026-07-17T00:00:00.000Z",
          updatedAt: "2026-07-17T00:00:00.000Z",
          createdBy: "ontology-user"
        }
      })
    } as unknown as PlatformFoundryConfigService;

    await withOntologyApi(async ({ request }) => {
      const response = await request("/api/ontology/source-mappings/mapping%3Aasset-source/promotions?projectId=project-one", {
        method: "POST",
        body: {
          targetObjectTypeId: "Asset",
          expectedSchemaDigest: "schema-v1"
        }
      });
      assert.equal(response.status, 201);
      assert.equal(response.body.kind, "ontology_source_promotion");
      assert.equal((response.body.workingState as JsonObject).workingStateId, "promotion-draft-1");
      assert.deepEqual(calls, [{ operation: "create", actor: "ontology-user", mappingStatus: "active" }]);
      assert.deepEqual(boundTenants, [{
        organizationId: "org-ontology-promotion",
        spaceId: "space-ontology-promotion"
      }]);
      assert.equal(promotionRouteRegistry().sourceMappings[0]?.status, "ready");
    }, {
      auth: authService("ontology-user", ["ontology.edit"], {
        organizationId: "org-ontology-promotion",
        defaultSpaceId: "space-ontology-promotion"
      }),
      projects: projectService("owner", "ontology-user"),
      persistence: createMemoryPlatformPersistence(),
      foundryConfig,
      ontology: { registry: () => promotionRouteRegistry() }
    });
  });

  it("previews and stages legacy ontology metadata repair through Foundry Config", async () => {
    const registry = promotionRouteRegistry();
    registry.links = [{
      id: "asset-self-link",
      label: "Asset self link",
      description: "Legacy link used by the metadata backfill test.",
      from: "Asset",
      to: "Asset",
      fromSide: {
        objectTypeId: "Asset",
        displayName: "Source asset",
        apiName: "sourceAsset",
        visibility: "normal"
      },
      toSide: {
        objectTypeId: "Asset",
        displayName: "Target asset",
        apiName: "targetAsset",
        visibility: "normal"
      },
      cardinality: "one_to_one",
      dataSources: [],
      resolverTools: [],
      implemented: true,
      projectId: "project-one"
    }];
    let captured: { kind?: string; projectId?: string; branchId?: string; createdBy?: string; payload?: Record<string, unknown>; notes?: string[] } | undefined;
    let foundryConfig: PlatformFoundryConfigService;
    foundryConfig = {
      forTenant: () => foundryConfig,
      listDrafts: async () => [],
      createDraft: async (body: Parameters<PlatformFoundryConfigService["createDraft"]>[0]) => {
        captured = {
          kind: body.kind,
          projectId: body.projectId,
          branchId: body.branchId,
          createdBy: body.createdBy,
          payload: body.payload as Record<string, unknown> | undefined,
          notes: body.notes
        };
        return {
          draft: {
            draftId: "metadata-backfill-draft-1",
            kind: "ontology",
            title: body.title ?? "Ontology metadata backfill",
            status: "draft",
            createdAt: "2026-08-02T00:00:00.000Z",
            updatedAt: "2026-08-02T00:00:00.000Z",
            createdBy: body.createdBy ?? "ontology-user",
            projectId: body.projectId,
            payload: body.payload as Record<string, unknown> ?? {},
            notes: body.notes ?? []
          }
        };
      }
    } as unknown as PlatformFoundryConfigService;

    await withOntologyApi(async ({ request }) => {
      const branchResponse = await request("/api/ontology/branches?projectId=project-one", {
        method: "POST",
        body: {
          projectId: "project-one",
          name: "feature/metadata-backfill",
          title: "Metadata backfill",
          fromBranchId: "main"
        }
      });
      assert.equal(branchResponse.status, 201, JSON.stringify(branchResponse.body));
      const branchId = String((branchResponse.body.branch as JsonObject).branchId);
      const branchQuery = `projectId=project-one&branchId=${encodeURIComponent(branchId)}`;
      const preview = await request(`/api/ontology/metadata-backfill?${branchQuery}`);
      assert.equal(preview.status, 200, JSON.stringify(preview.body));
      assert.equal(preview.body.kind, "ontology_metadata_backfill_preview");
      assert.equal(preview.body.publishable, true);
      assert.equal((preview.body.objectPlans as unknown[]).length, 1);
      assert.equal((preview.body.linkPlans as unknown[]).length, 1);

      const staged = await request(`/api/ontology/metadata-backfill?${branchQuery}`, {
        method: "POST",
        body: {
          objectTypeIds: ["Asset"],
          linkTypeIds: ["asset-self-link"]
        }
      });
      assert.equal(staged.status, 201, JSON.stringify(staged.body));
      assert.equal(staged.body.kind, "ontology_metadata_backfill_draft");
      assert.equal((staged.body.draft as JsonObject).draftId, "metadata-backfill-draft-1");
      assert.equal(captured?.kind, "ontology");
      assert.equal(captured?.projectId, "project-one");
      assert.equal(captured?.branchId, branchId);
      assert.equal(captured?.createdBy, "ontology-user");
      assert.equal((captured?.payload?.objectTypes as unknown[]).length, 1);
      assert.equal((captured?.payload?.links as unknown[]).length, 1);
      assert.ok(captured?.notes?.some((note) => note.includes("governed Foundry Config")));
    }, {
      auth: authService("ontology-user", ["ontology.edit"]),
      projects: projectService("owner", "ontology-user"),
      persistence: createMemoryPlatformPersistence(),
      foundryConfig,
      ontology: { registry: () => registry }
    });
  });


  it("limits ontology configuration diagnostics to platform admins", async () => {
    await withOntologyApi(async ({ request }) => {
      let response = await request("/api/ontology/config");
      assert.equal(response.status, 403);
      assert.equal(response.body.error, "ontology configuration requires platform admin permission");

      response = await request("/api/ontology/validation");
      assert.equal(response.status, 403);
      assert.equal(response.body.error, "ontology validation diagnostics require platform admin permission");
    }, { auth: authService("ontology-user") });

    await withOntologyApi(async ({ request }) => {
      const config = await request("/api/ontology/config");
      assert.equal(config.status, 200);
      assert.equal(config.body.version, "test");

      const validation = await request("/api/ontology/validation");
      assert.equal(validation.status, 200);
      assert.equal(validation.body.version, "test");
    }, { auth: authService("admin", ["platform.admin"]) });
  });

  it("previews a cross-resource Link Type edit at project scope", async () => {
    const registry = crossResourceLinkRegistry();
    const requestedScopes: Array<{ projectId?: string; scope?: string }> = [];
    const candidate = {
      ...registry.links[0],
      fromSide: {
        ...registry.links[0]!.fromSide,
        pluralDisplayName: "Source objects"
      }
    };
    await withOntologyApi(async ({ request }) => {
      const response = await request(
        "/api/ontology/links/cross-resource-link/change-impact?projectId=project-one&resourceId=link-resource&resourceType=ontology-object",
        {
          method: "POST",
          body: { links: [candidate] }
        }
      );
      assert.equal(response.status, 200, JSON.stringify(response.body));
      assert.equal(response.body.status, "ready");
      assert.deepEqual(
        (response.body.changes as Array<{ path?: string }>).map((change) => change.path),
        ["fromSide.pluralDisplayName"]
      );
    }, {
      auth: authService("ontology-user"),
      projects: projectService("owner", "ontology-user"),
      ontology: {
        registry: (scope) => {
          requestedScopes.push(scope ?? {});
          return scope?.projectId === "project-one" ? registry : {
            ...registry,
            objectTypes: [],
            links: []
          };
        }
      }
    });
    assert.deepEqual(requestedScopes, [{ projectId: "project-one", scope: "project" }]);
  });

  it("requires project access before reading scoped ontology overlays", async () => {
    await withOntologyApi(async ({ request }) => {
      const blocked = await request("/api/ontology?projectId=project-one");
      assert.equal(blocked.status, 403);
      assert.equal(blocked.body.error, "ontology project access is forbidden");

      const blockedObjectTypes = await request("/api/ontology/object-types?projectId=project-one");
      assert.equal(blockedObjectTypes.status, 403);
      assert.equal(blockedObjectTypes.body.error, "ontology project access is forbidden");
    }, {
      auth: authService("outsider_user"),
      projects: projectService("viewer", "member_user")
    });

    await withOntologyApi(async ({ request }) => {
      const allowed = await request("/api/ontology?projectId=project-one");
      assert.equal(allowed.status, 200);
      assert.equal(allowed.body.kind, "ontology_registry");
    }, {
      auth: authService("member_user"),
      projects: projectService("viewer", "member_user")
    });
  });
});

function recordingPersistence(
  persistence: PlatformPersistenceService,
  queries: Array<{ kind: "records" | "transactions"; query: JsonObject }>
): PlatformPersistenceService {
  return {
    ...persistence,
    listRecords: async (query: PlatformPersistenceRecordQuery) => {
      queries.push({ kind: "records", query: query as unknown as JsonObject });
      return persistence.listRecords(query);
    },
    listTransactions: async (query: PlatformPersistenceTransactionQuery) => {
      queries.push({ kind: "transactions", query: query as unknown as JsonObject });
      return persistence.listTransactions?.(query) ?? [];
    }
  };
}

async function withOntologyApi(
  run: (context: { request: (path: string, options?: { method?: string; body?: unknown }) => Promise<{ status: number; body: JsonObject }> }) => Promise<void>,
  options: PlatformAuthService | {
    auth?: PlatformAuthService;
    projects?: PlatformProjectService;
    persistence?: PlatformPersistenceService;
    foundryConfig?: PlatformFoundryConfigService;
    ontology?: PlatformOntologyService;
    actions?: PlatformActionService;
    logic?: PlatformLogicService;
    objects?: PlatformObjectService;
    actionBranches?: PlatformActionBranchService;
    namespace?: string;
  } = {}
): Promise<void> {
  const routeAuth = isOntologyApiOptions(options) ? options.auth : options;
  const routeProjects = isOntologyApiOptions(options) ? options.projects : undefined;
  const persistence = isOntologyApiOptions(options) ? options.persistence : undefined;
  const foundryConfig = isOntologyApiOptions(options) ? options.foundryConfig : undefined;
  const ontology = isOntologyApiOptions(options) ? options.ontology : undefined;
  const actions = isOntologyApiOptions(options) ? options.actions : undefined;
  const logic = isOntologyApiOptions(options) ? options.logic : undefined;
  const objects = isOntologyApiOptions(options) ? options.objects : undefined;
  const actionBranches = isOntologyApiOptions(options) ? options.actionBranches : undefined;
  const namespace = isOntologyApiOptions(options) ? options.namespace : undefined;
  const server = createServer((request, response) => {
    void (async () => {
      const handled = await handleOntologyRoutes(
        request,
        response,
        new URL(request.url ?? "/", "http://127.0.0.1"),
        { ontology: ontology ?? ontologyService(), actions, actionBranches, logic, objects, foundryConfig, auth: routeAuth, projects: routeProjects, persistence, namespace }
      );
      if (!handled) {
        response.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
        response.end(JSON.stringify({ error: "not found" }));
      }
    })().catch((error: unknown) => {
      response.writeHead(routeErrorStatus(error), { "Content-Type": "application/json; charset=utf-8" });
      response.end(JSON.stringify(routeErrorBody(error)));
    });
  });
  try {
    await listen(server);
    const { port } = server.address() as AddressInfo;
    await run({
      request: async (path, options = {}) => {
        const hasBody = options.body !== undefined;
        const response = await fetch(`http://127.0.0.1:${port}${path}`, {
          method: options.method ?? "GET",
          headers: hasBody ? { "Content-Type": "application/json" } : undefined,
          body: hasBody ? JSON.stringify(options.body) : undefined
        });
        return { status: response.status, body: await response.json() as JsonObject };
      }
    });
  } finally {
    await close(server);
  }
}

function isOntologyApiOptions(
  options: PlatformAuthService | {
    auth?: PlatformAuthService;
    projects?: PlatformProjectService;
    persistence?: PlatformPersistenceService;
    foundryConfig?: PlatformFoundryConfigService;
    ontology?: PlatformOntologyService;
    actions?: PlatformActionService;
    logic?: PlatformLogicService;
    objects?: PlatformObjectService;
    actionBranches?: PlatformActionBranchService;
    namespace?: string;
  }
): options is {
  auth?: PlatformAuthService;
  projects?: PlatformProjectService;
  persistence?: PlatformPersistenceService;
  foundryConfig?: PlatformFoundryConfigService;
  ontology?: PlatformOntologyService;
  actions?: PlatformActionService;
  logic?: PlatformLogicService;
  objects?: PlatformObjectService;
  actionBranches?: PlatformActionBranchService;
  namespace?: string;
} {
  return !("currentSession" in options);
}

function promotionRouteRegistry(): OntologyRegistryResponse {
  const registry = ontologyRegistry();
  registry.version = "registry-v1";
  registry.objectTypes[0]!.projectId = "project-one";
  registry.objectTypes[0]!.primaryKey = "asset_id";
  registry.objectTypes[0]!.displayField = "status";
  registry.objectTypes[0]!.dataSources = [];
  registry.dataSources = [{
    id: "source:asset",
    label: "Asset source",
    kind: "dataset",
    status: "ready",
    description: "Asset rows",
    evidence: [],
    projectId: "project-one"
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
    displayField: "status",
    fields: [
      { sourceField: "asset_id", targetPropertyId: "asset_id", nullable: false },
      { sourceField: "status", targetPropertyId: "status", nullable: false }
    ],
    evidence: [],
    projectId: "project-one"
  }];
  return registry;
}

function crossResourceLinkRegistry(): OntologyRegistryResponse {
  const registry = ontologyRegistry();
  registry.objectTypes = [
    {
      ...registry.objectTypes[0]!,
      id: "SourceObject",
      projectBinding: {
        projectId: "project-one",
        resourceId: "source-resource",
        resourceType: "ontology-object"
      }
    },
    {
      ...registry.objectTypes[0]!,
      id: "TargetObject",
      projectBinding: {
        projectId: "project-one",
        resourceId: "target-resource",
        resourceType: "ontology-object"
      }
    }
  ];
  registry.links = [{
    id: "cross-resource-link",
    label: "Cross resource link",
    description: "Connects object types owned by separate project resources.",
    from: "SourceObject",
    to: "TargetObject",
    fromSide: {
      objectTypeId: "SourceObject",
      displayName: "Source object",
      apiName: "sourceObject",
      visibility: "normal"
    },
    toSide: {
      objectTypeId: "TargetObject",
      displayName: "Target object",
      apiName: "targetObject",
      visibility: "normal"
    },
    joinMethod: "foreign_key",
    cardinality: "many_to_one",
    sourceProperty: "asset_id",
    targetProperty: "asset_id",
    dataSources: [],
    resolverTools: [],
    implemented: true,
    projectBinding: {
      projectId: "project-one",
      resourceId: "link-resource",
      resourceType: "ontology-object"
    }
  }];
  return registry;
}

async function ontologyProjectionPersistence(): Promise<PlatformPersistenceService> {
  const persistence = createMemoryPlatformPersistence();
  const generatedAt = "2026-06-06T00:00:00.000Z";
  const writeProjection = platformDatasetKernelWriteProjectionFromOntologyProjectionRebuild({
    generatedAt,
    snapshotId: "ontology-projection:route-snapshot",
    operations: [{
      draftId: "asset-draft",
      sourceKind: "foundry_config",
      title: "Asset",
      publishedVersion: "asset-v1",
      publishedAt: generatedAt,
      updatedAt: generatedAt,
      definitions: [{
        definitionType: "object_type",
        definitionId: "Asset",
        payload: { id: "Asset" }
      }]
    }]
  });
  await appendPlatformDatasetKernelProjectionTestEntry(persistence, writeProjection, {
    namespace: "foundry",
    organizationId: "org-ontology",
    spaceId: "space-ontology",
    createdAt: generatedAt
  });
  return persistence;
}

function ontologyService(): PlatformOntologyService {
  return {
    registry: () => ontologyRegistry()
  };
}

function ontologyRegistry(): OntologyRegistryResponse {
  return {
    ok: true,
    kind: "ontology_registry",
    generatedAt: "2026-06-06T00:00:00.000Z",
    version: "test",
    summary: {
      objectTypes: 0,
      links: 0,
      dataSources: 0,
      queryPatterns: 0
    },
    objectTypes: [{
      id: "Asset",
      label: "Asset",
      description: "Asset registry",
      category: "operations",
      primaryKey: "asset_id",
      displayField: "asset_id",
      dataSources: ["source.assets"],
      groups: ["operations"],
      interfaces: ["asset-resource"],
      properties: [
        { id: "asset_id", label: "Asset id", type: "string", required: true, sourceField: "asset_id" },
        {
          id: "status",
          label: "Status",
          type: "enum",
          enumValues: ["active", "retired"],
          sharedPropertyId: "status",
          valueTypeId: "value-type:asset-status"
        }
      ],
      tools: [],
      sampleCount: 1
    }],
    links: [],
    dataSources: [],
    queryPatterns: [],
    sharedProperties: [{
      id: "shared-property:status",
      label: "Status",
      description: "Shared lifecycle state.",
      type: "enum",
      objectTypeIds: ["Asset"],
      propertyIds: ["Asset.status"],
      requiredCount: 1,
      status: "ready"
    }],
    groups: [{
      id: "operations",
      label: "Operations",
      description: "Operations object types.",
      objectTypeIds: ["Asset"],
      status: "ready"
    }],
    interfaces: [{
      id: "asset-resource",
      label: "Asset resource",
      description: "Asset interface.",
      propertyIds: ["asset_id"],
      actionTypeIds: [],
      implementedBy: ["Asset"],
      status: "ready"
    }],
    valueTypes: [{
      id: "value-type:asset-status",
      label: "Asset status",
      description: "Asset status value type.",
      baseType: "enum",
      constraints: ["enum:active|retired"],
      usedByProperties: ["Asset.status"],
      status: "ready"
    }],
    ontologyCodeRepositories: [{
      id: "ontology-as-code:active-registry",
      label: "Active ontology registry",
      description: "Loaded ontology registry files.",
      repositoryId: "config/ontology",
      branch: "main",
      source: "foundry_config",
      filePaths: ["object-types/Asset.json"],
      status: "ready"
    }],
    configuration: {
      mode: "static",
      files: [],
      validation: {
        ok: true,
        issues: []
      }
    },
    governance: {
      configurable: false,
      graphDatabase: false,
      versionedDefinitions: false,
      approvalRequiredForChanges: true,
      notes: []
    },
    gaps: [],
    nextActions: []
  } as unknown as OntologyRegistryResponse;
}

function authService(
  userId: string,
  permissions: string[] = [],
  options: { organizationId?: string; defaultSpaceId?: string; groups?: string[] } = {}
): PlatformAuthService {
  const user = {
    userId,
    username: userId,
    displayName: userId,
    status: "active",
    organizationId: options.organizationId ?? TEST_ONTOLOGY_ROUTE_TENANT.organizationId,
    defaultSpaceId: options.defaultSpaceId ?? TEST_ONTOLOGY_ROUTE_TENANT.spaceId,
    roles: [],
    groups: options.groups ?? [],
    permissions,
    ...options,
    createdAt: "2026-06-06T00:00:00.000Z",
    updatedAt: "2026-06-06T00:00:00.000Z"
  } as const;
  return {
    currentSession: async () => ({
      ok: true,
      authenticated: true,
      user,
      session: {
        organizationId: user.organizationId,
        spaceId: user.defaultSpaceId,
        assurance: "multi_factor"
      },
      principal: {
        id: user.userId,
        displayName: user.displayName,
        roles: user.roles,
        groups: user.groups,
        permissions,
        source: "verified_session"
      }
    }),
    listProjectPrincipals: async () => ({
      ok: true,
      kind: "platform_project_principals",
      generatedAt: "2026-06-06T00:00:00.000Z",
      total: 1,
      items: [{
        principalId: "group-operators",
        principalType: "group",
        displayName: "Operators",
        status: "active"
      }],
      page: { limit: 100, nextCursor: null }}),
    resolveProjectPrincipal: async (principalId: string) => ({
      principalId,
      principalType: "group",
      displayName: principalId === "group-operators" ? "Operators" : principalId,
      status: "active"
    })
  } as unknown as PlatformAuthService;
}

function projectService(
  role: PlatformProjectRole,
  memberUserId: string,
  ontologyResourceAccess: PlatformProjectOntologyResourceAccessPolicy[] = []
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
        ? projectRecord(projectId, memberUserId, role, ontologyResourceAccess)
        : null
    }),
    getResource: async (projectId: string, resourceId: string) => ({
      ok: true,
      kind: "platform_project_resource",
      generatedAt: "2026-06-06T00:00:00.000Z",
      resource: {
        projectId,
        resourceId,
        resourceType: "ontology-object",
        name: resourceId,
        description: "Ontology test resource",
        status: "ready",
        placement: "project",
        referenceKind: "ontology",
        createdAt: "2026-06-06T00:00:00.000Z",
        createdBy: memberUserId,
        updatedAt: "2026-06-06T00:00:00.000Z",
        updatedBy: memberUserId,
        metadata: {}
      }
    }),
    createProject: unused,
    listProjectMembers: unused,
    updateProjectMember: unused,
    removeProjectMember: unused,
    listResourceTypes: unused,
    listResources: unused,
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
  ontologyResourceAccess: PlatformProjectOntologyResourceAccessPolicy[] = []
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
    ...(ontologyResourceAccess.length ? { ontologyResourceAccess } : {}),
    members: [{
      principalId: memberUserId,
      role,
      capabilities: ["ontology.edit", "ontology.review", "ontology.publish"],
      addedAt: "2026-06-06T00:00:00.000Z",
      addedBy: memberUserId
    }]
  };
}

function pipelineWorkspaceForRouteTest(): PipelineWorkspaceState {
  return {
    version: 1,
    projectBinding: { projectId: "project-one", resourceId: "pipeline-resource", resourceType: "data-pipeline" },
    layout: { nodes: [], edges: [], localDeploymentStatus: "succeeded" },
    localUploads: [],
    localTransforms: [],
    localJoins: [],
    localOutputs: [{
      id: "output-assets",
      sourceNodeId: "source-assets",
      targetName: "assets",
      createdAt: "2026-08-02T00:00:00.000Z",
      preview: { columns: [], rows: [] },
      ontologyOutput: { objectTypeName: "Asset", objectTypeId: "Asset" }
    }],
    deployment: {
      status: "succeeded",
      deployedAt: "2026-08-02T00:59:00.000Z",
      artifacts: [{
        targetId: "output-assets",
        nodeKind: "localOutput",
        datasetName: "assets",
        materializedAt: "2026-08-02T00:59:00.000Z",
        rowCount: 12,
        columns: [
          { key: "asset_id", label: "Asset id", type: "string" },
          { key: "status", label: "Status", type: "string" }
        ],
        rows: [],
        provenance: { provider: "test", sourceIds: [], syncIds: [], security: { markings: [] }, diagnostics: [] }
      }]
    }
  } as unknown as PipelineWorkspaceState;
}

function listen(server: Server): Promise<void> {
  return new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
}

function close(server: Server): Promise<void> {
  return new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}
