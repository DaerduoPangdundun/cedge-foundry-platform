import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  OntologyObjectTypeDefinition,
  OntologyRegistryResponse
} from "#shared/ontology";
import type { ActionTypeRegistryResponse } from "#shared/actions";
import type { FoundryConfigDraftRecord } from "#shared/foundry-config";
import {
  applyOntologySchemaMigrationPlan,
  applyOntologyWorkingStateResourceReview,
  applyOntologyWorkingStateValidationGate,
  createOntologyWorkingStateMetadata,
  evaluateOntologyWorkingStateConflicts,
  ontologyWorkingStateFromDraft,
  ontologySchemaBreakingChanges,
  reconcileOntologyWorkingStateDraft,
  rebasedOntologyWorkingStateMetadata,
  resolveOntologyWorkingStateDraftConflicts
} from "./ontology_working_state_model.js";

describe("ontology working state model", () => {
  it("captures affected resources against the authoritative ontology version", () => {
    const registry = ontologyRegistry("ontology-v1", [objectType("Part", "Part")]);
    const metadata = createOntologyWorkingStateMetadata("ontology_object_type", objectType("Part", "Updated Part") as unknown as Record<string, unknown>, registry);

    assert.equal(metadata.baseVersion, "ontology-v1");
    assert.deepEqual(metadata.affectedResources, [{ kind: "object_type", id: "Part", label: "Updated Part" }]);
    assert.equal(metadata.baseSnapshots[0]?.exists, true);
    assert.equal(metadata.baseSnapshots[0]?.value?.label, "Part");
    assert.deepEqual(evaluateOntologyWorkingStateConflicts(metadata, registry), []);
  });

  it("requires explicit safe rebase when only the ontology version advanced", () => {
    const base = ontologyRegistry("ontology-v1", [objectType("Part", "Part")]);
    const current = ontologyRegistry("ontology-v2", [
      objectType("Part", "Part"),
      objectType("Order", "Order")
    ]);
    const metadata = createOntologyWorkingStateMetadata("ontology_object_type", objectType("Part", "Updated Part") as unknown as Record<string, unknown>, base);
    const conflicts = evaluateOntologyWorkingStateConflicts(metadata, current);

    assert.equal(conflicts.length, 1);
    assert.equal(conflicts[0]?.code, "base_version_stale");

    const rebased = rebasedOntologyWorkingStateMetadata(metadata, current, undefined, "reviewer-1", "2026-07-17T01:00:00.000Z");
    assert.equal(rebased.baseVersion, "ontology-v2");
    assert.equal(rebased.rebasedBy, "reviewer-1");
    assert.deepEqual(evaluateOntologyWorkingStateConflicts(rebased, current), []);
  });

  it("blocks automatic rebase and validation when an affected resource changed", () => {
    const base = ontologyRegistry("ontology-v1", [objectType("Part", "Part")]);
    const current = ontologyRegistry("ontology-v2", [objectType("Part", "Part changed elsewhere")]);
    const metadata = createOntologyWorkingStateMetadata("ontology_object_type", objectType("Part", "My Part change") as unknown as Record<string, unknown>, base);
    const draft = draftRecord(metadata);
    const gated = applyOntologyWorkingStateValidationGate(draft, {
      ok: true,
      checkedAt: "2026-07-17T01:00:00.000Z",
      errors: [],
      warnings: []
    }, current);

    assert.equal(gated.validation.ok, false);
    assert.equal(gated.draft.ontologyWorkingState?.conflicts?.[0]?.code, "resource_modified");
    assert.deepEqual(gated.draft.ontologyWorkingState?.conflicts?.[0]?.fieldPaths, ["description", "label"]);
    assert.match(gated.validation.errors[0] ?? "", /resource_modified/);
  });

  it("resolves every conflicted field explicitly and rebases the working payload atomically", () => {
    const base = ontologyRegistry("ontology-v1", [objectType("Part", "Part")]);
    const currentPart = { ...objectType("Part", "Part on main"), description: "Main description" };
    const current = ontologyRegistry("ontology-v2", [currentPart]);
    const workingPart = { ...objectType("Part", "Part on branch"), description: "Branch description" };
    const metadata = createOntologyWorkingStateMetadata("ontology_object_type", workingPart as unknown as Record<string, unknown>, base);
    const draft = draftRecord(metadata, workingPart as unknown as Record<string, unknown>);
    const conflicts = evaluateOntologyWorkingStateConflicts(metadata, current);
    assert.deepEqual(conflicts[0]?.fieldPaths, ["description", "label"]);
    const resolution = {
      resource: metadata.affectedResources[0]!,
      fieldResolutions: [
        { fieldPath: "description", strategy: "custom" as const, value: "Reviewed description" },
        { fieldPath: "label", strategy: "use_main" as const }
      ]
    };

    assert.throws(
      () => resolveOntologyWorkingStateDraftConflicts(
        draft,
        current,
        undefined,
        [resolution, resolution],
        "resolver-1",
        "2026-07-17T01:30:00.000Z"
      ),
      /exactly one resolution is required/
    );

    const resolved = resolveOntologyWorkingStateDraftConflicts(
      draft,
      current,
      undefined,
      [resolution],
      "resolver-1",
      "2026-07-17T01:30:00.000Z"
    );

    assert.equal(resolved.payload.label, "Part on main");
    assert.equal(resolved.payload.description, "Reviewed description");
    assert.equal(resolved.ontologyWorkingState?.baseVersion, "ontology-v2");
    assert.deepEqual(evaluateOntologyWorkingStateConflicts(resolved.ontologyWorkingState!, current), []);
    assert.equal(resolved.ontologyWorkingState?.lastConflictResolutions?.[0]?.resolvedBy, "resolver-1");
  });

  it("isolates same-id resources by project scope", () => {
    const base = ontologyRegistry("ontology-v1", [
      objectType("Part", "Global Part"),
      { ...objectType("Part", "Project Part"), projectId: "project-one" }
    ]);
    const metadata = createOntologyWorkingStateMetadata("ontology_object_type", {
      ...objectType("Part", "My Project Part"),
      projectId: "project-one"
    } as unknown as Record<string, unknown>, base);

    assert.equal(metadata.affectedResources[0]?.projectId, "project-one");
    const unrelatedGlobalChange = ontologyRegistry("ontology-v2", [
      objectType("Part", "Global Part changed"),
      { ...objectType("Part", "Project Part"), projectId: "project-one" }
    ]);
    assert.equal(evaluateOntologyWorkingStateConflicts(metadata, unrelatedGlobalChange)[0]?.code, "base_version_stale");

    const projectChange = ontologyRegistry("ontology-v2", [
      objectType("Part", "Global Part"),
      { ...objectType("Part", "Project Part changed"), projectId: "project-one" }
    ]);
    assert.equal(evaluateOntologyWorkingStateConflicts(metadata, projectChange)[0]?.code, "resource_modified");
  });

  it("inherits an unscoped canonical base into a project working state without losing schema migration detection", () => {
    const canonicalPart = objectType("Part", "Canonical Part");
    const projectDraft = {
      ...canonicalPart,
      projectId: "project-one",
      properties: canonicalPart.properties.filter((property) => property.id !== "name")
    };
    const registry = ontologyRegistry("ontology-v1", [canonicalPart]);
    const metadata = createOntologyWorkingStateMetadata(
      "ontology_object_type",
      projectDraft as unknown as Record<string, unknown>,
      registry
    );
    const reconciled = reconcileOntologyWorkingStateDraft(
      draftRecord(metadata, projectDraft as unknown as Record<string, unknown>),
      registry
    );

    assert.equal(metadata.baseSnapshots[0]?.exists, true);
    assert.equal(metadata.baseSnapshots[0]?.resource.projectId, "project-one");
    assert.equal(metadata.baseSnapshots[0]?.value?.label, "Canonical Part");
    assert.equal(reconciled.ontologyWorkingState?.breakingChanges?.[0]?.code, "property_removed");
  });

  it("governs protected action types in the same project working-state model", () => {
    const registry = ontologyRegistry("ontology-v1", []);
    const baseActions = actionRegistry("actions-v1", [actionType("create_part", "Create part")]);
    const metadata = createOntologyWorkingStateMetadata("action_type", {
      ...actionType("create_part", "Create updated part"),
      projectId: "project-one"
    }, registry, baseActions);

    assert.equal(metadata.baseVersion, "actions-v1");
    assert.deepEqual(metadata.affectedResources.map((resource) => [resource.kind, resource.id]), [["action_type", "create_part"]]);
    assert.equal(metadata.protectionPolicies?.[0]?.protected, true);
    assert.equal(evaluateOntologyWorkingStateConflicts(metadata, registry, baseActions).length, 0);

    const changedActions = actionRegistry("actions-v2", [actionType("create_part", "Create part elsewhere")]);
    const conflicts = evaluateOntologyWorkingStateConflicts(metadata, registry, changedActions);
    assert.equal(conflicts[0]?.code, "resource_modified");
    assert.equal(conflicts[0]?.resource.kind, "action_type");
    assert.deepEqual(conflicts[0]?.fieldPaths, ["title"]);
  });

  it("allows publication only for a validated proposal in review", () => {
    const registry = ontologyRegistry("ontology-v1", [objectType("Part", "Part")]);
    const payload = { ...objectType("Part", "Updated Part"), projectId: "project-one" } as unknown as Record<string, unknown>;
    const metadata = createOntologyWorkingStateMetadata("ontology_object_type", payload, registry);
    const state = ontologyWorkingStateFromDraft({
      ...draftRecord(metadata, payload),
      status: "in_review",
      validation: {
        ok: true,
        checkedAt: "2026-07-17T01:00:00.000Z",
        errors: [],
        warnings: []
      },
      review: {
        requestedBy: "author-1",
        requestedAt: "2026-07-17T01:00:00.000Z",
        resourceReviews: [{
          resource: metadata.affectedResources[0]!,
          reviewer: "reviewer-1",
          decision: "approved",
          decidedAt: "2026-07-17T01:05:00.000Z"
        }]
      }
    }, registry);

    assert.equal(state.canPublish, true);
    assert.equal(state.workingVersion, "ontology-working:draft-1:r1");
    assert.equal(state.proposal?.requestedBy, "author-1");
    assert.equal(state.mergeChecks.ready, true);
  });

  it("keeps author review blocked unless an administrator-authorized override is explicit", () => {
    const registry = ontologyRegistry("ontology-v1", [objectType("Part", "Part")]);
    const payload = { ...objectType("Part", "Updated Part"), projectId: "project-one" } as unknown as Record<string, unknown>;
    const metadata = createOntologyWorkingStateMetadata("ontology_object_type", payload, registry);
    const draft = { ...draftRecord(metadata, payload), status: "in_review" as const };
    const review = {
      reviewer: "author-1",
      decision: "approved" as const,
      decidedAt: "2026-07-17T01:05:00.000Z"
    };

    assert.throws(
      () => applyOntologyWorkingStateResourceReview(draft, metadata.affectedResources[0]!, review),
      /authors cannot approve or reject/
    );
    const approved = applyOntologyWorkingStateResourceReview(
      draft,
      metadata.affectedResources[0]!,
      review,
      { allowAuthorReview: true }
    );
    assert.equal(approved.review?.resourceReviews?.[0]?.reviewer, "author-1");
    assert.equal(ontologyWorkingStateFromDraft(approved, registry).mergeChecks.approvals, "passed");
  });

  it("detects breaking object schema changes and blocks review until an exact migration plan is ready", () => {
    const basePart = { ...objectType("Part", "Part"), projectId: "project-one", developmentStatus: "active" as const };
    const nextPart = {
      ...basePart,
      properties: basePart.properties.filter((property) => property.id !== "name")
    };
    const registry = ontologyRegistry("ontology-v1", [basePart]);
    const payload = nextPart as unknown as Record<string, unknown>;
    const metadata = createOntologyWorkingStateMetadata("ontology_object_type", payload, registry);
    const draft = draftRecord(metadata, payload);
    const reconciled = reconcileOntologyWorkingStateDraft(draft, registry);
    const changes = ontologySchemaBreakingChanges(reconciled);

    assert.equal(changes.length, 1);
    assert.equal(changes[0]?.code, "property_removed");
    assert.equal(changes[0]?.propertyId, "name");
    assert.equal(changes[0]?.editImpact, "unknown");
    const blocked = applyOntologyWorkingStateValidationGate(reconciled, {
      ok: true,
      checkedAt: "2026-07-17T02:00:00.000Z",
      errors: [],
      warnings: []
    }, registry);
    assert.equal(blocked.validation.ok, false);
    assert.match(blocked.validation.errors.join("\n"), /schema migration plan is required/);
    assert.equal(ontologyWorkingStateFromDraft(blocked.draft, registry).mergeChecks.schemaMigrations, "pending");

    const planned = applyOntologySchemaMigrationPlan(reconciled, [{
      changeId: changes[0]!.changeId,
      strategy: "drop_property_edits",
      justification: "The deprecated display name is intentionally removed after downstream replacement."
    }], "migration-owner", "2026-07-17T02:05:00.000Z");
    const validated = applyOntologyWorkingStateValidationGate(planned, {
      ok: true,
      checkedAt: "2026-07-17T02:06:00.000Z",
      errors: [],
      warnings: []
    }, registry);
    const state = ontologyWorkingStateFromDraft(validated.draft, registry);
    assert.equal(validated.validation.ok, true);
    assert.equal(state.mergeChecks.schemaMigrations, "passed");
    assert.equal(state.schemaMigrationPlan?.updatedBy, "migration-owner");
  });

  it("keeps active property deletion and API-name changes blocked without a migration bypass", () => {
    const basePart: OntologyObjectTypeDefinition = {
      ...objectType("Part", "Part"),
      projectId: "project-one",
      properties: [
        { id: "id", apiName: "id", label: "ID", type: "string", required: true },
        { id: "name", apiName: "name", label: "Name", type: "string", developmentStatus: "active" as const }
      ]
    };
    const registry = ontologyRegistry("ontology-v1", [basePart]);

    const removed = { ...basePart, properties: basePart.properties.filter((property) => property.id !== "name") };
    const removedMetadata = createOntologyWorkingStateMetadata("ontology_object_type", removed as unknown as Record<string, unknown>, registry);
    const removedDraft = reconcileOntologyWorkingStateDraft(
      draftRecord(removedMetadata, removed as unknown as Record<string, unknown>),
      registry
    );
    assert.equal(ontologySchemaBreakingChanges(removedDraft)[0]?.code, "active_property_removed");
    assert.equal(ontologySchemaBreakingChanges(removedDraft)[0]?.migrationSupported, false);

    const renamed = {
      ...basePart,
      properties: basePart.properties.map((property) => property.id === "name" ? { ...property, apiName: "displayName" } : property)
    };
    const renamedMetadata = createOntologyWorkingStateMetadata("ontology_object_type", renamed as unknown as Record<string, unknown>, registry);
    const renamedDraft = reconcileOntologyWorkingStateDraft(
      draftRecord(renamedMetadata, renamed as unknown as Record<string, unknown>),
      registry
    );
    assert.equal(ontologySchemaBreakingChanges(renamedDraft)[0]?.code, "active_property_api_name_changed");
    assert.equal(ontologySchemaBreakingChanges(renamedDraft)[0]?.migrationSupported, false);
  });

  it("keeps primary-key changes blocked because online primary-key migration is unsupported", () => {
    const basePart = {
      ...objectType("Part", "Part"),
      projectId: "project-one",
      developmentStatus: "active" as const
    };
    const nextPart = { ...basePart, primaryKey: "name" };
    const registry = ontologyRegistry("ontology-v1", [basePart]);
    const metadata = createOntologyWorkingStateMetadata(
      "ontology_object_type",
      nextPart as unknown as Record<string, unknown>,
      registry
    );
    const reconciled = reconcileOntologyWorkingStateDraft(
      draftRecord(metadata, nextPart as unknown as Record<string, unknown>),
      registry
    );
    const changes = ontologySchemaBreakingChanges(reconciled);

    assert.equal(changes[0]?.code, "primary_key_changed");
    assert.equal(changes[0]?.migrationSupported, false);
    assert.throws(
      () => applyOntologySchemaMigrationPlan(reconciled, [{
        changeId: changes[0]!.changeId,
        strategy: "move_all_edits"
      }], "migration-owner", "2026-07-17T02:10:00.000Z"),
      /unsupported schema migration/
    );
  });

  it("allows an experimental object type to change its primary key before activation", () => {
    const basePart = {
      ...objectType("Part", "Part"),
      projectId: "project-one",
      developmentStatus: "experimental" as const
    };
    const nextPart = { ...basePart, primaryKey: "name" };
    const registry = ontologyRegistry("ontology-v1", [basePart]);
    const metadata = createOntologyWorkingStateMetadata(
      "ontology_object_type",
      nextPart as unknown as Record<string, unknown>,
      registry
    );
    const reconciled = reconcileOntologyWorkingStateDraft(
      draftRecord(metadata, nextPart as unknown as Record<string, unknown>),
      registry
    );

    assert.equal(
      ontologySchemaBreakingChanges(reconciled).some((change) => change.code === "primary_key_changed"),
      false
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

function actionType(id: string, title: string): Record<string, unknown> {
  return {
    id,
    title,
    projectId: "project-one",
    projectBinding: { projectId: "project-one" }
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

function draftRecord(
  ontologyWorkingState: FoundryConfigDraftRecord["ontologyWorkingState"],
  payload: Record<string, unknown> = objectType("Part", "Updated Part") as unknown as Record<string, unknown>
): FoundryConfigDraftRecord {
  return {
    draftId: "draft-1",
    kind: "ontology_object_type",
    title: "Update Part",
    status: "draft",
    revision: 1,
    createdAt: "2026-07-17T00:00:00.000Z",
    updatedAt: "2026-07-17T00:00:00.000Z",
    createdBy: "author-1",
    payload,
    ontologyWorkingState,
    notes: []
  };
}
