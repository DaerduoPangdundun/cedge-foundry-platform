import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import type {
  ActionTypeDefinition,
  ActionTypeRegistryResponse
} from "#shared/actions";
import type {
  LogicFunctionDefinition,
  LogicFunctionRunRequest,
  LogicFunctionRunResponse
} from "#shared/logic";
import type {
  ControlPanelApprovalCreateRequest,
  ControlPanelApprovalDecisionRequest,
  ControlPanelApprovalRecord,
  ControlPanelApprovalResponse,
  ControlPanelApprovalsResponse,
  ControlPanelModuleDescriptor,
  ControlPanelModulesResponse,
  ControlPanelSettingsResponse
} from "#shared/control-panel";
import type {
  WorkshopDraftRecord,
  WorkshopDraftSaveRequest,
  WorkshopPublishedAppRecord,
  WorkshopDraftPublishRequest,
  WorkshopDocumentSearchRequest
} from "#shared/workshop";
import { WORKSHOP_RESOURCE_TYPE, normalizeWorkshopDraftPayload } from "#shared/workshop";
import type {
  PlatformActionService,
  PlatformControlPanelService,
  PlatformLogicService,
  PlatformOntologyService,
  PlatformWorkshopService
} from "../core/runtime/platform_runtime_services.js";
import { createScopedActionService } from "../actions/registry/service.js";
import type { PlatformAuthService } from "../platform/identity/platform_auth.js";
import type {
  PlatformProjectRecord,
  PlatformProjectResourceRecord,
  PlatformProjectService
} from "../platform/projects/platform_project_contract.js";
import { handleWorkshopRoutes } from "./workshop.js";

type JsonObject = Record<string, unknown>;

interface ApiResponse {
  status: number;
  body: JsonObject;
}

interface ApiRequestOptions {
  method?: string;
  body?: unknown;
}

