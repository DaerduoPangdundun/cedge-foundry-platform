import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import type {
  ActionTypeDefinition,
  ActionTypeId,
  ActionTypeRegistryResponse,
  ActionTypeValidationAuditRecord
} from "#shared/actions";
import type {
  PlatformActionValidationContext,
  PlatformActionService,
  PlatformControlPanelService,
  PlatformFoundryConfigService,
  PlatformModelStudioService,
  PlatformObjectService
} from "../core/runtime/platform_runtime_services.js";
import type { ModelStudioModelRecord, ModelStudioModelVersionRecord } from "#shared/models";
import type {
  ControlPanelApprovalCreateRequest,
  ControlPanelApprovalDecisionRequest,
  ControlPanelApprovalRecord
} from "#shared/control-panel";
import type { PlatformPersistenceService } from "../core/persistence/platform_persistence_service.js";
import { createMemoryPlatformPersistence } from "../core/persistence/platform_persistence_memory.js";
import type { PlatformAuthService } from "../platform/identity/platform_auth.js";
import {
  DeveloperApplicationError,
  type DeveloperApplicationService
} from "../platform/developer-applications/developer_application_service.js";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectOntologyResourceAccessPolicy,
  PlatformProjectRecord,
  PlatformProjectResourceRecord,
  PlatformProjectRole,
  PlatformProjectService
} from "../platform/projects/platform_project_contract.js";
import type {
  FoundryConfigDraftRecord,
  FoundryConfigWorkspaceResponse
} from "../platform/foundry-config/foundry_config_types.js";
import { routeErrorBody, routeErrorStatus } from "../http/route_helpers.js";
import { createScopedActionService } from "../actions/registry/service.js";
import { modelStudioVersionContractDigest } from "../platform/models/platform_model_studio_contract.js";
import { handleActionRoutes } from "./actions.js";
import type { ActionMediaService } from "../actions/attachments/action_media_service.js";
import type { PlatformActionScheduleService } from "../actions/execution/action_side_effect_dispatcher.js";
import type { PlatformActionTestRunService } from "../actions/test-run/action_test_run_service.js";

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

