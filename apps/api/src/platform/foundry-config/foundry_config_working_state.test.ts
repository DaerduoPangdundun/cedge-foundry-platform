import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  OntologyObjectTypeDefinition,
  OntologyRegistryResponse
} from "#shared/ontology";
import type { ActionTypeRegistryResponse } from "#shared/actions";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import {
  createFoundryConfigDraft,
  createObjectTypeDeleteDraft,
  getOntologyWorkingStateHistory,
  listOntologyWorkingStates,
  publishFoundryConfigDraft,
  rebaseOntologyWorkingState,
  reviseObjectTypeDraft,
  reviewOntologyWorkingStateResource,
  resolveOntologyWorkingStateConflicts,
  saveOntologySchemaMigrationPlan,
  requestFoundryConfigDraftReview,
  validateFoundryConfigDraft
} from "./foundry_config.js";

const TEST_TENANT = {
  organizationId: "org-working-state",
  spaceId: "space-working-state"
};

describe("Foundry Config ontology working state transactions", () => {
  it("revises an existing object type draft without creating a second working state", async () => {
    const persistence = createMemoryPlatformPersistence();
    const storage = { namespace: "working-state-object-revision" };
    const published = objectType("Asset", "Asset");
    const registry = ontologyRegistry("ontology-v1", [published]);
    const context = { ontology: () => registry, tenant: TEST_TENANT };
    const created = await createFoundryConfigDraft("unused", {
      kind: "ontology_object_type",
      title: "Asset",
      createdBy: "author-1",
      projectId: "project-one",
      payload: { ...published, icon: "cube" }
    }, storage, persistence, context);

    const revised = await reviseObjectTypeDraft("unused", created.draft.draftId, {
      title: "Asset",
      actor: "author-1",
      expectedRevision: created.draft.revision,
      objectType: { ...published, icon: "document", iconColor: "#2d72d2" }
    }, storage, persistence, context, { projectId: "project-one" });
    const workingStates = await listOntologyWorkingStates(
      "unused",
      { projectId: "project-one" },
      storage,
      persistence,
      context
    );

    assert.equal(revised.draft.draftId, created.draft.draftId);
    assert.equal(revised.draft.revision, 2);
    assert.equal(revised.draft.payload.icon, "document");
    assert.equal(revised.draft.validation?.ok, true);
    assert.equal(workingStates.workingStates.length, 1);
  });

  it("does not create an active object type deletion draft", async () => {
    const persistence = createMemoryPlatformPersistence();
    const storage = { namespace: "working-state-active-delete" };
    const registry = ontologyRegistry("ontology-v1", [objectType("Part", "Part")]);
    registry.objectTypes[0]!.developmentStatus = "active";
    const context = {
      ontology: () => registry,
      tenant: TEST_TENANT,
      objectIndex: {
        read: async () => ({ state: { status: "ready" as const }, objectTypes: { Part: 0 } })
      }
    };

    await assert.rejects(
      () => createObjectTypeDeleteDraft("unused", "Part", {
        createdBy: "author-1",
        projectId: "project-one"
      }, storage, persistence, context),
      (error) => error instanceof Error
        && "status" in error
        && (error as { status?: number }).status === 409
        && /preflight failed/.test(error.message)
    );
  });

  it("uses tenant-specific mutation and advisory lock keys", async () => {
    const persistence = createMemoryPlatformPersistence();
    const lockKeys: string[] = [];
    persistence.withAdvisoryLock = async (key, task) => {
      lockKeys.push(key);
      return task();
    };
    const storage = { namespace: "working-state-tenant-locks" };
    const registry = ontologyRegistry("ontology-v1", []);
    const tenantA = { organizationId: "org-a", spaceId: "space-a" };
    const tenantB = { organizationId: "org-b", spaceId: "space-b" };
    const contextA = { ontology: () => registry, tenant: tenantA };
    const contextB = { ontology: () => registry, tenant: tenantB };
    const createdA = await createFoundryConfigDraft("unused", {
      kind: "ontology_object_type",
      title: "Tenant A asset",
      createdBy: "author-a",
      projectId: "project-a",
      payload: objectType("AssetA", "Asset A") as unknown as Record<string, unknown>
    }, storage, persistence, contextA);
    const createdB = await createFoundryConfigDraft("unused", {
      kind: "ontology_object_type",
      title: "Tenant B asset",
      createdBy: "author-b",
      projectId: "project-b",
      payload: objectType("AssetB", "Asset B") as unknown as Record<string, unknown>
    }, storage, persistence, contextB);

    await validateFoundryConfigDraft("unused", createdA.draft.draftId, storage, persistence, contextA, tenantA);
    await validateFoundryConfigDraft("unused", createdB.draft.draftId, storage, persistence, contextB, tenantB);

    assert.equal(lockKeys.length, 2);
    assert.notEqual(lockKeys[0], lockKeys[1]);
    assert.match(lockKeys[0]!, /org-a/);
    assert.match(lockKeys[1]!, /org-b/);
  });

  it("persists a reviewed schema migration plan before a breaking proposal can enter review", async () => {
    const persistence = createMemoryPlatformPersistence();
    const storage = { namespace: "working-state-schema-migration" };
    const basePart = {
      ...objectType("Part", "Part"),
      projectId: "project-one",
      projectBinding: { projectId: "project-one" }
    };
    const nextPart = {
      ...basePart,
      properties: basePart.properties.filter((property) => property.id !== "name")
    };
    const registry = ontologyRegistry("ontology-v1", [basePart]);
    const context = { ontology: () => registry, tenant: TEST_TENANT };
    const created = await createFoundryConfigDraft("unused", {
      kind: "ontology_object_type",
      title: "Remove Part name",
      createdBy: "author-1",
      projectId: "project-one",
      payload: nextPart as unknown as Record<string, unknown>
    }, storage, persistence, context);

    const blocked = await validateFoundryConfigDraft(
      "unused",
      created.draft.draftId,
      storage,
      persistence,
      context
    );
    assert.equal(blocked.validation.ok, false);
    assert.match(blocked.validation.errors.join("\n"), /schema migration plan is required/);
    await assert.rejects(
      () => requestFoundryConfigDraftReview(
        "unused",
        created.draft.draftId,
        { actor: "author-1", expectedRevision: blocked.draft.revision },
        storage,
        persistence,
        context
      ),
      /validation failed/
    );

    const state = (await listOntologyWorkingStates(
      "unused",
      { projectId: "project-one" },
      storage,
      persistence,
      context
    )).workingStates.find((candidate) => candidate.workingStateId === created.draft.draftId)!;
    assert.equal(state.breakingChanges[0]?.code, "property_removed");
    const planned = await saveOntologySchemaMigrationPlan(
      "unused",
      created.draft.draftId,
      {
        actor: "author-1",
        expectedRevision: blocked.draft.revision,
        instructions: [{
          changeId: state.breakingChanges[0]!.changeId,
          strategy: "drop_property_edits",
          justification: "The property is retired after consumers moved to the replacement object view."
        }]
      },
      storage,
      persistence,
      context
    );
    assert.equal(planned.workingState.mergeChecks.schemaMigrations, "passed");
    assert.equal(planned.workingState.phase, "draft");

    const validated = await validateFoundryConfigDraft(
      "unused",
      created.draft.draftId,
      storage,
      persistence,
      context
    );
    assert.equal(validated.validation.ok, true);
    const review = await requestFoundryConfigDraftReview(
      "unused",
      created.draft.draftId,
      { actor: "author-1", expectedRevision: validated.draft.revision },
      storage,
      persistence,
      context
    );
    assert.equal(review.draft.status, "in_review");

    const replanned = await saveOntologySchemaMigrationPlan(
      "unused",
      created.draft.draftId,
      {
        actor: "author-1",
        expectedRevision: review.draft.revision,
        instructions: planned.workingState.schemaMigrationPlan!.instructions
      },
      storage,
      persistence,
      context
    );
    assert.equal(replanned.workingState.phase, "draft");
    assert.equal(replanned.workingState.proposal, undefined);

    const history = await getOntologyWorkingStateHistory(
      "unused",
      created.draft.draftId,
      { limit: 100 },
      storage,
      persistence,
      context
    );
    assert.equal(history.events.filter((event) => event.eventType === "ontology_working_state.schema_migration_plan_saved").length, 2);
  });

  it("requires safe rebase before a stale working state can return to review and publish", async () => {
    const persistence = createMemoryPlatformPersistence();
    const storage = { namespace: "working-state-rebase" };
    let registry = ontologyRegistry("ontology-v1", [objectType("Part", "Part")]);
    const context = { ontology: () => registry, tenant: TEST_TENANT };
    const created = await createFoundryConfigDraft("unused", {
      kind: "ontology_object_type",
      title: "Update Part",
      createdBy: "author-1",
      projectId: "project-one",
      payload: objectType("Part", "Updated Part") as unknown as Record<string, unknown>
    }, storage, persistence, context);

    await assert.rejects(
      () => publishFoundryConfigDraft("unused", created.draft.draftId, { actor: "reviewer-1" }, storage, persistence, context),
      /must be in_review before publish/
    );

    registry = ontologyRegistry("ontology-v2", [
      objectType("Part", "Part"),
      objectType("Order", "Order")
    ]);
    const staleValidation = await validateFoundryConfigDraft(
      "unused",
      created.draft.draftId,
      storage,
      persistence,
      context
    );
    assert.equal(staleValidation.validation.ok, false);
    assert.equal(staleValidation.draft.ontologyWorkingState?.conflicts?.[0]?.code, "base_version_stale");

    const rebased = await rebaseOntologyWorkingState(
      "unused",
      created.draft.draftId,
      { actor: "author-1", expectedRevision: staleValidation.draft.revision },
      storage,
      persistence,
      context
    );
    assert.equal(rebased.workingState.baseVersion, "ontology-v2");
    assert.equal(rebased.workingState.phase, "draft");
    assert.equal(rebased.workingState.conflicts.length, 0);

    const validated = await validateFoundryConfigDraft(
      "unused",
      created.draft.draftId,
      storage,
      persistence,
      context
    );
    assert.equal(validated.validation.ok, true);
    assert.equal(validated.draft.status, "validated");

    const review = await requestFoundryConfigDraftReview(
      "unused",
      created.draft.draftId,
      { actor: "author-1", expectedRevision: validated.draft.revision },
      storage,
      persistence,
      context
    );
    assert.equal(review.draft.status, "in_review");

    await assert.rejects(
      () => publishFoundryConfigDraft(
        "unused",
        created.draft.draftId,
        { actor: "merger-1", expectedRevision: review.draft.revision },
        storage,
        persistence,
        context
      ),
      /every resource policy and merge check passes/
    );
    await assert.rejects(
      () => reviewOntologyWorkingStateResource(
        "unused",
        created.draft.draftId,
        {
          actor: "author-1",
          resource: review.draft.ontologyWorkingState!.affectedResources[0]!,
          decision: "approved",
          expectedRevision: review.draft.revision
        },
        storage,
        persistence,
        context
      ),
      /cannot approve or reject their own/
    );

    const rejected = await reviewOntologyWorkingStateResource(
      "unused",
      created.draft.draftId,
      {
        actor: "reviewer-1",
        resource: review.draft.ontologyWorkingState!.affectedResources[0]!,
        decision: "rejected",
        expectedRevision: review.draft.revision
      },
      storage,
      persistence,
      context
    );
    assert.equal(rejected.workingState.mergeChecks.approvals, "failed");

    const resourceReview = await reviewOntologyWorkingStateResource(
      "unused",
      created.draft.draftId,
      {
        actor: "reviewer-1",
        resource: review.draft.ontologyWorkingState!.affectedResources[0]!,
        decision: "approved",
        expectedRevision: rejected.workingState.revision
      },
      storage,
      persistence,
      context
    );
    assert.equal(resourceReview.workingState.mergeChecks.approvals, "passed");

    const published = await publishFoundryConfigDraft(
      "unused",
      created.draft.draftId,
      { actor: "merger-1", expectedRevision: resourceReview.workingState.revision },
      storage,
      persistence,
      context
    );
    assert.equal(published.draft.status, "published");
    assert.equal(published.materializationStatus, "refresh_pending");
    assert.deepEqual(published.warnings, ["Ontology overlay refresh handler is unavailable"]);
    assert.equal(published.draft.review?.approvedBy, "reviewer-1");
    assert.equal(typeof published.draft.review?.approvedAt, "string");

    const history = await getOntologyWorkingStateHistory(
      "unused",
      created.draft.draftId,
      { limit: 100 },
      storage,
      persistence,
      context
    );
    assert.deepEqual(
      history.events
        .map((event) => event.eventType)
        .filter((eventType) => eventType.startsWith("ontology_working_state.resource_") || eventType === "draft.published"),
      [
        "ontology_working_state.resource_rejected",
        "ontology_working_state.resource_approved",
        "draft.published"
      ]
    );
    assert.equal(history.events.find((event) => event.eventType === "draft.published")?.payload.actor, "merger-1");
  });

  it("blocks automatic rebase when the affected resource changed", async () => {
    const persistence = createMemoryPlatformPersistence();
    const storage = { namespace: "working-state-conflict" };
    let registry = ontologyRegistry("ontology-v1", [objectType("Part", "Part")]);
    const context = { ontology: () => registry, tenant: TEST_TENANT };
    const created = await createFoundryConfigDraft("unused", {
      kind: "ontology_object_type",
      title: "Update Part",
      createdBy: "author-1",
      payload: objectType("Part", "My Part change") as unknown as Record<string, unknown>
    }, storage, persistence, context);

    registry = ontologyRegistry("ontology-v2", [objectType("Part", "Changed elsewhere")]);
    await assert.rejects(
      () => rebaseOntologyWorkingState(
        "unused",
        created.draft.draftId,
        { actor: "author-1", expectedRevision: created.draft.revision },
        storage,
        persistence,
        context
      ),
      (error: unknown) => {
        assert.equal((error as { status?: number }).status, 409);
        assert.match((error as Error).message, /cannot be automatically rebased/);
        return true;
      }
    );

    const resolved = await resolveOntologyWorkingStateConflicts(
      "unused",
      created.draft.draftId,
      {
        actor: "resolver-1",
        expectedRevision: created.draft.revision,
        resolutions: [{
          resource: created.draft.ontologyWorkingState!.affectedResources[0]!,
          strategy: "use_main"
        }]
      },
      storage,
      persistence,
      context
    );
    assert.equal(resolved.workingState.phase, "draft");
    assert.equal(resolved.workingState.baseVersion, "ontology-v2");
    assert.equal(resolved.workingState.conflicts.length, 0);
    assert.equal(resolved.workingState.changes.label, "Changed elsewhere");
    const history = await getOntologyWorkingStateHistory(
      "unused",
      created.draft.draftId,
      { limit: 100 },
      storage,
      persistence,
      context
    );
    assert.equal(history.events.at(-1)?.eventType, "ontology_working_state.conflicts_resolved");
  });

  it("forces action type drafts through protected ontology working states", async () => {
    const persistence = createMemoryPlatformPersistence();
    const storage = { namespace: "working-state-actions" };
    const registry = ontologyRegistry("ontology-v1", []);
    const actions = actionRegistry("actions-v1", []);
    const context = {
      ontology: () => registry,
      actions: () => actions,
      tenant: TEST_TENANT
    };
    const created = await createFoundryConfigDraft("unused", {
      kind: "action_type",
      title: "Create part",
      createdBy: "author-1",
      projectId: "project-one",
      payload: {
        id: "create_part",
        title: "Create part",
        description: "Create a governed part proposal",
        actionKind: "create",
        executionMode: "proposal_only",
        parameters: [],
        effects: []
      }
    }, storage, persistence, context);

    assert.equal(created.draft.ontologyWorkingState?.baseVersion, "actions-v1");
    assert.equal(created.draft.ontologyWorkingState?.affectedResources[0]?.kind, "action_type");
    assert.equal(created.draft.ontologyWorkingState?.protectionPolicies?.[0]?.protected, true);
    const states = await listOntologyWorkingStates("unused", { projectId: "project-one" }, storage, persistence, context);
    assert.deepEqual(states.workingStates.map((state) => state.draftKind), ["action_type"]);
    await assert.rejects(
      () => publishFoundryConfigDraft("unused", created.draft.draftId, { actor: "author-1" }, storage, persistence, context),
      /must be in_review before publish/
    );

    const review = await requestFoundryConfigDraftReview(
      "unused",
      created.draft.draftId,
      { actor: "author-1", expectedRevision: created.draft.revision },
      storage,
      persistence,
      context
    );
    const resourceReview = await reviewOntologyWorkingStateResource(
      "unused",
      created.draft.draftId,
      {
        actor: "reviewer-1",
        resource: review.draft.ontologyWorkingState!.affectedResources[0]!,
        decision: "approved",
        expectedRevision: review.draft.revision
      },
      storage,
      persistence,
      context
    );
    const published = await publishFoundryConfigDraft(
      "unused",
      created.draft.draftId,
      { actor: "merger-1", expectedRevision: resourceReview.workingState.revision },
      storage,
      persistence,
      context
    );

    assert.equal(published.draft.status, "published");
    assert.equal(await persistence.ontologyDefinitions?.getActiveVersion?.("working-state-actions"), null);
    assert.deepEqual(
      await persistence.materializations?.listMaterializationJobs("working-state-actions"),
      []
    );
  });
});