describe("workshop routes", () => {
  it("enforces project membership before scoped Workshop bindings", async () => {
    await withWorkshopApi(workshopService(), async ({ request }) => {
      const missingScope = await request("/api/workshop/bindings");
      assert.equal(missingScope.status, 400);
      assert.equal(missingScope.body.error, "workshop bindings access requires projectId");

      const response = await request("/api/workshop/bindings?projectId=project-one");
      assert.equal(response.status, 200);
      assert.equal(response.body.ok, true);
    });

    await withWorkshopApi(workshopService(), async ({ request }) => {
      const response = await request("/api/workshop/bindings?projectId=project-one");
      assert.equal(response.status, 403);
      assert.equal(response.body.error, "workshop project access is forbidden");
    }, {
      projects: projectService("other-user")
    });
  });

  it("requires resource scope for direct draft and app reads", async () => {
    await withWorkshopApi(workshopService(), async ({ request }) => {
      const missingDraftScope = await request("/api/workshop/drafts/workshop-one");
      assert.equal(missingDraftScope.status, 400);
      assert.equal(
        missingDraftScope.body.error,
        "workshop resource read requires projectId, resourceId, and resourceType runtime-workshop"
      );

      const scopedDraft = await request("/api/workshop/drafts/workshop-one?projectId=project-one&resourceId=resource-one&resourceType=runtime-workshop");
      assert.equal(scopedDraft.status, 200);
      assert.equal((scopedDraft.body.draft as WorkshopDraftRecord).resourceId, "resource-one");

      const hiddenDraft = await request("/api/workshop/drafts/workshop-one?projectId=project-one&resourceId=resource-two&resourceType=runtime-workshop");
      assert.equal(hiddenDraft.status, 404);

      const scopedApp = await request("/api/workshop/apps/workshop-one?projectId=project-one&resourceId=resource-one&resourceType=runtime-workshop");
      assert.equal(scopedApp.status, 200);
      assert.equal((scopedApp.body.app as { resourceId?: string }).resourceId, "resource-one");

      const missingAppScope = await request("/api/workshop/apps/workshop-one");
      assert.equal(missingAppScope.status, 400);
    });
  });

  it("runs action form widgets only through scoped Workshop draft context", async () => {
    await withWorkshopApi(workshopService(), async ({ request }) => {
      const scopedPath = "/api/workshop/drafts/workshop-one/run-widget?projectId=project-one&resourceId=resource-one&resourceType=runtime-workshop";
      let response = await request("/api/workshop/drafts/workshop-one/run-widget", {
        method: "POST",
        body: {
          widgetId: "widget-action",
          actionId: "update_document",
          input: { serial: "A-100" }
        }
      });
      assert.equal(response.status, 400);
      assert.equal(
        response.body.error,
        "workshop resource read requires projectId, resourceId, and resourceType runtime-workshop"
      );

      response = await request("/api/workshop/drafts/workshop-one/run-widget?projectId=project-one&resourceId=resource-two&resourceType=runtime-workshop", {
        method: "POST",
        body: {
          widgetId: "widget-action",
          actionId: "update_document",
          input: { serial: "A-100" }
        }
      });
      assert.equal(response.status, 404);
      assert.equal(response.body.error, "workshop draft not found in requested project scope");

      response = await request(scopedPath, {
        method: "POST",
        body: {
          widgetId: "widget-action",
          actionId: "update_document",
          input: { serial: "A-100" }
        }
      });
      assert.equal(response.status, 200);
      assert.equal(response.body.ok, true);
      assert.equal((response.body.outputVariable as JsonObject).id, "output-inspection");
      assert.equal((response.body.runtimeObject as JsonObject).objectTypeId, "InspectionResult");
      assert.equal((response.body.logicRun as JsonObject).projectId, "project-one");
    }, {
      actions: actionService(),
      logic: logicService("project-one")
    });
  });

  it("derives draft save scope from the URL instead of trusting body scope", async () => {
    let captured: WorkshopDraftSaveRequest | null = null;
    await withWorkshopApi({
      ...workshopService(),
      saveDraft: async (_draftId: string, request: WorkshopDraftSaveRequest) => {
        captured = request;
        return workshopDraft();
      }
    }, async ({ request }) => {
      const missingScope = await request("/api/workshop/drafts/workshop-one", {
        method: "PUT",
        body: { projectId: "project-two", resourceType: WORKSHOP_RESOURCE_TYPE }
      });
      assert.equal(missingScope.status, 400);
      assert.equal(missingScope.body.error, "workshop draft save requires projectId and resourceType runtime-workshop");

      const spoofed = await request("/api/workshop/drafts/workshop-one?projectId=project-one&resourceId=resource-one&resourceType=runtime-workshop", {
        method: "PUT",
        body: {
          projectId: "project-two",
          resourceId: "resource-two",
          resourceType: "runtime-agent",
          projectBinding: {
            projectId: "project-two",
            resourceId: "resource-two",
            resourceType: "runtime-agent"
          },
          actor: "forged-admin",
          actorGroups: ["forged-admins"],
          organizationId: "forged-organization",
          spaceId: "forged-space",
          unrestricted: true,
          elevation: {
            kind: "service",
            serviceId: "forged-service",
            reason: "forged elevation"
          },
          savedBy: "forged-admin"
        }
      });
      assert.equal(spoofed.status, 400);
      assert.equal(captured, null);

      const scoped = await request("/api/workshop/drafts/workshop-one?projectId=project-one&resourceId=resource-one&resourceType=runtime-workshop", {
        method: "PUT",
        body: {
          projectId: "project-two",
          resourceId: "resource-two",
          resourceType: "runtime-agent",
          projectBinding: {
            projectId: "project-two",
            resourceId: "resource-two",
            resourceType: "runtime-agent"
          },
          savedBy: "forged-admin"
        }
      });

      assert.equal(scoped.status, 200, JSON.stringify(scoped.body));
      const saved = captured as (WorkshopDraftSaveRequest & {
        actor?: string;
        actorGroups?: string[];
        elevation?: unknown;
        organizationId?: string;
        spaceId?: string;
        unrestricted?: boolean;
      }) | null;
      assert.ok(saved);
      assert.equal(saved.projectId, "project-one");
      assert.equal(saved.resourceId, "resource-one");
      assert.equal(saved.resourceType, WORKSHOP_RESOURCE_TYPE);
      assert.equal(saved.savedBy, "workshop-user");
      assert.equal(saved.organizationId, "platform");
      assert.equal(saved.spaceId, "platform-default");
      assert.equal(saved.actor, undefined);
      assert.equal(saved.actorGroups, undefined);
      assert.equal(saved.unrestricted, undefined);
      assert.equal(saved.elevation, undefined);
      assert.deepEqual(saved.projectBinding, {
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: WORKSHOP_RESOURCE_TYPE
      });
    });
  });

  it("propagates the verified administrator actor with its project elevation", async () => {
    let captured: WorkshopDraftSaveRequest | null = null;
    await withWorkshopApi({
      ...workshopService(),
      saveDraft: async (_draftId: string, request: WorkshopDraftSaveRequest) => {
        captured = request;
        return workshopDraft();
      }
    }, async ({ request }) => {
      const response = await request("/api/workshop/drafts/workshop-one?projectId=project-one&resourceId=resource-one&resourceType=runtime-workshop", {
        method: "PUT",
        body: {}
      });
      assert.equal(response.status, 200);
      assert.equal((captured as WorkshopDraftSaveRequest & { actor?: string } | null)?.actor, "platform-admin");
      assert.equal((captured as WorkshopDraftSaveRequest & { savedBy?: string } | null)?.savedBy, "platform-admin");
      assert.equal((captured as WorkshopDraftSaveRequest & { unrestricted?: boolean } | null)?.unrestricted, true);
      assert.equal((captured as WorkshopDraftSaveRequest & { elevation?: { principalId?: string } } | null)?.elevation?.principalId, "platform-admin");
    }, {
      auth: authService("platform-admin", ["project.manage"])
    });
  });

  it("publishes drafts only through scoped Workshop draft context", async () => {
    await withWorkshopApi(workshopService(), async ({ request }) => {
      const missingScope = await request("/api/workshop/drafts/workshop-one/publish", {
        method: "POST",
        body: { publishedBy: "test" }
      });
      assert.equal(missingScope.status, 400);
      assert.equal(missingScope.body.error, "workshop resource read requires projectId, resourceId, and resourceType runtime-workshop");

      const hidden = await request("/api/workshop/drafts/workshop-one/publish?projectId=project-one&resourceId=resource-two&resourceType=runtime-workshop", {
        method: "POST",
        body: { publishedBy: "test" }
      });
      assert.equal(hidden.status, 404);
      assert.equal(hidden.body.error, "workshop draft not found in requested project scope");

      const scoped = await request("/api/workshop/drafts/workshop-one/publish?projectId=project-one&resourceId=resource-one&resourceType=runtime-workshop", {
        method: "POST",
        body: { publishedBy: "test" }
      });
      assert.equal(scoped.status, 200);
      assert.equal((scoped.body.published as { resourceId?: string }).resourceId, "resource-one");
    });
  });

  it("requests Workshop publish approvals and requires approval before scoped publish", async () => {
    let capturedPublishRequest: WorkshopDraftPublishRequest | null = null;
    const approvedApprovalId = "approval_workshop_approved";
    const controlPanel = controlPanelService([controlPanelApproval({
      approvalId: approvedApprovalId,
      status: "approved",
      payload: {
        producer: "workshop",
        action: "publish",
        draftId: "workshop-one",
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: WORKSHOP_RESOURCE_TYPE,
        draftVersion: 1
      }
    })]);

    await withWorkshopApi({
      ...workshopService(),
      publishDraft: async (_draftId, request) => {
        capturedPublishRequest = request;
        return publishedWorkshopApp(workshopDraft());
      }
    }, async ({ request }) => {
      const approvalResponse = await request("/api/workshop/drafts/workshop-one/publish-approval?projectId=project-one&resourceId=resource-one&resourceType=runtime-workshop", {
        method: "POST",
        body: { notes: "Ready for reviewer" }
      });
      assert.equal(approvalResponse.status, 200);
      assert.equal(approvalResponse.body.ok, true);
      assert.equal(approvalResponse.body.kind, "workshop_publish_approval");
      assert.equal(approvalResponse.body.approvalRequired, false);
      const createdApproval = approvalResponse.body.approval as { approvalId: string; moduleId: string; status: string };
      assert.equal(createdApproval.moduleId, "workshop");
      assert.equal(createdApproval.status, "pending");

      const approvalsResponse = await request("/api/workshop/drafts/workshop-one/publish-approval?projectId=project-one&resourceId=resource-one&resourceType=runtime-workshop");
      assert.equal(approvalsResponse.status, 200);
      assert.equal(approvalsResponse.body.kind, "workshop_publish_approvals");
      assert.equal(approvalsResponse.body.approvalRequired, false);
      const approvals = approvalsResponse.body.approvals as Array<{ approvalId: string; status: string }>;
      assert.equal(approvals[0]?.approvalId, createdApproval.approvalId);
      assert.equal(approvals[0]?.status, "pending");

      const pendingPublish = await request("/api/workshop/drafts/workshop-one/publish?projectId=project-one&resourceId=resource-one&resourceType=runtime-workshop", {
        method: "POST",
        body: { approvalId: createdApproval.approvalId }
      });
      assert.equal(pendingPublish.status, 409);
      assert.equal(pendingPublish.body.error, "workshop publish approval must be approved before publishing");

      const approvedPublish = await request("/api/workshop/drafts/workshop-one/publish?projectId=project-one&resourceId=resource-one&resourceType=runtime-workshop", {
        method: "POST",
        body: { approvalId: approvedApprovalId }
      });
      assert.equal(approvedPublish.status, 200, JSON.stringify(approvedPublish.body));
      assert.equal(approvedPublish.body.ok, true);
      assert.equal(capturedPublishRequest?.approvalId, approvedApprovalId);
      assert.equal(capturedPublishRequest?.publishedBy, "workshop-user");
    }, {
      controlPanel
    });
  });

  it("requires an approved Workshop publish approval when the policy is enabled", async () => {
    const capturedPublishRequests: WorkshopDraftPublishRequest[] = [];
    const approvedApprovalId = "approval_workshop_required";
    const controlPanel = controlPanelService([controlPanelApproval({
      approvalId: approvedApprovalId,
      status: "approved",
      payload: {
        producer: "workshop",
        action: "publish",
        draftId: "workshop-one",
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: WORKSHOP_RESOURCE_TYPE,
        draftVersion: 1
      }
    })]);

    await withWorkshopApi({
      ...workshopService(),
      publishDraft: async (_draftId, request) => {
        capturedPublishRequests.push(request);
        return publishedWorkshopApp(workshopDraft());
      }
    }, async ({ request }) => {
      const approvalsResponse = await request("/api/workshop/drafts/workshop-one/publish-approval?projectId=project-one&resourceId=resource-one&resourceType=runtime-workshop");
      assert.equal(approvalsResponse.status, 200);
      assert.equal(approvalsResponse.body.approvalRequired, true);

      const directPublish = await request("/api/workshop/drafts/workshop-one/publish?projectId=project-one&resourceId=resource-one&resourceType=runtime-workshop", {
        method: "POST",
        body: { publishedBy: "test" }
      });
      assert.equal(directPublish.status, 409);
      assert.equal(directPublish.body.error, "workshop publish requires an approved approval before publishing");
      assert.equal(capturedPublishRequests.length, 0);

      const approvedPublish = await request("/api/workshop/drafts/workshop-one/publish?projectId=project-one&resourceId=resource-one&resourceType=runtime-workshop", {
        method: "POST",
        body: { publishedBy: "test", approvalId: approvedApprovalId }
      });
      assert.equal(approvedPublish.status, 200, JSON.stringify(approvedPublish.body));
      assert.equal(approvedPublish.body.ok, true);
      assert.equal(capturedPublishRequests[0]?.approvalId, approvedApprovalId);
      assert.equal(capturedPublishRequests[0]?.publishedBy, "workshop-user");
    }, {
      controlPanel,
      publishApprovalRequired: true
    });
  });

  it("rolls back published apps only through scoped Workshop app context", async () => {
    let capturedRequest: { version?: unknown; actor?: unknown } | null = null;
    let capturedFilters: { projectId?: string; resourceId?: string; resourceType?: string } | undefined;
    const service = workshopService();
    await withWorkshopApi({
      ...service,
      rollbackPublishedApp: async (_draftId, request, filters) => {
        capturedRequest = request;
        capturedFilters = filters;
        if (filters?.resourceId !== "resource-one") {
          const error = new Error("workshop app not found") as Error & { status?: number };
          error.status = 404;
          throw error;
        }
        return {
          ...publishedWorkshopApp(workshopDraft()),
          version: 2,
          notes: "Rolled back to version 1"
        };
      }
    }, async ({ request }) => {
      const missingScope = await request("/api/workshop/apps/workshop-one/rollback", {
        method: "POST",
        body: { version: 1 }
      });
      assert.equal(missingScope.status, 400);
      assert.equal(missingScope.body.error, "workshop resource read requires projectId, resourceId, and resourceType runtime-workshop");

      const hidden = await request("/api/workshop/apps/workshop-one/rollback?projectId=project-one&resourceId=resource-two&resourceType=runtime-workshop", {
        method: "POST",
        body: { version: 1 }
      });
      assert.equal(hidden.status, 404);
      assert.equal(hidden.body.error, "workshop app not found");

      const scoped = await request("/api/workshop/apps/workshop-one/rollback?projectId=project-one&resourceId=resource-one&resourceType=runtime-workshop", {
        method: "POST",
        body: { version: 1 }
      });
      assert.equal(scoped.status, 200);
      assert.equal(scoped.body.ok, true);
      assert.equal((scoped.body.published as { resourceId?: string }).resourceId, "resource-one");
      assert.equal((scoped.body.published as { version?: number }).version, 2);
      assert.equal(capturedRequest?.version, 1);
      assert.equal(capturedRequest?.actor, "workshop-user");
      assert.deepEqual(capturedFilters, {
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: WORKSHOP_RESOURCE_TYPE,
        actor: "workshop-user",
        organizationId: "platform",
        spaceId: "platform-default"
      });
    });
  });

  it("runs document search only through scoped Workshop app context", async () => {
    let capturedRequest: WorkshopDocumentSearchRequest | null = null;
    let capturedFilters: { projectId?: string; resourceId?: string; resourceType?: string; actor?: string; organizationId?: string; spaceId?: string } | undefined;
    await withWorkshopApi({
      ...workshopService(),
      searchDocuments: async (request, filters) => {
        capturedRequest = request;
        capturedFilters = filters;
        return {
          ok: true,
          kind: "workshop_document_search",
          generatedAt: "2026-06-19T00:00:00.000Z",
          query: String(request.query ?? ""),
          limit: 4,
          retrieval: "vector",
          results: [],
          projectId: filters?.projectId,
          resourceId: filters?.resourceId,
          resourceType: WORKSHOP_RESOURCE_TYPE,
          datasetId: "faa-document-search-fixture",
          indexId: "workshop-document-search",
          embedding: { status: "provided", dim: 3 },
          vectorStore: { attempted: true }
        };
      }
    }, async ({ request }) => {
      const missingScope = await request("/api/workshop/document-search", {
        method: "POST",
        body: { query: "carburetor" }
      });
      assert.equal(missingScope.status, 400);
      assert.equal(missingScope.body.error, "workshop resource read requires projectId, resourceId, and resourceType runtime-workshop");

      const scoped = await request("/api/workshop/document-search?projectId=project-one&resourceId=resource-one&resourceType=runtime-workshop", {
        method: "POST",
        body: { query: "carburetor", vector: [0.1, 0.2, 0.3] }
      });
      assert.equal(scoped.status, 400);
      assert.equal(scoped.body.error, "invalid request body");

      const indexed = await request("/api/workshop/document-search?projectId=project-one&resourceId=resource-one&resourceType=runtime-workshop", {
        method: "POST",
        body: { ensureIndex: true, query: "carburetor", vector: [0.1, 0.2, 0.3] }
      });
      assert.equal(indexed.status, 200);
      assert.equal(indexed.body.ok, true);
      assert.equal(indexed.body.retrieval, "vector");
      assert.equal(capturedRequest?.ensureIndex, true);
      assert.equal(capturedRequest?.query, "carburetor");
      assert.equal(capturedRequest?.actor, "workshop-user");
      assert.deepEqual(capturedFilters, {
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: WORKSHOP_RESOURCE_TYPE,
        actor: "workshop-user",
        organizationId: "platform",
        spaceId: "platform-default"
      });
    });
  });

  it("rejects action form Logic functions outside the Workshop project scope", async () => {
    await withWorkshopApi(workshopService(), async ({ request }) => {
      const response = await request("/api/workshop/drafts/workshop-one/run-widget?projectId=project-one&resourceId=resource-one&resourceType=runtime-workshop", {
        method: "POST",
        body: {
          widgetId: "widget-action",
          actionId: "update_document",
          input: { serial: "A-100" }
        }
      });
      assert.equal(response.status, 403);
      assert.equal(response.body.error, "workshop Action preview Logic function is outside project scope");
    }, {
      actions: actionService(),
      logic: logicService("project-two")
    });
  });
});