describe("action routes", () => {
  it("requires verified sessions before exposing action registry metadata", async () => {
    await withActionApi(actionService(actionRegistry([
      actionType("create_document")
    ])), async ({ request }) => {
      const response = await request("/api/action-types");
      assert.equal(response.status, 401);
      assert.equal(response.body.error, "authentication required");
    }, {
      auth: null
    });

    await withActionApi(actionService(actionRegistry([
      actionType("create_document")
    ])), async ({ request }) => {
      const response = await request("/api/action-types");
      assert.equal(response.status, 200, JSON.stringify(response.body));
      assert.equal((response.body.actionTypes as Array<{ id: string }>)[0]?.id, "create_document");
    });
  });

  it("exposes governed inline-edit eligibility in project scope", async () => {
    const definition = inlineEditActionType("update_order_name", "project-one");
    await withActionApi(actionService(actionRegistry([definition])), async ({ request }) => {
      const response = await request(
        "/api/action-types/update_order_name/inline-edit-eligibility?projectId=project-one"
      );

      assert.equal(response.status, 200, JSON.stringify(response.body));
      assert.equal(response.body.kind, "action_inline_edit_eligibility");
      const eligibility = response.body.eligibility as JsonObject;
      assert.equal(eligibility.eligible, true);
      assert.equal(eligibility.objectTypeId, "Order");
      assert.deepEqual(eligibility.editablePropertyIds, ["name"]);
    });
  });

  it("lists durable Test Run evidence only through the scoped Action route", async () => {
    const testRuns: PlatformActionTestRunService = {
      execute: async () => { throw new Error("not used"); },
      listEvidence: async (query) => [{
        testRunId: "test-run-one",
        actionTypeId: query.actionTypeId,
        actionTypeVersion: "7",
        definitionDigest: "definition-digest",
        externalCallDigest: "external-call-digest",
        currentPrincipalId: "route-user",
        projectId: query.projectId ?? "project-one",
        organizationId: query.organizationId,
        spaceId: query.spaceId,
        status: "completed",
        startedAt: "2026-08-23T00:00:00.000Z",
        completedAt: "2026-08-23T00:00:01.000Z",
        resultComputed: true,
        ontologyEditsApplied: false,
        externalCallsExecuted: true,
        postEffectsExecuted: false,
        blockers: [],
        warnings: []
      }]
    };
    await withActionApi(
      actionService(actionRegistry([actionType("update_order", "project-one")])),
      async ({ request }) => {
        const response = await request("/api/action-types/update_order/test-runs?projectId=project-one");
        assert.equal(response.status, 200, JSON.stringify(response.body));
        assert.equal(response.body.kind, "action_test_run_evidence_list");
        assert.equal((response.body.records as JsonObject[])[0]?.testRunId, "test-run-one");
      },
      { actionTestRuns: testRuns }
    );

    const savedDraft = actionTypeDraft("draft_update_order", "project-one", "resource-one", "validated");
    await withActionApi(
      actionService(actionRegistry([])),
      async ({ request }) => {
        const response = await request(
          `/api/action-types/draft_update_order/test-runs?projectId=project-one&resourceId=resource-one&resourceType=ontology-action&draftId=${savedDraft.draftId}`
        );
        assert.equal(response.status, 200, JSON.stringify(response.body));
      },
      { actionTestRuns: testRuns, foundryConfig: foundryConfigService([savedDraft]) }
    );
  });

  it("lists committed Media Set items only through verified project scope", async () => {
    const media = {
      async listCommitted(mediaSourceRid: string, projectId: string) {
        return [{
          kind: "media_reference",
          uploadId: "internal-upload",
          mediaId: "media-one",
          mediaSourceRid,
          fileName: "vessel.png",
          contentType: "image/png",
          sizeBytes: 128,
          sha256: "abc"
        }];
      }
    } as unknown as ActionMediaService;
    await withActionApi(
      actionService(actionRegistry([])),
      async ({ request }) => {
        const missingProject = await request(
          "/api/media-sets/ri.mio.main.media-set.vessels/items"
        );
        assert.equal(missingProject.status, 400);
        const response = await request(
          "/api/media-sets/ri.mio.main.media-set.vessels/items?projectId=project-one"
        );
        assert.equal(response.status, 200, JSON.stringify(response.body));
        assert.equal(response.body.kind, "media_set_items");
        const item = (response.body.items as JsonObject[])[0]!;
        assert.equal(item.mediaId, "media-one");
        assert.equal(item.uploadId, undefined);
      },
      {
        media,
        auth: authService("route-user", "route-user", [], [], [], true)
      }
    );
  });

  it("lists only the authenticated project schedule catalog used by Action authoring", async () => {
    const scopes: unknown[] = [];
    const schedules: PlatformActionScheduleService = {
      providerKind: "foundry_schedule",
      list: async (scope) => {
        scopes.push(scope);
        return [{
          source: "foundry_schedule",
          scheduleRid: "ri.scheduler.main.schedule.part",
          name: "Build part",
          projectId: scope.projectId,
          organizationId: scope.organizationId,
          spaceId: scope.spaceId,
          authorizedActorId: scope.actor,
          catalogRevision: "schedule-catalog-v1",
          scope: "project",
          parameters: [{ id: "part_number", required: true }]
        }];
      },
      get: async () => null,
      trigger: async () => {
        throw new Error("must not trigger while listing");
      }
    };
    await withActionApi(
      actionService(actionRegistry([])),
      async ({ request }) => {
        const missingProject = await request("/api/action-schedules");
        assert.equal(missingProject.status, 400);
        const response = await request("/api/action-schedules?scope=project&projectId=project-one");
        assert.equal(response.status, 200, JSON.stringify(response.body));
        assert.equal(response.body.kind, "action_schedule_catalog");
        assert.equal((response.body.schedules as JsonObject[])[0]?.scheduleRid, "ri.scheduler.main.schedule.part");
        assert.deepEqual(scopes, [{
          projectId: "project-one",
          organizationId: "test-organization",
          spaceId: "test-space",
          actor: "route-user"
        }]);
      },
      {
        schedules,
        auth: authService("route-user", "route-user", [], [], [], true)
      }
    );
  });

  it("adds published Foundry Config action overlays to the scoped action registry", async () => {
    const foundryConfig = foundryConfigService([
      actionTypeDraft("SupportRequest.create", "project-one", "resource-one", "published"),
      actionTypeDraft("SupportRequest.draftOnly", "project-one", "resource-one", "validated"),
      actionTypeDraft("SupportRequest.otherProject", "project-two", "resource-two", "published")
    ]);

    await withActionApi(actionService(actionRegistry([
      actionType("create_document")
    ])), async ({ request }) => {
      const scoped = await request("/api/action-types?projectId=project-one&resourceId=resource-one");
      assert.equal(scoped.status, 200, JSON.stringify(scoped.body));
      assert.deepEqual((scoped.body.actionTypes as Array<{ id: string }>).map((action) => action.id), [
        "create_document",
        "SupportRequest.create"
      ]);
      assert.equal((scoped.body.summary as { actionTypes?: number }).actionTypes, 2);

      const global = await request("/api/action-types");
      assert.equal(global.status, 200);
      assert.deepEqual((global.body.actionTypes as Array<{ id: string }>).map((action) => action.id), [
        "create_document"
      ]);

      const hiddenByResource = await request("/api/action-types/SupportRequest.create?projectId=project-one&resourceId=resource-two");
      assert.equal(hiddenByResource.status, 404);

      const detail = await request("/api/action-types/SupportRequest.create?projectId=project-one&resourceId=resource-one");
      assert.equal(detail.status, 200);
      const actionType = detail.body.actionType as { id?: string; projectBinding?: { projectId?: string; resourceId?: string } };
      assert.equal(actionType.id, "SupportRequest.create");
      assert.equal(actionType.projectBinding?.projectId, "project-one");
      assert.equal(actionType.projectBinding?.resourceId, "resource-one");

      const validation = await request("/api/action-types/registry-validation?projectId=project-one&resourceId=resource-one");
      assert.equal(validation.status, 200);
      assert.equal((validation.body.summary as { actionTypes?: number }).actionTypes, 2);
      assert.equal(validation.body.ok, true);
    }, { foundryConfig });
  });

  it("routes custom action type ids through project and resource scope", async () => {
    await withActionApi(actionService(actionRegistry([
      actionType("create_document"),
      actionType("SupportRequest.create", "project-one", "resource-one")
    ])), async ({ request }) => {
      const scoped = await request("/api/action-types?projectId=project-one&resourceId=resource-one");
      assert.equal(scoped.status, 200);
      assert.deepEqual((scoped.body.actionTypes as Array<{ id: string }>).map((action) => action.id), [
        "create_document",
        "SupportRequest.create"
      ]);

      const hiddenByResource = await request("/api/action-types/SupportRequest.create?projectId=project-one&resourceId=resource-two");
      assert.equal(hiddenByResource.status, 404);
      assert.equal(hiddenByResource.body.error, "action type not found in requested project scope");

      const detail = await request("/api/action-types/SupportRequest.create?projectId=project-one&resourceId=resource-one");
      assert.equal(detail.status, 200);
      assert.equal((detail.body.actionType as { id?: string }).id, "SupportRequest.create");
    });
  });

  it("scopes action type registry overlays by project while retaining global actions", async () => {
    await withActionApi(actionService(actionRegistry([
      actionType("create_document"),
      actionType("update_document", "project-one"),
      actionType("create_part", "project-one", "resource-one"),
      actionType("delete_part", "project-one", "resource-two"),
      actionType("delete_document", "project-two")
    ])), async ({ request }) => {
      const scoped = await request("/api/action-types?projectId=project-one");
      assert.equal(scoped.status, 200);
      assert.deepEqual((scoped.body.actionTypes as Array<{ id: string }>).map((action) => action.id), [
        "create_document",
        "update_document",
        "create_part",
        "delete_part"
      ]);
      assert.equal((scoped.body.summary as { actionTypes?: number }).actionTypes, 4);

      const resourceScoped = await request("/api/action-types?projectId=project-one&resourceId=resource-one");
      assert.equal(resourceScoped.status, 200);
      assert.deepEqual((resourceScoped.body.actionTypes as Array<{ id: string }>).map((action) => action.id), [
        "create_document",
        "update_document",
        "create_part"
      ]);
      assert.equal((resourceScoped.body.summary as { actionTypes?: number }).actionTypes, 3);

      const global = await request("/api/action-types");
      assert.equal(global.status, 200);
      assert.deepEqual((global.body.actionTypes as Array<{ id: string }>).map((action) => action.id), [
        "create_document"
      ]);
      assert.equal((global.body.summary as { actionTypes?: number }).actionTypes, 1);

      const all = await request("/api/action-types?scope=all");
      assert.equal(all.status, 403);
      assert.equal(all.body.error, "platform admin permission is required for full action registry scope");

      const scopedValidation = await request("/api/action-types/registry-validation?projectId=project-one");
      assert.equal(scopedValidation.status, 200);
      assert.equal((scopedValidation.body.summary as { actionTypes?: number }).actionTypes, 4);

      const resourceValidation = await request("/api/action-types/registry-validation?projectId=project-one&resourceId=resource-one");
      assert.equal(resourceValidation.status, 200);
      assert.equal((resourceValidation.body.summary as { actionTypes?: number }).actionTypes, 3);

      const hiddenDetail = await request("/api/action-types/delete_document?projectId=project-one");
      assert.equal(hiddenDetail.status, 404);
      assert.equal(hiddenDetail.body.error, "action type not found in requested project scope");

      const hiddenResourceDetail = await request("/api/action-types/delete_part?projectId=project-one&resourceId=resource-one");
      assert.equal(hiddenResourceDetail.status, 404);
      assert.equal(hiddenResourceDetail.body.error, "action type not found in requested project scope");

      const visibleResourceDetail = await request("/api/action-types/delete_part?projectId=project-one&resourceId=resource-two");
      assert.equal(visibleResourceDetail.status, 200);
      assert.equal((visibleResourceDetail.body.actionType as { id?: string }).id, "delete_part");

      const hiddenGlobalDetail = await request("/api/action-types/delete_document");
      assert.equal(hiddenGlobalDetail.status, 404);
      assert.equal(hiddenGlobalDetail.body.error, "action type not found in requested project scope");

      const allDetail = await request("/api/action-types/delete_document?scope=all");
      assert.equal(allDetail.status, 403);
      assert.equal(allDetail.body.error, "platform admin permission is required for full action registry scope");
    });
  });

  it("limits full action registry scope to platform admins", async () => {
    await withActionApi(actionService(actionRegistry([
      actionType("create_document"),
      actionType("delete_document", "project-one")
    ])), async ({ request }) => {
      const all = await request("/api/action-types?scope=all");
      assert.equal(all.status, 200);
      assert.equal((all.body.summary as { actionTypes?: number }).actionTypes, 2);

      const detail = await request("/api/action-types/delete_document?scope=all");
      assert.equal(detail.status, 200);
      assert.equal((detail.body.actionType as { id?: string }).id, "delete_document");
    }, {
      auth: authService("admin", "admin", ["admin"], ["platform.admin"])
    });
  });

  it("limits action validation audit reads to platform admins", async () => {
    const validation = actionValidationRecord();
    const service: PlatformActionService = {
      ...actionService(actionRegistry([actionType("create_document")])),
      listValidations: async () => [validation],
      getValidation: async () => validation
    };

    await withActionApi(service, async ({ request }) => {
      const list = await request("/api/action-validations");
      assert.equal(list.status, 403);
      assert.equal(list.body.error, "action validation audit access requires platform admin permission");

      const detail = await request(`/api/action-validations/${validation.validationId}`);
      assert.equal(detail.status, 403);
      assert.equal(detail.body.error, "action validation audit access requires platform admin permission");
    });

    await withActionApi(service, async ({ request }) => {
      const list = await request("/api/action-validations");
      assert.equal(list.status, 200);
      assert.equal((list.body.validations as Array<{ validationId?: string }>)[0]?.validationId, validation.validationId);

      const detail = await request(`/api/action-validations/${validation.validationId}`);
      assert.equal(detail.status, 200);
      assert.equal((detail.body.validation as { validationId?: string }).validationId, validation.validationId);
    }, {
      auth: authService("admin", "admin", ["admin"], ["platform.admin"])
    });
  });

  it("uses project access without a duplicate ontology execution role", async () => {
    let validationCalls = 0;
    const service: PlatformActionService = {
      ...actionService(actionRegistry([actionType("create_document", "project-one")])),
      validateRequest: async () => {
        validationCalls += 1;
        return {
          status: 200,
          body: { ok: true }
        } as unknown as Awaited<ReturnType<PlatformActionService["validateRequest"]>>;
      }
    };

    await withActionApi(service, async ({ request }) => {
      const visible = await request("/api/action-types?projectId=project-one");
      assert.equal((visible.body.actionTypes as unknown[]).length, 1);
      const allowed = await request("/api/action-types/create_document/validate?projectId=project-one", {
        method: "POST",
        body: {}
      });
      assert.equal(allowed.status, 200);
      assert.equal(validationCalls, 1);
    }, {
      auth: authService("viewer_user"),
      projects: projectService("viewer", "viewer_user"),
      persistence: createMemoryPlatformPersistence()
    });
  });

  it("conceals Action Types denied by project ontology resource ACLs", async () => {
    let validationCalls = 0;
    const service: PlatformActionService = {
      ...actionService(actionRegistry([
        actionType("visible_action", "project-one"),
        actionType("hidden_action", "project-one")
      ])),
      validateRequest: async () => {
        validationCalls += 1;
        return { status: 200, body: { ok: true } } as unknown as Awaited<ReturnType<PlatformActionService["validateRequest"]>>;
      }
    };
    const hiddenPolicy: PlatformProjectOntologyResourceAccessPolicy = {
      resourceKind: "action_type",
      resourceId: "hidden_action",
      inheritance: "restricted",
      grants: []
    };

    await withActionApi(service, async ({ request }) => {
      const registry = await request("/api/action-types?projectId=project-one");
      assert.deepEqual(
        (registry.body.actionTypes as Array<{ id: string }>).map((action) => action.id),
        ["visible_action"]
      );
      assert.equal((registry.body.summary as { actionTypes: number }).actionTypes, 1);

      const detail = await request("/api/action-types/hidden_action?projectId=project-one");
      assert.equal(detail.status, 404);
      const validation = await request("/api/action-types/hidden_action/validate?projectId=project-one", {
        method: "POST",
        body: {}
      });
      assert.equal(validation.status, 404);
      assert.equal(validationCalls, 0);
    }, {
      auth: authService("viewer_user"),
      projects: projectService("viewer", "viewer_user", [hiddenPolicy]),
      persistence: createMemoryPlatformPersistence()
    });
  });

  it("requires project access before reading scoped action overlays", async () => {
    let validationCalls = 0;
    const service: PlatformActionService = {
      ...actionService(actionRegistry([
        actionType("create_document"),
        actionType("project_document", "project-one")
      ])),
      validateRequest: async () => {
        validationCalls += 1;
        throw new Error("validation should not run without project access");
      }
    };

    await withActionApi(service, async ({ request }) => {
      const blocked = await request("/api/action-types?projectId=project-one");
      assert.equal(blocked.status, 403);
      assert.equal(blocked.body.error, "action registry project access is forbidden");

      const blockedDetail = await request("/api/action-types/project_document?projectId=project-one");
      assert.equal(blockedDetail.status, 403);
      assert.equal(blockedDetail.body.error, "action registry project access is forbidden");

      const blockedValidation = await request("/api/action-types/project_document/validate?projectId=project-one", {
        method: "POST",
        body: {}
      });
      assert.equal(blockedValidation.status, 403);
      assert.equal(blockedValidation.body.error, "action registry project access is forbidden");
      assert.equal(validationCalls, 0);
    }, {
      auth: authService("outsider_user"),
      projects: projectService("viewer", "member_user")
    });
  });

  it("uses the authenticated session principal for action validation", async () => {
    let capturedContext: PlatformActionValidationContext | undefined;
    const service: PlatformActionService = {
      ...actionService(actionRegistry([actionType("create_document")])),
      validateRequest: async (_actionTypeId, _request, context) => {
        capturedContext = context;
        return {
          status: 200,
          body: {
            ok: true,
            kind: "action_type_validation",
            generatedAt: "2026-06-05T00:00:00.000Z",
            actionType: actionType("create_document"),
            phase: "proposal",
            evidencePackages: [],
            checks: [],
            missingParameters: [],
            missingEvidence: [],
            blockedReasons: [],
            warnings: [],
            nextActions: [],
            targetPolicy: {
              requireSavedObjectSet: false,
              source: "explicit_env",
              realWritesEnabled: false,
              configuredValue: false,
              envFlag: "PLATFORM_REQUIRE_SAVED_OBJECT_SET_TARGETS"
            }
          }
        };
      }
    };

    await withActionApi(service, async ({ request }) => {
      const response = await request("/api/action-types/create_document/validate", {
        method: "POST",
        headers: {
          "X-Platform-Principal": "header-actor",
          "X-Platform-Roles": "admin"
        },
        body: {
          actor: {
            user: "body-actor",
            roles: ["admin"]
          }
        }
      });

      assert.equal(response.status, 200);
      assert.equal(capturedContext?.principal?.id, "session-operator");
      assert.deepEqual(capturedContext?.principal?.roles, ["operator"]);
      assert.equal(capturedContext?.principal?.source, "verified_session");
    }, {
      auth: authService("session-operator", "session-operator", ["operator"])
    });
  });

  it("returns a project-scoped read-only preflight for the governed PortCall assessment action", async () => {
    let objectReadAccess: Parameters<PlatformObjectService["get"]>[2];
    const queriedObjectTypeIds: string[] = [];
    const objects = {
      query: async (query: { objectTypeId: string }) => {
        queriedObjectTypeIds.push(query.objectTypeId);
        return {
          ok: true as const,
          kind: "object_query" as const,
          generatedAt: "2026-07-22T00:10:00.000Z",
          objectTypeId: query.objectTypeId,
          total: query.objectTypeId === "PortCall" ? 1 : 0,
          items: query.objectTypeId === "PortCall" ? [portCallObject()] : [], page: { limit: 100, nextCursor: null }
        };
      },
      get: async (_objectTypeId: string, _objectId: string, access: Parameters<PlatformObjectService["get"]>[2]) => {
        objectReadAccess = access;
        return {
          objectTypeId: "PortCall",
          objectId: "port-call-one",
          displayName: "TENAGA BARU I",
          updatedAt: "2026-07-22T00:10:00.000Z",
          source: {
            sourceSystem: "oceans-x",
            dataSourceId: "oceans-x-arrivals",
            recordId: "arrival-one",
            providerId: "provider-oceans-x"
          },
          properties: {
            portCallId: "port-call-one",
            vesselId: "vessel-one",
            vesselName: "TENAGA BARU I",
            portId: "SGSIN",
            ata: "2026-07-21T23:59:00+08:00",
            status: "arrived",
            originLocationId: "SEAE",
            destinationLocationId: "WJFP",
            readinessStatus: "unknown",
            lastUpdatedAt: "2026-07-22T00:10:00.000Z",
            dataClass: "licensed",
            sourceId: "oceans-x-arrivals"
          }
        };
      }
    } as unknown as PlatformObjectService;

    await withActionApi(actionService(actionRegistry([portCallPreflightAction()])), async ({ request }) => {
      const response = await request(
        "/api/action-types/sg.maritime.request_port_call_readiness_assessment/preflight"
        + "?projectId=project-one&resourceId=sg-maritime-actions"
        + "&objectTypeId=PortCall&objectId=port-call-one"
      );

      assert.equal(response.status, 200, JSON.stringify(response.body));
      assert.equal(response.body.kind, "action_type_preflight");
      assert.equal(response.body.status, "blocked");
      assert.equal((response.body.target as { objectId?: string }).objectId, "port-call-one");
      assert.equal((response.body.requestContract as { readOnly?: boolean }).readOnly, true);
      assert.equal((response.body.requestContract as { executable?: boolean }).executable, false);
      assert.equal(objectReadAccess?.projectId, "project-one");
      assert.equal(objectReadAccess?.resourceId, undefined);
      assert.equal(objectReadAccess?.scope, "project");
      assert.deepEqual([...queriedObjectTypeIds].sort(), ["PortCall", "PortCallReadinessLabel"]);
    }, {
      auth: authService("operator-one", "operator-one", ["maritime_operator"], [], ["maritime-operators"]),
      objects,
      projects: projectService("viewer", "operator-one")
    });
  });

  it("verifies a configured preflight model through the project Model Studio registry", async () => {
    const model = governedReadinessModel();
    const version = model.versions[0]!;
    const action = {
      ...portCallPreflightAction(),
      modelBinding: {
        modelId: model.modelId,
        modelVersion: version.versionId,
        contractDigest: version.contractDigest!
      }
    };
    let modelWorkspaceProjectId: string | undefined;
    const modelStudio = {
      workspace: async (filters?: { projectId?: string }) => {
        modelWorkspaceProjectId = filters?.projectId;
        return {
          ok: true as const,
          kind: "model_studio_workspace" as const,
          generatedAt: "2026-07-22T00:00:00.000Z",
          runtime: {
            status: "configured" as const,
            isolation: "external_worker" as const,
            executionMode: "training_worker" as const,
            trainingExecutionSupported: true,
            defaultFrameworks: ["custom" as const],
            artifactRoot: "model-artifacts://",
            diagnostics: []
          },
          summary: { models: 1, publishedModels: 1, trainingJobs: 0, runningJobs: 0, failedJobs: 0 },
          models: [model],
          trainingJobs: [],
          nextActions: []
        };
      }
    } as unknown as PlatformModelStudioService;
    const objects = {
      query: async () => ({
        ok: true as const,
        kind: "object_query" as const,
        generatedAt: "2026-07-22T00:10:00.000Z",
        objectTypeId: "PortCall",
        total: 1,
        items: [portCallObject()], page: { limit: 100, nextCursor: null }
      }),
      get: async () => portCallObject()
    } as unknown as PlatformObjectService;

    await withActionApi(actionService(actionRegistry([action])), async ({ request }) => {
      const response = await request(
        "/api/action-types/sg.maritime.request_port_call_readiness_assessment/preflight"
        + "?projectId=project-one&resourceId=sg-maritime-actions"
        + "&objectTypeId=PortCall&objectId=port-call-one"
      );

      assert.equal(response.status, 200, JSON.stringify(response.body));
      assert.equal(modelWorkspaceProjectId, "project-one");
      assert.equal((response.body.model as { bound?: boolean }).bound, true);
      assert.equal((response.body.model as { registryStatus?: string }).registryStatus, "verified");
    }, {
      auth: authService("operator-one", "operator-one", ["maritime_operator"], [], ["maritime-operators"]),
      objects,
      modelStudio,
      projects: projectService("viewer", "operator-one")
    });
  });

  it("creates one immutable training-label approval and projects it only after independent review", async () => {
    const action = {
      ...portCallPreflightAction(),
      authorization: {
        allowedGroups: ["maritime-operators"],
        approvalGroups: ["maritime-approvers"]
      }
    };
    let approval: ControlPanelApprovalRecord | undefined;
    let controlPanel: PlatformControlPanelService;
    controlPanel = {
      forTenant: () => controlPanel,
      approvals: async () => ({
        ok: true as const,
        kind: "control_panel_approvals" as const,
        generatedAt: "2026-07-22T10:00:00.000Z",
        items: approval ? [approval] : [],
        summary: {
          total: approval ? 1 : 0,
          byStatus: {
            pending: approval?.status === "pending" ? 1 : 0,
            approved: approval?.status === "approved" ? 1 : 0,
            rejected: 0
          }
        },
        page: { limit: 500, nextCursor: null }
      }),
      createApproval: async (request: ControlPanelApprovalCreateRequest) => {
        approval = {
          approvalId: "approval-label-one",
          kind: "control_panel_approval",
          moduleId: request.moduleId,
          title: request.title,
          status: "pending",
          createdAt: "2026-07-22T10:00:00.000Z",
          updatedAt: "2026-07-22T10:00:00.000Z",
          requestedAt: "2026-07-22T10:00:00.000Z",
          requestedBy: request.requestedBy,
          requestedByPrincipalId: request.requestedByPrincipalId,
          payload: request.payload
        };
        return {
          ok: true as const,
          kind: "control_panel_approval" as const,
          generatedAt: "2026-07-22T10:00:00.000Z",
          approval
        };
      }
    } as unknown as PlatformControlPanelService;
    const objects = {
      get: async () => portCallObject(),
      query: async (query: { objectTypeId: string }) => ({
        ok: true as const,
        kind: "object_query" as const,
        generatedAt: "2026-07-22T10:00:00.000Z",
        objectTypeId: query.objectTypeId,
        total: query.objectTypeId === "PortCall" ? 1 : 0,
        items: query.objectTypeId === "PortCall" ? [portCallObject()] : [], page: { limit: 100, nextCursor: null }
      })
    } as unknown as PlatformObjectService;

    await withActionApi(actionService(actionRegistry([action])), async ({ request }) => {
      const path = "/api/action-types/sg.maritime.request_port_call_readiness_assessment/training-label-approvals"
        + "?projectId=project-one&resourceId=sg-maritime-actions"
        + "&objectTypeId=PortCall&objectId=port-call-one";
      const created = await request(path, { method: "POST", body: { labelValue: "ready" } });
      assert.equal(created.status, 201, JSON.stringify(created.body));
      assert.equal((created.body.approval as JsonObject).status, "pending");
      assert.match(String(((created.body.approval as JsonObject).payload as JsonObject).idempotencyKey), /^action-training-label:/);

      const duplicate = await request(path, { method: "POST", body: { labelValue: "ready" } });
      assert.equal(duplicate.status, 200);
      assert.equal((duplicate.body.approval as JsonObject).approvalId, "approval-label-one");

      approval = {
        ...approval!,
        status: "approved",
        updatedAt: "2026-07-22T10:05:00.000Z",
        reviewedAt: "2026-07-22T10:05:00.000Z",
        reviewedBy: "independent-reviewer",
        reviewedByPrincipalId: "independent-reviewer",
        reviewedByGroups: ["maritime-approvers"]
      };
      const preflight = await request(
        "/api/action-types/sg.maritime.request_port_call_readiness_assessment/preflight"
        + "?projectId=project-one&resourceId=sg-maritime-actions"
        + "&objectTypeId=PortCall&objectId=port-call-one"
      );
      assert.equal(preflight.status, 200, JSON.stringify(preflight.body));
      const readiness = ((preflight.body.model as JsonObject).trainingReadiness as JsonObject);
      assert.equal(readiness.labelRecords, 1);
      assert.equal(readiness.validLabelRecords, 1);
      assert.deepEqual(readiness.labelValues, { ready: 1 });
    }, {
      auth: authService("operator-one", "operator-one", ["maritime_operator"], [], ["maritime-operators"]),
      objects,
      controlPanel,
      projects: projectService("owner", "operator-one")
    });
  });

  it("requires an approval-group reviewer and revalidates the source snapshot before label approval", async () => {
    const action = {
      ...portCallPreflightAction(),
      authorization: {
        allowedGroups: ["maritime-operators", "maritime-approvers"],
        approvalGroups: ["maritime-approvers"]
      }
    };
    let approval: ControlPanelApprovalRecord | undefined;
    let currentTarget = portCallObject();
    let controlPanel: PlatformControlPanelService;
    controlPanel = {
      forTenant: () => controlPanel,
      approvals: async () => ({
        ok: true as const,
        kind: "control_panel_approvals" as const,
        generatedAt: "2026-07-22T10:00:00.000Z",
        items: approval ? [approval] : [],
        summary: { total: approval ? 1 : 0, byStatus: { pending: approval?.status === "pending" ? 1 : 0, approved: 0, rejected: 0 } },
        page: { limit: 500, nextCursor: null }
      }),
      getApproval: async () => approval!,
      createApproval: async (request: ControlPanelApprovalCreateRequest) => {
        approval = {
          approvalId: "approval-label-cas",
          kind: "control_panel_approval",
          moduleId: request.moduleId,
          title: request.title,
          status: "pending",
          createdAt: "2026-07-22T10:00:00.000Z",
          updatedAt: "2026-07-22T10:00:00.000Z",
          requestedAt: "2026-07-22T10:00:00.000Z",
          requestedBy: request.requestedBy,
          requestedByPrincipalId: request.requestedByPrincipalId,
          payload: request.payload
        };
        return { ok: true as const, kind: "control_panel_approval" as const, generatedAt: approval.updatedAt, approval };
      },
      decideApproval: async (
        _approvalId: string,
        decision: "approved" | "rejected",
        request: ControlPanelApprovalDecisionRequest
      ) => {
        approval = {
          ...approval!,
          status: decision,
          updatedAt: "2026-07-22T10:05:00.000Z",
          reviewedAt: "2026-07-22T10:05:00.000Z",
          reviewedBy: request.actor,
          reviewedByPrincipalId: request.actorPrincipalId,
          reviewedByRoles: request.actorRoles,
          reviewedByGroups: request.actorGroups
        };
        return { ok: true as const, kind: "control_panel_approval" as const, generatedAt: approval.updatedAt, approval };
      }
    } as unknown as PlatformControlPanelService;
    const objects = {
      get: async () => currentTarget,
      query: async () => ({
        ok: true as const,
        kind: "object_query" as const,
        generatedAt: "2026-07-22T10:00:00.000Z",
        objectTypeId: "PortCall",
        total: 1,
        items: [currentTarget], page: { limit: 100, nextCursor: null }
      })
    } as unknown as PlatformObjectService;
    const createPath = "/api/action-types/sg.maritime.request_port_call_readiness_assessment/training-label-approvals"
      + "?projectId=project-one&resourceId=sg-maritime-actions&objectTypeId=PortCall&objectId=port-call-one";
    await withActionApi(actionService(actionRegistry([action])), async ({ request }) => {
      assert.equal((await request(createPath, { method: "POST", body: { labelValue: "ready" } })).status, 201);
    }, {
      auth: authService("operator-one", "operator-one", ["maritime_operator"], [], ["maritime-operators"]),
      objects,
      controlPanel,
      projects: projectService("owner", "operator-one")
    });

    const decidePath = "/api/action-types/sg.maritime.request_port_call_readiness_assessment"
      + "/training-label-approvals/approval-label-cas/approve?projectId=project-one&resourceId=sg-maritime-actions";
    await withActionApi(actionService(actionRegistry([action])), async ({ request }) => {
      assert.equal((await request(decidePath, { method: "POST", body: {} })).status, 403);
    }, {
      auth: authService("reviewer-without-group", "reviewer-without-group", ["maritime_operator"], [], ["maritime-operators"]),
      objects,
      controlPanel,
      projects: projectService("owner", "reviewer-without-group")
    });

    currentTarget = { ...currentTarget, updatedAt: "2026-07-22T11:00:00.000Z" };
    await withActionApi(actionService(actionRegistry([action])), async ({ request }) => {
      assert.equal((await request(decidePath, { method: "POST", body: {} })).status, 409);
      currentTarget = portCallObject();
      const approved = await request(decidePath, { method: "POST", body: {} });
      assert.equal(approved.status, 200, JSON.stringify(approved.body));
      assert.deepEqual((approved.body.approval as JsonObject).reviewedByGroups, ["maritime-approvers"]);
    }, {
      auth: authService("independent-reviewer", "independent-reviewer", ["maritime_approver"], [], ["maritime-approvers"]),
      objects,
      controlPanel,
      projects: projectService("owner", "independent-reviewer")
    });
  });

  it("applies application manifest restrictions before Action validation", async () => {
    let validationCalls = 0;
    let restrictedActionId: string | undefined;
    const service: PlatformActionService = {
      ...actionService(actionRegistry([actionType("create_document", "project-one")])),
      validateRequest: async () => {
        validationCalls += 1;
        throw new Error("validation must not run for an excluded application Action");
      }
    };
    const authorizeToken: DeveloperApplicationService["authorizeToken"] = async (_token, requirement) => {
      restrictedActionId = requirement.resources?.[0]?.id;
      throw new DeveloperApplicationError("application token resource is not allowed", 403, "APPLICATION_RESOURCE_FORBIDDEN");
    };
    await withActionApi(service, async ({ request }) => {
      const response = await request("/api/action-types/create_document/validate?projectId=project-one", {
        method: "POST",
        headers: { "X-Foundry-Application-Token": "fat1.restricted.signature" },
        body: {}
      });
      assert.equal(response.status, 403);
      assert.equal(response.body.code, "APPLICATION_RESOURCE_FORBIDDEN");
      assert.equal(restrictedActionId, "create_document");
      assert.equal(validationCalls, 0);
    }, {
      developerApplications: { authorizeToken } as unknown as DeveloperApplicationService
    });
  });
});

