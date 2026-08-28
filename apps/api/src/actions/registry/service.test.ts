import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  ActionTypeDefinition,
  ActionTypeId,
  ActionTypeRegistryResponse,
  ActionTypeValidationAuditRecord,
  ActionTypeValidationRequest,
  ActionTypeValidationResponse
} from "#shared/actions";
import type { PlatformActionRegistryValidationResult } from "../validation/platform_action_registry_validation.js";
import type { PlatformActionService, PlatformFoundryConfigService } from "../../core/runtime/platform_runtime_services.js";
import type { SavedObjectSetTargetPolicy } from "../../core/runtime/runtime_env.js";
import { actionRegistryForScopeAt, actionRegistryForScopeWithOverlays, createScopedActionService } from "./service.js";
import type { FoundryConfigDraftRecord } from "../../platform/foundry-config/foundry_config_types.js";

describe("action service facade", () => {
  it("keeps project-resource action registry scope inside the runtime service contract", () => {
    const validationInputs: string[][] = [];
    const actions = actionService(actionRegistry([
      actionType("create_document"),
      actionType("update_document", "project-one"),
      actionType("create_part", "project-one", "resource-one"),
      actionType("delete_part", "project-two")
    ]), validationInputs);

    assert.deepEqual(actions.registryForScope({ projectId: "project-one" }).actionTypes.map((action) => action.id), [
      "create_document",
      "update_document",
      "create_part"
    ]);
    assert.deepEqual(actions.registryForScope({ projectId: "project-one", resourceId: "resource-one" }).actionTypes.map((action) => action.id), [
      "create_document",
      "update_document",
      "create_part"
    ]);
    assert.deepEqual(actions.registryForScope().actionTypes.map((action) => action.id), [
      "create_document"
    ]);
    assert.equal(actions.registryForScope({ scope: "all" }, {
      mode: "read",
      principal: { roles: ["operator"], permissions: [] } as any
    }).summary.actionTypes, 1);
    assert.equal(actions.registryForScope({ scope: "all" }, {
      mode: "read",
      scope: "all",
      principal: { id: "admin", permissions: ["platform.admin"] }
    }).summary.actionTypes, 4);

    const validation = actions.validateRegistryForScope({ projectId: "project-one" });
    assert.equal(validation.summary.actionTypes, 3);
    assert.deepEqual(validationInputs[0], ["create_document", "update_document", "create_part"]);
  });

  it("counts group-authorized actions as principal protected", () => {
    const groupProtected = {
      ...actionType("group_protected_action"),
      authorization: {
        allowedGroups: ["operations"],
        approvalGroups: ["operations-approvers"]
      }
    } satisfies ActionTypeDefinition;
    const actions = actionService(actionRegistry([groupProtected]));

    assert.equal(actions.registryForScope().summary.roleProtected, 1);
  });

  it("validates action requests only after scoped action visibility is resolved", async () => {
    const calls: ActionTypeValidationRequest[] = [];
    const actions = actionService(actionRegistry([
      actionType("update_document", "project-one"),
      actionType("delete_document", "project-two")
    ]), [], calls);

    assert.equal(actions.getForScope("delete_document", { projectId: "project-one" }), null);
    await assert.rejects(
      actions.validateRequest("delete_document", { target: "DOC-123" }, {
        scope: { projectId: "project-one" },
        targetPolicy: targetPolicy(false)
      }),
      { message: "action type not found in requested project scope", status: 404 }
    );
    assert.equal(calls.length, 0);

    const result = await actions.validateRequest("update_document", { target: "DOC-123" }, {
      scope: { projectId: "project-one" },
      targetPolicy: targetPolicy(false)
    });
    assert.equal(result.status, 200);
    assert.equal(result.body.targetPolicy.requireSavedObjectSet, false);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].targetValidation?.summary.targetKind, "free_text");
  });

  it("prefers the most specific scoped action when the same id exists in multiple projects or resources", async () => {
    const calls: ActionTypeValidationRequest[] = [];
    const actions = actionService(actionRegistry([
      actionType("upsert_order"),
      actionType("upsert_order", "project-one"),
      actionType("upsert_order", "project-one", "resource-one"),
      actionType("upsert_order", "project-one", "resource-two"),
      actionType("upsert_order", "project-two")
    ]), [], calls);

    assert.equal(actions.getForScope("upsert_order")?.projectBinding, undefined);
    assert.equal(actions.getForScope("upsert_order", { projectId: "project-one" })?.projectBinding?.projectId, "project-one");
    assert.equal(actions.getForScope("upsert_order", { projectId: "project-one" })?.projectBinding?.resourceId, undefined);
    assert.equal(
      actions.getForScope("upsert_order", { projectId: "project-one", resourceId: "resource-one" })?.projectBinding?.resourceId,
      "resource-one"
    );
    assert.equal(
      actions.getForScope("upsert_order", { projectId: "project-one", resourceId: "resource-two" })?.projectBinding?.resourceId,
      "resource-two"
    );

    const result = await actions.validateRequest("upsert_order", { target: "ORDER-123" }, {
      scope: { projectId: "project-one", resourceId: "resource-two" },
      targetPolicy: targetPolicy(false)
    });
    assert.equal(result.status, 200);
    assert.equal(result.body.actionType.projectBinding?.resourceId, "resource-two");
    assert.equal(calls.length, 1);
  });

  it("loads published Foundry Config action overlays across published-draft cursor pages", async () => {
    const actions = actionService(actionRegistry([]));
    const observedPublishedOptions: Array<Parameters<NonNullable<PlatformFoundryConfigService["listPublishedDrafts"]>>[0]> = [];
    const publishedDrafts = Array.from({ length: 501 }, (_, index) => foundryConfigActionDraft(index));
    const foundryConfig = {
      listDrafts: async () => {
        throw new Error("action overlays must not read capped Foundry Config draft lists");
      },
      listPublishedDrafts: async (options) => {
        observedPublishedOptions.push(options);
        if (options.kind === "ontology") return [];
        return options.cursor ? publishedDrafts.slice(500) : publishedDrafts.slice(0, 500);
      }
    } satisfies Pick<PlatformFoundryConfigService, "listDrafts" | "listPublishedDrafts">;

    const result = await actionRegistryForScopeWithOverlays({
      actions,
      foundryConfig: foundryConfig as unknown as PlatformFoundryConfigService
    }, { projectId: "project-one" });

    assert.equal(result.overlaysApplied, true);
    assert.equal(result.registry.actionTypes.length, 501);
    assert.equal(result.registry.actionTypes.at(-1)?.id, "overlay_action_500");
    assert.deepEqual(result.registry.actionTypes[0]?.authorization, {
      allowedRoles: ["maritime_operator", "maritime_approver"],
      allowedGroups: [],
      approvalRoles: ["maritime_approver"],
      approvalGroups: [],
      deniedRoles: ["external_observer"],
      requiredActorMarkings: ["project:singapore-maritime"],
      allowedObjectMarkings: ["project:singapore-maritime"],
      blockedObjectMarkings: ["restricted:navigation-authority"],
      notes: ["Foundry Config authorization must survive overlay publication."]
    });
    assert.equal(result.registry.actionTypes[0]?.preflight?.id, "document_review_v1");
    assert.equal(result.registry.actionTypes[0]?.preflight?.model?.training?.labelObjectTypeId, "DocumentReviewLabel");
    assert.deepEqual(result.registry.actionTypes[0]?.preflight?.model?.training?.allowedLabelValues, ["approved", "rejected"]);
    assert.equal(observedPublishedOptions.filter((options) => options.kind === "ontology").length, 1);
    assert.deepEqual(observedPublishedOptions
      .filter((options) => options.kind === "action_type")
      .map((options) => ({ limit: options.limit, projectId: options.projectId, hasCursor: Boolean(options.cursor) })), [
      { limit: 500, projectId: "project-one", hasCursor: false },
      { limit: 500, projectId: "project-one", hasCursor: true }
    ]);
  });

  it("uses the latest resource-owned publication as the canonical project Action identity", async () => {
    const legacy = foundryConfigActionDraft(1);
    legacy.draftId = "legacy-project-action";
    legacy.publishedAt = "2026-07-03T00:01:00.000Z";
    legacy.payload = { ...legacy.payload, id: "request_readiness", version: "1.6.0", title: "Legacy project action" };
    const governed = foundryConfigActionDraft(2);
    governed.draftId = "governed-resource-action";
    governed.publishedAt = "2026-07-03T00:02:00.000Z";
    governed.resourceId = "sg-maritime-actions";
    governed.resourceType = "action-type";
    governed.payload = { ...governed.payload, id: "request_readiness", version: "1.7.0", title: "Governed resource action" };
    const foundryConfig = {
      listPublishedDrafts: async (options) => options.kind === "ontology" ? [] : [legacy, governed]
    } satisfies Pick<PlatformFoundryConfigService, "listPublishedDrafts">;

    const project = await actionRegistryForScopeWithOverlays({
      actions: actionService(actionRegistry([actionType("request_readiness", "project-one")])),
      foundryConfig: foundryConfig as unknown as PlatformFoundryConfigService
    }, { projectId: "project-one" });
    assert.deepEqual(project.registry.actionTypes.map((action) => ({
      id: action.id,
      version: action.version,
      resourceId: action.projectBinding?.resourceId
    })), [{ id: "request_readiness", version: "1.7.0", resourceId: "sg-maritime-actions" }]);

    const exact = await actionRegistryForScopeWithOverlays({
      actions: actionService(actionRegistry([actionType("request_readiness", "project-one")])),
      foundryConfig: foundryConfig as unknown as PlatformFoundryConfigService
    }, { projectId: "project-one", resourceId: "sg-maritime-actions", resourceType: "action-type" });
    assert.equal(exact.registry.actionTypes.length, 1);
    assert.equal(exact.registry.actionTypes[0]?.version, "1.7.0");
  });

  it("removes actions named by published ontology deletion proposals", async () => {
    const actions = actionService(actionRegistry([
      actionType("keep_action", "project-one"),
      actionType("delete_action", "project-one")
    ]));
    const deletionDraft: FoundryConfigDraftRecord = {
      draftId: "delete-actions-proposal",
      kind: "ontology",
      title: "Delete actions",
      status: "published",
      createdAt: "2026-07-03T00:00:00.000Z",
      updatedAt: "2026-07-03T00:00:00.000Z",
      createdBy: "tester",
      publishedAt: "2026-07-03T00:01:00.000Z",
      publishedVersion: "v1",
      projectId: "project-one",
      payload: { operation: "delete", deletedActionTypes: ["delete_action"] },
      notes: []
    };
    const foundryConfig = {
      listPublishedDrafts: async (options) => options.kind === "ontology" ? [deletionDraft] : []
    } satisfies Pick<PlatformFoundryConfigService, "listPublishedDrafts">;

    const result = await actionRegistryForScopeWithOverlays({
      actions,
      foundryConfig: foundryConfig as unknown as PlatformFoundryConfigService
    }, { projectId: "project-one" });

    assert.equal(result.overlaysApplied, true);
    assert.deepEqual(result.registry.actionTypes.map((action) => action.id), ["keep_action"]);
  });

  it("allows a newer published action draft to recreate a previously deleted action", async () => {
    const actions = actionService(actionRegistry([]));
    const deletionDraft: FoundryConfigDraftRecord = {
      draftId: "delete-action-proposal",
      kind: "ontology",
      title: "Delete action",
      status: "published",
      createdAt: "2026-07-03T00:00:00.000Z",
      updatedAt: "2026-07-03T00:01:00.000Z",
      createdBy: "tester",
      publishedAt: "2026-07-03T00:01:00.000Z",
      publishedVersion: "v1",
      projectId: "project-one",
      payload: { operation: "delete", deletedActionTypes: ["recreated_action"] },
      notes: []
    };
    const recreatedDraft = foundryConfigActionDraft(0);
    recreatedDraft.draftId = "recreated-action-draft";
    recreatedDraft.title = "Recreated action";
    recreatedDraft.publishedAt = "2026-07-03T00:02:00.000Z";
    recreatedDraft.updatedAt = "2026-07-03T00:02:00.000Z";
    recreatedDraft.payload = { ...recreatedDraft.payload, id: "recreated_action", title: "Recreated action" };
    const foundryConfig = {
      listPublishedDrafts: async (options) => options.kind === "ontology" ? [deletionDraft] : [recreatedDraft]
    } satisfies Pick<PlatformFoundryConfigService, "listPublishedDrafts">;

    const result = await actionRegistryForScopeWithOverlays({
      actions,
      foundryConfig: foundryConfig as unknown as PlatformFoundryConfigService
    }, { projectId: "project-one" });

    assert.deepEqual(result.registry.actionTypes.map((action) => action.id), ["recreated_action"]);
  });

  it("reconstructs Action definitions from immutable publications without falling back to the current registry", async () => {
    const current = actionService(actionRegistry([actionType("historical_action", "project-one")]));
    const v1 = foundryConfigActionDraft(1);
    v1.draftId = "historical-action";
    v1.publishedAt = "2026-07-03T00:01:00.000Z";
    v1.publishedVersion = "v1";
    v1.payload = { ...v1.payload, id: "historical_action", version: "1", title: "Historical v1", riskLevel: "low" };
    const v2 = foundryConfigActionDraft(2);
    v2.draftId = "historical-action";
    v2.publishedAt = "2026-07-03T00:03:00.000Z";
    v2.publishedVersion = "v2";
    v2.payload = { ...v2.payload, id: "historical_action", version: "2", title: "Historical v2", riskLevel: "high" };
    const deletion: FoundryConfigDraftRecord = {
      draftId: "delete-historical-action",
      kind: "ontology",
      title: "Delete historical action",
      status: "published",
      createdAt: "2026-07-03T00:02:00.000Z",
      updatedAt: "2026-07-03T00:02:00.000Z",
      createdBy: "tester",
      publishedAt: "2026-07-03T00:02:00.000Z",
      publishedVersion: "v1",
      projectId: "project-one",
      payload: { operation: "delete", deletedActionTypes: ["historical_action"] },
      notes: []
    };
    const requests: Array<Parameters<NonNullable<PlatformFoundryConfigService["listPublishedDrafts"]>>[0]> = [];
    const foundryConfig = {
      listPublishedDrafts: async (options) => {
        requests.push(options);
        const source = options.kind === "ontology" ? [deletion] : [v2, v1];
        return source.filter((draft) => !options.publishedAtTo || draft.publishedAt! <= options.publishedAtTo);
      }
    } satisfies Pick<PlatformFoundryConfigService, "listPublishedDrafts">;

    const before = await actionRegistryForScopeAt(
      { actions: current, foundryConfig: foundryConfig as unknown as PlatformFoundryConfigService },
      { projectId: "project-one", resourceId: "workshop-one", resourceType: "runtime-workshop" },
      "2026-07-03T00:00:30Z"
    );
    const atV1 = await actionRegistryForScopeAt(
      { actions: current, foundryConfig: foundryConfig as unknown as PlatformFoundryConfigService },
      { projectId: "project-one", resourceId: "workshop-one", resourceType: "runtime-workshop" },
      "2026-07-03T00:01:30Z"
    );
    const afterDeletion = await actionRegistryForScopeAt(
      { actions: current, foundryConfig: foundryConfig as unknown as PlatformFoundryConfigService },
      { projectId: "project-one", resourceId: "workshop-one", resourceType: "runtime-workshop" },
      "2026-07-03T00:02:30Z"
    );
    const atV2 = await actionRegistryForScopeAt(
      { actions: current, foundryConfig: foundryConfig as unknown as PlatformFoundryConfigService },
      { projectId: "project-one", resourceId: "workshop-one", resourceType: "runtime-workshop" },
      "2026-07-03T00:03:30Z"
    );

    assert.deepEqual(before.registry.actionTypes, []);
    assert.equal(atV1.registry.actionTypes[0]?.title, "Historical v1");
    assert.equal(atV1.sources[0]?.publishedVersion, "v1");
    assert.deepEqual(afterDeletion.registry.actionTypes, []);
    assert.equal(atV2.registry.actionTypes[0]?.title, "Historical v2");
    assert.equal(atV2.registry.actionTypes[0]?.riskLevel, "high");
    assert.equal(requests.every((request) => Boolean(request.publishedAtTo)), true);
    assert.equal(requests.every((request) => request.projectId === "project-one" && !request.resourceId && !request.resourceType), true);
    assert.notEqual(atV1.registry.actionTypes[0]?.title, current.registryForScope({ projectId: "project-one" }).actionTypes[0]?.title);
  });
});

