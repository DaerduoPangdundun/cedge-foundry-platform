import assert from "node:assert/strict";
import test from "node:test";
import type {
  PlatformActionService,
  PlatformWorkshopService,
  PlatformWorkflowLineageService
} from "../../core/runtime/platform_runtime_services.js";
import { normalizeWorkshopDraftPayload } from "#shared/workshop";
import type { DeveloperApplicationService } from "../developer-applications/developer_application_service.js";
import { createLogicFunctionMonitorScopeResolver } from "./platform_logic_monitor_scopes.js";
import { projectServiceAccessElevation } from "../projects/platform_project_access_elevation.js";

const tenant = { organizationId: "org-one", spaceId: "space-one" };

test("resolves all project Logic Functions from Workflow Lineage", async () => {
  let receivedScope: unknown;
  const resolver = createLogicFunctionMonitorScopeResolver({
    workflowLineage: {
      lineage: async (
        _locale: string,
        scope?: { organizationId?: string; spaceId?: string; projectId?: string }
      ) => {
        receivedScope = scope;
        return {
          nodes: [
            {
              kind: "aip",
              provenance: { sourceContract: "logic.registry" },
              payload: { workflowLineageLogic: { functionId: "logic.beta" } }
            },
            {
              kind: "aip",
              provenance: { sourceContract: "logic.registry" },
              payload: { workflowLineageLogic: { functionId: "logic.alpha" } }
            },
            {
              kind: "model",
              provenance: { sourceContract: "logic.run_history" },
              payload: { id: "not-a-function" }
            }
          ]
        } as never;
      }
    } as unknown as PlatformWorkflowLineageService
  });

  const resolution = await resolver(
    { kind: "workflow_lineage", projectId: "project-one" },
    tenant
  );
  assert.deepEqual(resolution.functionIds, ["logic.alpha", "logic.beta"]);
  assert.equal(resolution.resourceFound, true);
  assert.deepEqual(receivedScope, { ...tenant, projectId: "project-one" });
});

test("resolves direct and Action-backed Functions from a Workshop resource", async () => {
  let receivedAccess: unknown;
  const workshop = {
    listDrafts: async (access: unknown) => {
      receivedAccess = access;
      return [{
        draftId: "draft-one",
        appId: "app-one",
        resourceId: "workshop-one",
        payload: normalizeWorkshopDraftPayload({
          schemaVersion: 1,
          id: "app-one",
          name: "Monitor scope",
          description: "Logic monitor scope fixture",
          variables: [],
          widgets: [
            { id: "direct", kind: "buttonGroup", name: "Direct", inputs: {}, outputs: {}, configuration: { functionId: "logic.direct" } },
            { id: "action", kind: "buttonGroup", name: "Action", inputs: {}, outputs: {}, configuration: { actionTypeId: "action-one" } }
          ],
          layout: {
            pages: [{ id: "main", title: "Main", externalId: "main", root: { id: "main:root", kind: "container", direction: "columns", children: [] } }],
            overlays: []
          },
          events: [],
          settings: {
            defaultPageId: "main",
            routing: { enabled: true, preservePage: true },
            stateSaving: { enabled: false, preservePage: true },
            theme: "system"
          }
        })
      }];
    },
    listPublishedApps: async () => []
  } as unknown as PlatformWorkshopService;
  const actions = {
    registryForScope: () => ({
      actionTypes: [{
        id: "action-one",
        executor: { function: { functionId: "logic.action" } }
      }]
    })
  } as unknown as PlatformActionService;
  const resolver = createLogicFunctionMonitorScopeResolver({
    workshop,
    actions,
    actor: "monitor-scheduler"
  });

  const resolution = await resolver(
    { kind: "workshop", projectId: "project-one", resourceId: "workshop-one" },
    tenant
  );
  assert.deepEqual(resolution.functionIds, ["logic.action", "logic.direct"]);
  assert.equal(resolution.resourceFound, true);
  assert.deepEqual(receivedAccess, {
    ...tenant,
    projectId: "project-one",
    ...projectServiceAccessElevation(
      "logic-function-monitor-scheduler",
      "resolve scheduled Logic monitor Workshop scope",
      { projectId: "project-one", resourceId: "workshop-one", resourceType: "runtime-workshop" }
    ),
    actor: "monitor-scheduler"
  });
});

test("resolves direct and Action-backed Functions from an OSDK application", async () => {
  let receivedContext: unknown;
  const developerApplications = {
    list: async (_projectId: string, _limit: number, context: unknown) => {
      receivedContext = context;
      return [{
        applicationId: "developer-app-one",
        slug: "operations-app",
        status: "ready",
        resourceSelection: {
          logicFunctionIds: ["logic.direct"],
          actionTypeIds: ["action-one"]
        }
      }];
    }
  } as unknown as DeveloperApplicationService;
  const actions = {
    registryForScope: () => ({
      actionTypes: [{
        id: "action-one",
        executor: { function: { functionId: "logic.action" } }
      }]
    })
  } as unknown as PlatformActionService;
  const resolver = createLogicFunctionMonitorScopeResolver({
    developerApplications,
    actions,
    actor: "monitor-scheduler"
  });

  const resolution = await resolver(
    {
      kind: "osdk_application",
      projectId: "project-one",
      resourceId: "developer-app-one"
    },
    tenant
  );
  assert.deepEqual(resolution.functionIds, ["logic.action", "logic.direct"]);
  assert.equal(resolution.resourceFound, true);
  assert.deepEqual(receivedContext, {
    ...tenant,
    actor: "monitor-scheduler",
    projectId: "project-one"
  });
});

test("returns durable diagnostics when a dynamic resource disappears", async () => {
  const resolver = createLogicFunctionMonitorScopeResolver({
    workshop: {
      listDrafts: async () => [],
      listPublishedApps: async () => []
    } as unknown as PlatformWorkshopService
  });
  const resolution = await resolver(
    { kind: "workshop", projectId: "project-one", resourceId: "missing" },
    tenant
  );
  assert.equal(resolution.resourceFound, false);
  assert.deepEqual(resolution.functionIds, []);
  assert.match(resolution.diagnostics[0] ?? "", /no longer available/);
});