function actionService(registry: ActionTypeRegistryResponse): PlatformActionService {
  return createScopedActionService({
    registry: () => registry,
    validateRegistry: (registryOverride: ActionTypeRegistryResponse = registry) => ({
      ok: true,
      generatedAt: "2026-05-31T00:00:00.000Z",
      summary: { actionTypes: registryOverride.actionTypes.length, errors: 0, warnings: 0 },
      issues: []
    }),
    get: (actionTypeId) => registry.actionTypes.find((action) => action.id === actionTypeId) ?? registry.actionTypes[0]!,
    listValidations: async () => [],
    getValidation: async () => {
      throw new Error("not used");
    },
    validate: async () => {
      throw new Error("not used");
    }
  });
}

function foundryConfigService(drafts: FoundryConfigDraftRecord[]): PlatformFoundryConfigService {
  const service: PlatformFoundryConfigService = {
    forTenant: () => service,
    workspace: async () => foundryConfigWorkspace(drafts),
    listDrafts: async (options) => drafts.filter((draft) =>
      (!options.status || draft.status === options.status) &&
      (!options.kind || draft.kind === options.kind) &&
      (!options.projectId || draft.projectId === options.projectId) &&
      (!options.resourceId || draft.resourceId === options.resourceId) &&
      (!options.resourceType || draft.resourceType === options.resourceType)
    ),
    listPublishedDrafts: async (options) => drafts.filter((draft) =>
      draft.status === "published" &&
      (!options.kind || draft.kind === options.kind) &&
      (!options.projectId || draft.projectId === options.projectId) &&
      (!options.resourceId || draft.resourceId === options.resourceId) &&
      (!options.resourceType || draft.resourceType === options.resourceType)
    ).slice(0, options.limit),
    createDraft: async () => { throw new Error("not used"); },
    createObjectTypeDraft: async () => { throw new Error("not used"); },
    previewObjectTypeDeleteDraft: async () => { throw new Error("not used"); },
    createObjectTypeDeleteDraft: async () => { throw new Error("not used"); },
    previewObjectTypesDeleteDraft: async () => { throw new Error("not used"); },
    createObjectTypesDeleteDraft: async () => { throw new Error("not used"); },
    previewOntologyResourcesDeleteDraft: async () => { throw new Error("not used"); },
    createOntologyResourcesDeleteDraft: async () => { throw new Error("not used"); },
    getDraft: async (draftId, filters) => {
      const draft = drafts.find((item) =>
        item.draftId === draftId
        && (!filters?.projectId || item.projectId === filters.projectId)
        && (!filters?.resourceId || item.resourceId === filters.resourceId)
        && (!filters?.resourceType || item.resourceType === filters.resourceType)
      );
      if (!draft) throw new Error("draft not found");
      return draft;
    },
    listOntologyWorkingStates: async () => { throw new Error("not used"); },
    getOntologyWorkingState: async () => { throw new Error("not used"); },
    getOntologyWorkingStateHistory: async () => { throw new Error("not used"); },
    rebaseOntologyWorkingState: async () => { throw new Error("not used"); },
    resolveOntologyWorkingStateConflicts: async () => { throw new Error("not used"); },
    saveOntologySchemaMigrationPlan: async () => { throw new Error("not used"); },
    reviewOntologyWorkingStateResource: async () => { throw new Error("not used"); },
    validateDraft: async () => { throw new Error("not used"); },
    requestReview: async () => { throw new Error("not used"); },
    publishDraft: async () => { throw new Error("not used"); },
    rejectDraft: async () => { throw new Error("not used"); },
    exportOntologyOverlays: async () => { throw new Error("not used"); },
    rebuildOntologyProjections: async () => { throw new Error("not used"); },
    previewOntologyOverlayImport: async () => { throw new Error("not used"); },
    approveOntologyOverlayImport: async () => { throw new Error("not used"); },
    listOntologyOverlayApprovals: async () => { throw new Error("not used"); },
    importOntologyOverlays: async () => { throw new Error("not used"); }
  };
  return service;
}