function workshopService(): PlatformWorkshopService {
  const draft = workshopDraft();
  const published = publishedWorkshopApp(draft);
  return {
    listDrafts: async () => [draft],
    getDraft: async (draftId) => draftId === draft.draftId ? draft : null,
    saveDraft: async (_draftId: string, _request: WorkshopDraftSaveRequest) => draft,
    listPublishedApps: async () => [published],
    getPublishedApp: async (draftId) => draftId === published.draftId ? published : null,
    publishDraft: async (_draftId: string, _request: WorkshopDraftPublishRequest) => published
  };
}

function workshopDraft(): WorkshopDraftRecord {
  return {
    draftId: "workshop-one",
    appId: "workshop-one",
    projectId: "project-one",
    resourceId: "resource-one",
    resourceType: WORKSHOP_RESOURCE_TYPE,
    projectBinding: {
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: WORKSHOP_RESOURCE_TYPE
    },
    title: "Workshop One",
    purpose: "Scoped workshop test",
    payload: normalizeWorkshopDraftPayload({
      schemaVersion: 1,
      id: "workshop-one",
      name: "Workshop One",
      description: "Scoped workshop test",
      variables: [{
        id: "output-inspection",
        name: "Inspection results",
        type: { kind: "object_set", objectTypeIds: ["InspectionResult"] },
        definition: {
          kind: "widget_output",
          widgetId: "widget-action",
          outputId: "affected_objects"
        }
      }],
      widgets: [{
        id: "widget-action",
        kind: "actionForm",
        name: "Update document",
        inputs: {},
        outputs: { affected_objects: { variableId: "output-inspection" } },
        configuration: { actionTypeId: "update_document" }
      }],
      layout: {
        pages: [{
          id: "main",
          title: "Main",
          externalId: "main",
          root: {
            id: "main:root",
            kind: "container",
            direction: "columns",
            children: [{ id: "widget-action:slot", kind: "widget", widgetId: "widget-action" }]
          }
        }],
        overlays: []
      },
      events: [],
      settings: {
        defaultPageId: "main",
        routing: { enabled: true, preservePage: true },
        stateSaving: { enabled: false, preservePage: true },
        theme: "system"
      }
    }),
    createdAt: "2026-05-31T00:00:00.000Z",
    updatedAt: "2026-05-31T00:00:00.000Z",
    savedBy: "test",
    version: 1
  };
}