function actionService(
  registry: ActionTypeRegistryResponse,
  validationInputs: string[][] = [],
  calls: ActionTypeValidationRequest[] = []
): PlatformActionService {
  return createScopedActionService({
    registry: () => registry,
    validateRegistry: (registryOverride: ActionTypeRegistryResponse = registry): PlatformActionRegistryValidationResult => {
      validationInputs.push(registryOverride.actionTypes.map((action) => action.id));
      return {
        ok: true,
        generatedAt: "2026-06-03T00:00:00.000Z",
        summary: { actionTypes: registryOverride.actionTypes.length, errors: 0, warnings: 0 },
        issues: []
      };
    },
    get: (actionTypeId: ActionTypeId) => {
      const action = registry.actionTypes.find((candidate) => candidate.id === actionTypeId);
      assert.ok(action, `missing action fixture ${actionTypeId}`);
      return action;
    },
    listValidations: async (): Promise<ActionTypeValidationAuditRecord[]> => [],
    getValidation: async (): Promise<ActionTypeValidationAuditRecord> => {
      throw new Error("not used");
    },
    validate: async (actionTypeId: ActionTypeId, request: ActionTypeValidationRequest): Promise<ActionTypeValidationResponse> => {
      calls.push(request);
      return {
        ok: true,
        kind: "action_type_validation",
        generatedAt: "2026-06-03T00:00:00.000Z",
        actionType: registry.actionTypes.find((action) => action.id === actionTypeId)!,
        phase: request.phase ?? "proposal",
        target: request.target,
        executionTarget: request.executionTarget,
        targetValidation: request.targetValidation,
        evidencePackages: [],
        checks: [],
        missingParameters: [],
        missingEvidence: [],
        blockedReasons: [],
        warnings: [],
        nextActions: []
      };
    }
  });
}