function foundryConfigWorkspace(drafts: FoundryConfigDraftRecord[]): FoundryConfigWorkspaceResponse {
  return {
    ok: true,
    kind: "foundry_config_workspace",
    generatedAt: "2026-06-03T00:00:00.000Z",
    root: "test",
    summary: {
      total: drafts.length,
      draft: drafts.filter((draft) => draft.status === "draft").length,
      validated: drafts.filter((draft) => draft.status === "validated").length,
      in_review: drafts.filter((draft) => draft.status === "in_review").length,
      published: drafts.filter((draft) => draft.status === "published").length,
      rejected: drafts.filter((draft) => draft.status === "rejected").length
    },
    drafts,
    capabilities: [],
    nextActions: []
  };
}

function actionTypeDraft(
  id: string,
  projectId: string,
  resourceId: string,
  status: FoundryConfigDraftRecord["status"]
): FoundryConfigDraftRecord {
  return {
    draftId: `${id.replace(/[^a-zA-Z0-9]+/g, "-")}-${status}`,
    kind: "action_type",
    title: id,
    status,
    createdAt: "2026-06-03T00:00:00.000Z",
    updatedAt: "2026-06-03T00:00:00.000Z",
    createdBy: "test",
    projectId,
    resourceId,
    resourceType: "ontology-action",
    projectBinding: {
      projectId,
      resourceId,
      resourceType: "ontology-action"
    },
    payload: {
      id,
      title: id,
      operation: "function",
      objectTypes: ["SupportRequest"],
      ontology: {
        primaryObjectType: "SupportRequest",
        affectedObjectTypes: ["SupportRequest"],
        effectObjectTypes: []
      },
      riskLevel: "medium",
      executionMode: "proposal_only",
      parameters: []
    },
    notes: [],
    ...(status === "published"
      ? {
          publishedAt: "2026-06-03T00:00:00.000Z",
          publishedBy: "test",
          publishedVersion: "foundry-config-test"
        }
      : {})
  };
}