function objectType(id: string, label: string): OntologyObjectTypeDefinition {
  return {
    id,
    label,
    description: `${label} description`,
    category: "business",
    primaryKey: "id",
    displayField: "name",
    dataSources: [],
    properties: [
      { id: "id", label: "ID", type: "string", required: true },
      { id: "name", label: "Name", type: "string" }
    ],
    tools: []
  };
}

function ontologyRegistry(version: string, objectTypes: OntologyObjectTypeDefinition[]): OntologyRegistryResponse {
  return {
    ok: true,
    kind: "ontology_registry",
    generatedAt: "2026-07-17T00:00:00.000Z",
    version,
    summary: {
      nodeTypes: objectTypes.length,
      linkTypes: 0,
      dataSources: 0,
      queryPatterns: 0,
      implementedLinks: 0,
      sampleNodes: 0
    },
    objectTypes,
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

function actionRegistry(version: string, actionTypes: Record<string, unknown>[]): ActionTypeRegistryResponse {
  return {
    ok: true,
    kind: "action_type_registry",
    generatedAt: "2026-07-17T00:00:00.000Z",
    version,
    summary: {
      actionTypes: actionTypes.length,
      executorV0Supported: 0,
      blocked: 0,
      approvalRequired: actionTypes.length,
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
  } as unknown as ActionTypeRegistryResponse;
}