function publishedWorkshopApp(draft: WorkshopDraftRecord): WorkshopPublishedAppRecord {
  return {
    draftId: draft.draftId,
    appId: draft.appId,
    projectId: draft.projectId,
    resourceId: draft.resourceId,
    resourceType: draft.resourceType,
    projectBinding: draft.projectBinding,
    title: draft.title,
    purpose: draft.purpose,
    payload: draft.payload,
    publishedAt: "2026-05-31T00:00:00.000Z",
    publishedBy: "test",
    draftVersion: draft.version,
    version: 1,
    notes: ""
  };
}

function actionService(): PlatformActionService {
  const action = actionType();
  const registry: ActionTypeRegistryResponse = {
    ok: true,
    kind: "action_type_registry",
    generatedAt: "2026-05-31T00:00:00.000Z",
    version: "test",
    summary: {
      actionTypes: 1,
      executorV0Supported: 1,
      blocked: 0,
      approvalRequired: 0,
      roleProtected: 0,
      markingProtected: 0
    },
    actionTypes: [action],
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
  return createScopedActionService({
    registry: () => registry,
    validateRegistry: () => ({
      ok: true,
      generatedAt: "2026-05-31T00:00:00.000Z",
      summary: { actionTypes: 1, errors: 0, warnings: 0 },
      issues: []
    }),
    get: () => action,
    listValidations: async () => [],
    getValidation: async () => { throw new Error("not found"); },
    validate: async () => { throw new Error("not implemented"); }
  });
}

function ontologyService(): PlatformOntologyService {
  return {
    registry: () => ({ objectTypes: [{ id: "InspectionResult" }] })
  } as unknown as PlatformOntologyService;
}

function actionType(): ActionTypeDefinition {
  return {
    id: "update_document",
    version: "1.0.0",
    title: "Submit inspection",
    description: "Submit inspection result",
    operation: "update_document",
    objectTypes: ["InspectionResult"],
    ontology: {
      primaryObjectType: "InspectionResult",
      affectedObjectTypes: [],
      effectObjectTypes: []
    },
    riskLevel: "low",
    executionMode: "dry_run_only",
    approvalRequired: false,
    realWriteEnvironmentFlag: "",
    parameters: [{
      id: "serial",
      label: "Serial",
      type: "string",
      required: true
    }],
    validationRules: [],
    effects: [],
    requiredToolboxes: [],
    executor: {
      name: "logic",
      supported: true,
      notes: [],
      function: { functionId: "logic.submitInspection" }
    } as unknown as ActionTypeDefinition["executor"],
    guardrails: []
  };
}

function logicService(projectId: string): PlatformLogicService {
  const definition: LogicFunctionDefinition = {
    id: "logic.submitInspection",
    title: "Submit inspection",
    description: "Submit inspection result",
    version: "1.0.0",
    status: "stable",
    inputs: [],
    outputs: [],
    blocks: [],
    toolBindings: [],
    actionBindings: [],
    ontologyBinding: { objectTypeIds: ["InspectionResult"], readPolicy: "current_user" },
    execution: {
      defaultMode: "read_only",
      allowedModes: ["read_only"],
      reviewPolicy: "none",
      auditLevel: "summary"
    },
    evalSuiteIds: [],
    tags: [],
    projectBinding: {
      projectId,
      resourceId: "logic-resource",
      resourceType: "runtime-logic"
    },
    updatedAt: "2026-05-31T00:00:00.000Z"
  };
  return {
    registry: async () => ({
      ok: true,
      generatedAt: "2026-05-31T00:00:00.000Z",
      version: "test",
      functions: [definition],
      evalSuites: [],
      gaps: [],
      nextActions: []
    }),
    getFunction: async () => definition,
    updateFunctionPublicationSurfaces: async () => { throw new Error("not implemented"); },
    updateFunctionRuntimeConfiguration: async () => { throw new Error("not implemented"); },
    listDrafts: async () => [],
    getDraft: async () => null,
    upsertDraft: async () => { throw new Error("not implemented"); },
    deleteDraft: async () => { throw new Error("not implemented"); },
    listRuns: async () => [],
    getRun: async () => null,
    listEvalRuns: async () => [],
    getEvalRun: async () => null,
    compareEvalRuns: async () => { throw new Error("not implemented"); },
    previewFunction: async () => { throw new Error("not implemented"); },
    runFunction: async (request: LogicFunctionRunRequest): Promise<LogicFunctionRunResponse> => ({
      ok: true,
      run: {
        runId: "run-workshop-1",
        functionId: request.functionId,
        projectId,
        resourceId: "logic-resource",
        status: "completed",
        mode: request.mode ?? "read_only",
        actor: request.actor,
        startedAt: "2026-05-31T00:00:00.000Z",
        completedAt: "2026-05-31T00:00:00.000Z",
        input: request.input,
        outputs: { result: "accepted" },
        blocks: [],
        trace: [],
        problems: [],
        proposalRequired: false,
        audit: { toolCalls: 0, actionProposals: 0, llmBlocks: 0 }
      }
    }),
    runEvalSuite: async () => { throw new Error("not implemented"); }
  };
}

async function withWorkshopApi(
  service: PlatformWorkshopService,
  callback: (client: { request: (path: string, options?: ApiRequestOptions) => Promise<ApiResponse> }) => Promise<void>,
  options: {
    actions?: PlatformActionService;
    controlPanel?: PlatformControlPanelService;
    auth?: PlatformAuthService;
    logic?: PlatformLogicService;
    ontology?: PlatformOntologyService;
    projects?: PlatformProjectService;
    publishApprovalRequired?: boolean;
  } = {}
): Promise<void> {
  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    const handled = await handleWorkshopRoutes(request, response, url, {
      workshop: service,
      actions: options.actions ?? actionService(),
      ontology: options.ontology ?? ontologyService(),
      controlPanel: options.controlPanel,
      logic: options.logic,
      publishApprovalRequired: options.publishApprovalRequired,
      auth: options.auth ?? authService("workshop-user"),
      projects: options.projects ?? projectService("workshop-user")
    });
    if (!handled) {
      response.statusCode = 404;
      response.end(JSON.stringify({ error: "not found" }));
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const { port } = server.address() as AddressInfo;
    await callback({
      request: async (path, requestOptions = {}) => {
        const hasBody = requestOptions.body !== undefined;
        const response = await fetch(`http://127.0.0.1:${port}${path}`, {
          method: requestOptions.method ?? "GET",
          headers: hasBody ? { "Content-Type": "application/json" } : undefined,
          body: hasBody ? JSON.stringify(requestOptions.body) : undefined
        });
        return {
          status: response.status,
          body: await response.json() as JsonObject
        };
      }
    });
  } finally {
    await closeServer(server);
  }
}

function controlPanelService(initialApprovals: ControlPanelApprovalRecord[] = []): PlatformControlPanelService {
  const approvals = [...initialApprovals];
  const module = controlPanelModule();
  const service: PlatformControlPanelService = {
    forTenant: () => service,
    modules: async (): Promise<ControlPanelModulesResponse> => ({
      ok: true,
      kind: "control_panel_modules",
      generatedAt: "2026-05-31T00:00:00.000Z",
      modules: [module]
    }),
    readSettings: async (): Promise<ControlPanelSettingsResponse> => ({
      ok: true,
      kind: "control_panel_settings",
      generatedAt: "2026-05-31T00:00:00.000Z",
      module,
      settings: { status: "ready" }
    }),
    writeSettings: async (): Promise<ControlPanelSettingsResponse> => {
      throw new Error("not implemented");
    },
    approvals: async (): Promise<ControlPanelApprovalsResponse> => ({
      ok: true,
      kind: "control_panel_approvals",
      generatedAt: "2026-05-31T00:00:00.000Z",
      items: approvals,
      summary: {
        total: approvals.length,
        byStatus: {
          pending: approvals.filter((approval) => approval.status === "pending").length,
          approved: approvals.filter((approval) => approval.status === "approved").length,
          rejected: approvals.filter((approval) => approval.status === "rejected").length
        }
      },
      page: { limit: 100, nextCursor: null }
    }),
    createApproval: async (request: ControlPanelApprovalCreateRequest): Promise<ControlPanelApprovalResponse> => {
      const approval = controlPanelApproval({
        approvalId: `approval_workshop_pending_${approvals.length + 1}`,
        moduleId: request.moduleId,
        title: request.title,
        requestedBy: request.requestedBy,
        summary: request.summary,
        notes: request.notes,
        payload: request.payload
      });
      approvals.unshift(approval);
      return {
        ok: true,
        kind: "control_panel_approval",
        generatedAt: "2026-05-31T00:00:00.000Z",
        approval
      };
    },
    planApprovalConsumption: async (approvalId, request) => {
      const approval = approvals.find((item) => item.approvalId === approvalId);
      if (!approval) throw new Error("not found");
      return {
        approval: {
          ...approval,
          consumption: {
            consumer: request.consumer,
            idempotencyKey: request.idempotencyKey,
            consumedAt: "2026-05-31T00:00:01.000Z",
            consumedBy: request.actor ?? "platform"
          }
        },
        operations: []
      };
    },
    decideApproval: async (
      approvalId: string,
      decision: "approved" | "rejected",
      request: ControlPanelApprovalDecisionRequest
    ): Promise<ControlPanelApprovalResponse> => {
      const approval = approvals.find((item) => item.approvalId === approvalId);
      if (!approval) throw new Error("not found");
      approval.status = decision;
      approval.updatedAt = "2026-05-31T00:00:00.000Z";
      approval.reviewedAt = "2026-05-31T00:00:00.000Z";
      approval.reviewedBy = request.actor;
      return {
        ok: true,
        kind: "control_panel_approval",
        generatedAt: "2026-05-31T00:00:00.000Z",
        approval
      };
    }
  };
  return service;
}

function controlPanelModule(): ControlPanelModuleDescriptor {
  return {
    moduleId: "workshop",
    title: "Workshop applications",
    description: "Workshop release approvals.",
    category: "governance",
    status: "ready",
    icon: "application",
    route: "/control-panel/workshop",
    capabilityIds: ["core.control-panel"],
    tags: ["Workshop"],
    order: 550,
    readPermission: "platform.admin",
    managePermission: "platform.admin"
  };
}

function controlPanelApproval(overrides: Partial<ControlPanelApprovalRecord> = {}): ControlPanelApprovalRecord {
  return {
    approvalId: "approval_workshop_pending",
    kind: "control_panel_approval",
    moduleId: "workshop",
    title: "Publish Workshop app: Document search app",
    status: "pending",
    createdAt: "2026-05-31T00:00:00.000Z",
    updatedAt: "2026-05-31T00:00:00.000Z",
    requestedAt: "2026-05-31T00:00:00.000Z",
    requestedBy: "workshop-user",
    summary: "Review publishing version 1 of Document search app.",
    notes: [],
    payload: {},
    ...overrides
  };
}

function projectService(memberUserId: string): PlatformProjectService {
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
        ? projectRecord(projectId, memberUserId)
        : null
    }),
    createProject: unused,
    listProjectMembers: unused,
    updateProjectMember: unused,
    removeProjectMember: unused,
    listResourceTypes: unused,
    listResources: async (projectId) => ({
      ok: true,
      kind: "platform_project_resources",
      generatedAt: "2026-06-05T00:00:00.000Z",
      total: 2,
      items: [
        workshopResource(projectId, "resource-one"),
        workshopResource(projectId, "resource-two")
      ],
      page: { limit: 100, nextCursor: null }}),
    createResource: unused,
    getResource: async (projectId, resourceId, options = {}) => {
      const resource = ["resource-one", "resource-two"].includes(resourceId)
        && (options.unrestricted || options.actor === memberUserId)
        ? workshopResource(projectId, resourceId)
        : null;
      if (!resource) {
        const error = new Error("project resource not found") as Error & { status?: number };
        error.status = 404;
        throw error;
      }
      return {
        ok: true,
        kind: "platform_project_resource",
        generatedAt: "2026-06-05T00:00:00.000Z",
        projectId,
        resource
      };
    },
    updateResource: unused,
    archiveResource: unused,
    listResourceFiles: unused,
    readResourceFile: unused
  };
}