function actionRegistry(actionTypes: ActionTypeDefinition[]): ActionTypeRegistryResponse {
  return {
    ok: true,
    kind: "action_type_registry",
    generatedAt: "2026-05-31T00:00:00.000Z",
    version: "test",
    summary: {
      actionTypes: actionTypes.length,
      executorV0Supported: actionTypes.length,
      blocked: 0,
      approvalRequired: 0,
      roleProtected: 0,
      markingProtected: 0
    },
    actionTypes,
    configuration: {
      configured: false,
      root: "",
      mode: "configuration_required",
      files: [],
      validation: { ok: true, errors: [], warnings: [] }
    },
    governance: {
      configurable: false,
      versionedDefinitions: false,
      approvalRequiredForChanges: false,
      roleBasedAuthorization: false,
      markingBasedAuthorization: false,
      notes: []
    },
    gaps: [],
    nextActions: []
  };
}

function actionValidationRecord(): ActionTypeValidationAuditRecord {
  return {
    validationId: "validation-one",
    createdAt: "2026-06-06T00:00:00.000Z",
    mode: "action_type_validation_audit",
    actionTypeId: "create_document",
    actionTypeVersion: "1.0.0",
    phase: "proposal",
    ok: true,
    objectMarkings: [],
    evidenceRefs: [],
    evidencePackageRefs: [],
    evidencePackages: [],
    missingParameters: [],
    missingEvidence: [],
    blockedReasons: [],
    warnings: [],
    checks: []
  };
}

