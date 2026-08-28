import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ActionTypeDefinition, ActionTypeRegistryResponse } from "#shared/actions";
import type {
  PlatformActionService,
  PlatformFoundryConfigService
} from "../core/runtime/platform_runtime_services.js";
import type { FoundryConfigDraftRecord } from "../platform/foundry-config/foundry_config_types.js";
import { projectScopedWorkshopActions } from "./workshop_project_actions.js";

describe("Workshop project action resolution", () => {
  it("includes published action overlays from sibling resources in the same project", async () => {
    const baseRegistry = actionRegistry([actionType("global.action")]);
    const actions = {
      registry: () => baseRegistry,
      registryForScope: () => baseRegistry
    } as unknown as PlatformActionService;
    const filters: unknown[] = [];
    const foundryConfig = {
      listPublishedDrafts: async (request: unknown) => {
        filters.push(request);
        return (request as { kind?: string }).kind === "action_type"
          ? [publishedActionDraft()]
          : [];
      }
    } as unknown as PlatformFoundryConfigService;

    const resolved = await projectScopedWorkshopActions({
      actions,
      foundryConfig,
      projectId: "project-one"
    });

    assert.deepEqual(resolved?.registry().actionTypes.map((action) => action.id), [
      "global.action",
      "project.action"
    ]);
    assert.equal(filters.length, 2);
    for (const filter of filters as Array<{ projectId?: string; resourceId?: string }>) {
      assert.equal(filter.projectId, "project-one");
      assert.equal(filter.resourceId, undefined);
    }
  });
});

function actionRegistry(actionTypes: ActionTypeDefinition[]): ActionTypeRegistryResponse {
  return {
    ok: true,
    kind: "action_type_registry",
    generatedAt: "2026-07-14T00:00:00.000Z",
    version: "test-v1",
    summary: {
      actionTypes: actionTypes.length,
      approvalRequired: actionTypes.filter((action) => action.approvalRequired).length,
      executorV0Supported: actionTypes.filter((action) => action.executor?.supported).length,
      blocked: actionTypes.filter((action) => !action.executor?.supported).length,
      roleProtected: 0,
      markingProtected: 0
    },
    actionTypes,
    configuration: {
      configured: true,
      root: "test",
      mode: "configured_overlay",
      files: [],
      validation: { ok: true, errors: [], warnings: [] }
    },
    governance: {
      configurable: true,
      versionedDefinitions: true,
      approvalRequiredForChanges: true,
      roleBasedAuthorization: true,
      markingBasedAuthorization: true,
      notes: []
    },
    gaps: [],
    nextActions: []
  };
}

function actionType(id: string): ActionTypeDefinition {
  return {
    id,
    version: "1",
    title: id,
    description: id,
    operation: id,
    objectTypes: ["Document"],
    ontology: {
      primaryObjectType: "Document",
      affectedObjectTypes: ["Document"],
      effectObjectTypes: []
    },
    riskLevel: "low",
    executionMode: "proposal_only",
    approvalRequired: true,
    realWriteEnvironmentFlag: "TEST_ACTION_WRITES_ENABLED",
    parameters: [],
    validationRules: [],
    effects: [],
    requiredToolboxes: [],
    executor: { name: "test", supported: false, notes: [] },
    guardrails: []
  };
}

function publishedActionDraft(): FoundryConfigDraftRecord {
  return {
    draftId: "project-action-draft",
    kind: "action_type",
    title: "Project action",
    status: "published",
    createdAt: "2026-07-14T00:00:00.000Z",
    updatedAt: "2026-07-14T00:00:01.000Z",
    createdBy: "tester",
    publishedAt: "2026-07-14T00:00:01.000Z",
    publishedVersion: "v1",
    projectId: "project-one",
    resourceId: "action-resource",
    resourceType: "action-type",
    payload: {
      ...actionType("project.action"),
      projectId: "project-one",
      resourceId: "action-resource",
      resourceType: "action-type"
    },
    notes: []
  };
}