function projectRecord(projectId: string, memberUserId: string): PlatformProjectRecord {
  return {
    projectId,
    name: "Workshop project",
    portfolio: "Tests",
    role: "owner",
    status: "active",
    icon: "application",
    createdAt: "2026-06-05T00:00:00.000Z",
    createdBy: "owner_user",
    updatedAt: "2026-06-05T00:00:00.000Z",
    updatedBy: "owner_user",
    tags: [],
    members: [{
      principalId: memberUserId,
      role: "member",
      addedAt: "2026-06-05T00:00:00.000Z",
      addedBy: "owner_user"
    }]
  };
}

function workshopResource(projectId: string, resourceId: string): PlatformProjectResourceRecord {
  return {
    resourceId,
    projectId,
    name: resourceId,
    kind: "workspace",
    resourceType: WORKSHOP_RESOURCE_TYPE,
    status: "active",
    icon: "application",
    createdAt: "2026-06-05T00:00:00.000Z",
    createdBy: "owner_user",
    updatedAt: "2026-06-05T00:00:00.000Z",
    updatedBy: "owner_user",
    tags: []
  };
}

function authService(userId: string, permissions: string[] = []): PlatformAuthService {
  return {
    currentSession: async () => ({
      ok: true,
      authenticated: true,
      user: {
        userId,
        username: userId,
        displayName: userId,
        status: "active",
        organizationId: "platform",
        defaultSpaceId: "platform-default",
        roles: [],
        groups: [],
        permissions,
        createdAt: "2026-06-05T00:00:00.000Z",
        updatedAt: "2026-06-05T00:00:00.000Z"
      },
      principal: {
        id: userId,
        displayName: userId,
        roles: [],
        groups: [],
        permissions,
        source: "verified_session"
      },
      auth: {
        ok: true
      }
    })
  } as unknown as PlatformAuthService;
}

function closeServer(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
}