function actionType(id: ActionTypeId, projectId?: string, resourceId?: string): ActionTypeDefinition {
  return {
    id,
    version: "1",
    title: id,
    description: id,
    operation: id,
    objectTypes: ["Order"],
    ontology: {
      primaryObjectType: "Order",
      affectedObjectTypes: ["Order"],
      effectObjectTypes: []
    },
    riskLevel: "low",
    executionMode: "executor_v0",
    approvalRequired: false,
    realWriteEnvironmentFlag: "TEST_WRITE_ENABLED",
    parameters: [],
    validationRules: [],
    effects: [],
    requiredToolboxes: [],
    executor: { name: "test", supported: true, notes: [] },
    guardrails: [],
    ...(projectId
      ? {
          projectBinding: {
            projectId,
            ...(resourceId ? { resourceId, resourceType: "ontology-action" } : {})
          }
        }
      : {})
  };
}

function inlineEditActionType(id: ActionTypeId, projectId: string): ActionTypeDefinition {
  return {
    ...actionType(id, projectId),
    parameters: [{
      id: "order",
      label: "Order",
      type: "object_ref",
      objectType: "Order",
      required: false,
      defaultValue: { kind: "current_object" }
    }, {
      id: "name",
      label: "Name",
      type: "string",
      required: false,
      defaultValue: {
        kind: "object_property",
        objectParameterId: "order",
        propertyId: "name"
      }
    }],
    effects: [{
      id: "update-order",
      kind: "update",
      target: "Order",
      targetObjectTypeId: "Order",
      objectParameterId: "order",
      description: "Update order",
      propertyMappings: [{
        propertyId: "name",
        value: { source: "parameter", parameterId: "name" }
      }]
    }]
  };
}