function actionRegistry(actionTypes: ActionTypeDefinition[]): ActionTypeRegistryResponse {
  return {
    ok: true,
    kind: "action_type_registry",
    generatedAt: "2026-06-03T00:00:00.000Z",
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

function actionType(id: ActionTypeId, projectId?: string, resourceId?: string): ActionTypeDefinition {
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

function foundryConfigActionDraft(index: number): FoundryConfigDraftRecord {
  const id = `overlay_action_${String(index).padStart(3, "0")}`;
  return {
    draftId: id,
    kind: "action_type",
    title: id,
    status: "published",
    createdAt: "2026-07-03T00:00:00.000Z",
    updatedAt: "2026-07-03T00:00:00.000Z",
    createdBy: "tester",
    publishedAt: new Date(Date.UTC(2026, 6, 3, 0, 0, index)).toISOString(),
    publishedVersion: "v1",
    projectId: "project-one",
    payload: {
      id,
      version: "1",
      title: id,
      operation: id,
      objectTypes: ["Document"],
      ontology: {
        primaryObjectType: "Document",
        affectedObjectTypes: ["Document"],
        effectObjectTypes: []
      },
      riskLevel: "low",
      executionMode: "executor_v0",
      approvalRequired: false,
      parameters: [],
      validationRules: [],
      effects: [],
      requiredToolboxes: [],
      preflight: {
        id: "document_review_v1",
        version: "1.0.0",
        objectParameterId: "document",
        evidencePropertyIds: ["documentId", "reviewStatus"],
        evidenceRules: [{
          id: "unreviewed",
          propertyId: "reviewStatus",
          allowedValues: ["pending"],
          readyMessage: "Document is pending review.",
          blockedMessage: "Document review has already completed."
        }],
        model: {
          required: true,
          resultObjectTypeId: "DocumentReview",
          training: {
            labelObjectTypeId: "DocumentReviewLabel",
            labelPropertyId: "reviewStatus",
            labelContractVersion: "document_review_label@1.0.0",
            allowedLabelValues: ["approved", "rejected"],
            labelIdPropertyId: "labelId",
            sourceObjectIdPropertyId: "sourceObjectId",
            contractVersionPropertyId: "contractVersion",
            workflowStatusPropertyId: "workflowStatus",
            approvedWorkflowStatus: "approved",
            proposerPropertyId: "proposedBy",
            reviewerPropertyId: "reviewedBy",
            evidenceDigestPropertyId: "evidenceDigest",
            evidenceSnapshotPropertyId: "evidenceSnapshot",
            sourceObjectUpdatedAtPropertyId: "sourceUpdatedAt",
            reviewedAtPropertyId: "reviewedAt",
            minimumLabeledRecords: 2,
            minimumDistinctLabelValues: 2
          }
        }
      },
      executor: { name: "test", supported: true, notes: [] },
      authorization: {
        allowedRoles: ["maritime_operator", "maritime_approver", "maritime_operator"],
        approvalRoles: ["maritime_approver"],
        deniedRoles: ["external_observer"],
        requiredActorMarkings: ["project:singapore-maritime"],
        allowedObjectMarkings: ["project:singapore-maritime"],
        blockedObjectMarkings: ["restricted:navigation-authority"],
        notes: ["Foundry Config authorization must survive overlay publication."]
      },
      guardrails: []
    },
    notes: []
  };
}

function targetPolicy(requireSavedObjectSet: boolean): SavedObjectSetTargetPolicy {
  return {
    requireSavedObjectSet,
    source: "explicit_env",
    realWritesEnabled: false,
    configuredValue: requireSavedObjectSet,
    envFlag: "PLATFORM_REQUIRE_SAVED_OBJECT_SET_TARGETS"
  };
}