function portCallPreflightAction(): ActionTypeDefinition {
  return {
    ...actionType("sg.maritime.request_port_call_readiness_assessment", "project-one", "sg-maritime-actions"),
    version: "1.0.0",
    title: "申请到港就绪度评估",
    projectBinding: {
      projectId: "project-one",
      resourceId: "sg-maritime-actions",
      resourceType: "action-type"
    },
    objectTypes: ["PortCall", "ActionProposal", "AuditEvent"],
    ontology: {
      primaryObjectType: "PortCall",
      affectedObjectTypes: ["PortCall", "ActionProposal", "AuditEvent"],
      effectObjectTypes: ["ActionProposal", "AuditEvent"]
    },
    riskLevel: "medium",
    executionMode: "proposal_only",
    approvalRequired: true,
    parameters: [
      { id: "portCall", label: "Port call", type: "object_ref", required: true, objectType: "PortCall" },
      { id: "assessmentReason", label: "Reason", type: "enum", required: true },
      { id: "rationale", label: "Rationale", type: "string", required: true }
    ],
    preflight: portCallPreflightDefinition(),
    authorization: {
      allowedGroups: ["maritime-operators", "maritime-approvers"],
      approvalGroups: ["maritime-approvers"],
      requiredActorMarkings: ["project:singapore-maritime"]
    },
    executor: { name: "foundry_config", supported: false, notes: [] }
  };
}

function portCallPreflightDefinition(): NonNullable<ActionTypeDefinition["preflight"]> {
  return {
    id: "singapore_port_call_readiness_assessment_v1",
    version: "1.0.0",
    objectParameterId: "portCall",
    evidencePropertyIds: [
      "portCallId", "vesselId", "vesselName", "portId", "ata", "status",
      "originLocationId", "destinationLocationId", "readinessStatus", "lastUpdatedAt", "dataClass", "sourceId"
    ],
    evidenceRules: [
      { id: "licensed_source", propertyId: "dataClass", allowedValues: ["licensed"], readyMessage: "Licensed.", blockedMessage: "Not licensed." },
      {
        id: "unknown_baseline",
        propertyId: "readinessStatus",
        allowedValues: ["unknown"],
        emptyPropertyIds: ["readinessScore", "predictedWaitMinutes", "openConflictCount", "riskLevel", "evaluatedAt"],
        readyMessage: "Unknown baseline.",
        blockedMessage: "Baseline changed."
      }
    ],
    model: {
      required: true,
      resultObjectTypeId: "PortCallReadinessAssessment",
      training: {
        labelObjectTypeId: "PortCallReadinessLabel",
        labelPropertyId: "readinessStatus",
        labelContractVersion: "port_call_readiness_label@1.0.0",
        allowedLabelValues: ["ready", "at_risk", "not_ready"],
        labelIdPropertyId: "labelId",
        sourceObjectIdPropertyId: "sourceObjectId",
        contractVersionPropertyId: "contractVersion",
        workflowStatusPropertyId: "workflowStatus",
        approvedWorkflowStatus: "approved",
        proposerPropertyId: "proposedByPrincipalId",
        reviewerPropertyId: "reviewedByPrincipalId",
        evidenceDigestPropertyId: "evidenceSnapshotDigest",
        evidenceSnapshotPropertyId: "evidenceSnapshot",
        sourceObjectUpdatedAtPropertyId: "sourceObjectUpdatedAt",
        reviewedAtPropertyId: "reviewedAt",
        minimumLabeledRecords: 2,
        minimumDistinctLabelValues: 2
      }
    }
  };
}

function portCallObject() {
  return {
    objectTypeId: "PortCall",
    objectId: "port-call-one",
    displayName: "TENAGA BARU I",
    updatedAt: "2026-07-22T00:10:00.000Z",
    source: {
      sourceSystem: "oceans-x",
      dataSourceId: "oceans-x-arrivals",
      recordId: "arrival-one",
      providerId: "provider-oceans-x"
    },
    properties: {
      portCallId: "port-call-one",
      vesselId: "vessel-one",
      vesselName: "TENAGA BARU I",
      portId: "SGSIN",
      ata: "2026-07-21T23:59:00+08:00",
      status: "arrived",
      originLocationId: "SEAE",
      destinationLocationId: "WJFP",
      readinessStatus: "unknown",
      lastUpdatedAt: "2026-07-22T00:10:00.000Z",
      dataClass: "licensed",
      sourceId: "oceans-x-arrivals"
    }
  };
}

function governedReadinessModel(): ModelStudioModelRecord {
  const version: ModelStudioModelVersionRecord = {
    versionId: "2026.07.22-rc1",
    modelId: "sg-port-call-readiness-model",
    status: "published",
    framework: "custom",
    createdAt: "2026-07-22T00:00:00.000Z",
    createdBy: "model-governance",
    artifactUri: "model-artifacts://sg-port-call-readiness-model/2026.07.22-rc1",
    adapter: { kind: "python", entrypoint: "model/predict.py" },
    inputSchema: [{ id: "portCallId", label: "Port call ID", type: "string", required: true }],
    outputSchema: [{ id: "readinessScore", label: "Readiness score", type: "double", required: true }],
    metrics: [],
    trainingJobId: "train-sg-port-call-readiness-rc1"
  };
  const model: ModelStudioModelRecord = {
    modelId: version.modelId,
    name: "Singapore PortCall Readiness",
    status: "published",
    taskType: "classification",
    createdAt: version.createdAt,
    updatedAt: version.createdAt,
    createdBy: version.createdBy,
    projectBinding: {
      projectId: "project-one",
      resourceId: version.modelId,
      resourceType: "model",
      resourceName: "Singapore PortCall Readiness"
    },
    latestVersionId: version.versionId,
    versions: [],
    consumers: []
  };
  return { ...model, versions: [{ ...version, contractDigest: modelStudioVersionContractDigest(model, version) }] };
}

async function withActionApi(
  service: PlatformActionService,
  run: (context: { request: (path: string, options?: ApiRequestOptions) => Promise<ApiResponse> }) => Promise<void>,
  context: {
    foundryConfig?: PlatformFoundryConfigService;
    auth?: PlatformAuthService | null;
    developerApplications?: DeveloperApplicationService;
    objects?: PlatformObjectService;
    modelStudio?: PlatformModelStudioService;
    projects?: PlatformProjectService;
    persistence?: PlatformPersistenceService;
    controlPanel?: PlatformControlPanelService;
    media?: ActionMediaService;
    schedules?: PlatformActionScheduleService;
    actionTestRuns?: PlatformActionTestRunService;
  } = {}
): Promise<void> {
  const routeAuth = context.auth === null ? undefined : context.auth ?? authService("route-user");
  const routeProjects = context.projects ?? projectService("owner", "route-user");
  const server = createServer((request, response) => {
    void (async () => {
      const handled = await handleActionRoutes(
        request,
        response,
        new URL(request.url ?? "/", "http://127.0.0.1"),
        {
          actions: service,
          controlPanel: context.controlPanel,
          foundryConfig: context.foundryConfig,
          objects: context.objects,
          modelStudio: context.modelStudio,
          projects: routeProjects,
          persistence: context.persistence,
          developerApplications: context.developerApplications,
          auth: routeAuth,
          media: context.media,
          schedules: context.schedules,
          actionTestRuns: context.actionTestRuns
        }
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
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const { port } = server.address() as AddressInfo;
    await run({
      request: async (path, options = {}) => {
        const hasBody = options.body !== undefined;
        const response = await fetch(`http://127.0.0.1:${port}${path}`, {
          method: options.method ?? "GET",
          headers: hasBody
            ? { "Content-Type": "application/json", ...options.headers }
            : options.headers,
          body: hasBody ? JSON.stringify(options.body) : undefined
        });
        return {
          status: response.status,
          body: await response.json() as JsonObject
        };
      }
    });
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error?: Error) => error ? reject(error) : resolve());
    });
  }
}

function authService(
  userId: string,
  username = userId,
  roles: string[] = [],
  permissions: string[] = [],
  groups: string[] = [],
  withTenant = true
): PlatformAuthService {
  return {
    currentSession: async () => ({
      ok: true,
      authenticated: true,
      user: {
        userId,
        username,
        displayName: username,
        ...(withTenant
          ? {
              organizationId: "test-organization",
              defaultSpaceId: "test-space"
            }
          : {}),
        status: "active",
        roles,
        groups,
        permissions,
        createdAt: "2026-06-05T00:00:00.000Z",
        updatedAt: "2026-06-05T00:00:00.000Z"
      },
      session: {
        ...(withTenant ? { organizationId: "test-organization", spaceId: "test-space" } : {}),
        assurance: "multi_factor"
      },
      principal: {
        id: userId,
        displayName: username,
        roles,
        groups,
        permissions,
        source: "verified_session"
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
    resourceType: "ontology-action",
    name: "Resource One",
    status: "active",
    icon: "cube",
    tags: [],
    createdAt: "2026-06-06T00:00:00.000Z",
    createdBy: "route-user",
    updatedAt: "2026-06-06T00:00:00.000Z",
    updatedBy: "route-user",
    metadata: {}
  };
}
