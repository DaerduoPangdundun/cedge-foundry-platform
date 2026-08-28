import assert from "node:assert/strict";
import test from "node:test";

import {
  checkWorkshopBindingsBoundary,
  checkWorkflowLineageBoundary
} from "./platform_feature_workflow_checks.mjs";

test("checkWorkshopBindingsBoundary rejects project resources committed before Workshop records", () => {
  const errors = [];

  checkWorkshopBindingsBoundary(
    "apps/api/src/workshop/workshop.ts",
    [
      "workshop draft save requires projectId",
      "const resource = await projects.createResource(projectId, request);",
      "await persistence.writeBatch([{ kind: 'workshop-draft.upsert' }]);"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /must be prepared and committed in one batch/);
  assert.match(errors.join("\n"), /must not be committed before the Workshop record batch/);
});

test("checkWorkshopBindingsBoundary accepts the dedicated Workshop publish route module", () => {
  const errors = [];

  checkWorkshopBindingsBoundary(
    "apps/api/src/routes/workshop_publish_routes.ts",
    [
      "publishValidatedWorkshopDraft",
      "validateWorkshopDraftForPublish",
      "routeObjectSetAccessRequest",
      "objects?: PlatformObjectService",
      "ontology?: PlatformOntologyService",
      "actions?: PlatformActionService",
      "tools?: PlatformToolService"
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, []);
});

test("checkWorkshopBindingsBoundary accepts Workshop object-set orchestration behind the draft controller", () => {
  const errors = [];

  checkWorkshopBindingsBoundary(
    "apps/foundry-web/src/features/workshop/WorkshopCanonicalApp.tsx",
    [
      'import type { WorkshopPublishValidationResult } from "#shared/workshop";',
      'import { useWorkshopDraftActions } from "./controllers/useWorkshopDraftActions";',
      "const bindMissingSavedObjectSets = useWorkshopDraftActions;",
      "const publishValidation = null;",
      "const WorkshopPublishValidationPanel = null;",
      "const workshopPublishValidationFromError = null;",
      "const selectPublishedApp = null;"
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, []);
});

test("checkWorkshopBindingsBoundary rejects Workshop object variables without a saved-set boundary", () => {
  const errors = [];

  checkWorkshopBindingsBoundary(
    "apps/foundry-web/src/features/workshop/WorkshopCanonicalApp.tsx",
    [
      'import type { WorkshopPublishValidationResult } from "#shared/workshop";',
      'import type { WorkshopBindingsResponse } from "#shared/workshop";',
      "const publishValidation = null;",
      "const WorkshopPublishValidationPanel = null;",
      "const workshopPublishValidationFromError = null;",
      "const selectPublishedApp = null;"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /must be backed by saved backend ObjectSets/);
});

test("checkWorkflowLineageBoundary keeps Workshop bulk publication out of the page", () => {
  const errors = [];

  checkWorkflowLineageBoundary(
    "apps/foundry-web/src/features/workflow-lineage/app/WorkflowLineageApp.tsx",
    [
      'import type { WorkflowLineageResponse } from "#shared/workflow-lineage";',
      'import { useWorkflowLineageController } from "./controllers/useWorkflowLineageController";',
      'import { workflowLineageGraphEditSnapshot } from "./graph/history/WorkflowLineageGraphHistory";'
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, []);
});

test("checkWorkflowLineageBoundary accepts typed native transport in the feature client", () => {
  const errors = [];

  checkWorkflowLineageBoundary(
    "apps/foundry-web/src/features/workflow-lineage/client/workflowLineageClient.ts",
    [
      'import type { WorkflowLineageResponse } from "#shared/workflow-lineage";',
      'import { apiDelete, apiGet, apiPut } from "../../shared/api";',
      'import { withProjectIdQuery } from "../../shared/project-query";',
      'export function loadWorkflowLineage() { return apiGet("/api/workflow-lineage?locale="); }',
      'export function saveWorkflowLineageSettings() { return apiPut("/api/workflow-lineage/workflow"); }',
      'export function saveWorkflowLineageRelationship() { return apiPut("/api/workflow-lineage/relationships"); }',
      'export function deleteWorkflowLineageRelationship() { return apiDelete(withProjectIdQuery("/api/workflow-lineage/relationships")); }',
      'export function loadWorkflowLineageRelationshipHistory() { return apiGet(withProjectIdQuery("/api/workflow-lineage/relationships/history")); }'
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, []);
});

test("checkWorkflowLineageBoundary rejects native HTTP transport folded into the page", () => {
  const errors = [];

  checkWorkflowLineageBoundary(
    "apps/foundry-web/src/features/workflow-lineage/app/WorkflowLineageApp.tsx",
    [
      'import type { WorkflowLineageResponse } from "#shared/workflow-lineage";',
      'import { loadWorkflowLineage } from "./workflowLineageClient";',
      'apiGet(withProjectIdQuery("/api/workflow-lineage"));'
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /must not own native HTTP transport details/);
});

test("checkWorkflowLineageBoundary accepts graph-history invariants in the pure model", () => {
  const errors = [];

  checkWorkflowLineageBoundary(
    "apps/foundry-web/src/features/workflow-lineage/graph/history/WorkflowLineageGraphHistory.ts",
    [
      "const WORKFLOW_LINEAGE_GRAPH_HISTORY_LIMIT = 100;",
      "function workflowLineageGraphEditSnapshot() {}",
      "function restoredWorkflowLineageGraphEditSnapshot() { validNodeIds.has(nodeId); !hiddenNodeIdSet.has(nodeId); }",
      "function pushWorkflowLineageGraphHistorySnapshot() {}"
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, []);
});

test("checkWorkflowLineageBoundary rejects graph-history limits folded into the page", () => {
  const errors = [];

  checkWorkflowLineageBoundary(
    "apps/foundry-web/src/features/workflow-lineage/app/WorkflowLineageApp.tsx",
    [
      'import type { WorkflowLineageResponse } from "#shared/workflow-lineage";',
      'import { loadWorkflowLineage } from "./workflowLineageClient";',
      'import { workflowLineageGraphEditSnapshot } from "./WorkflowLineageGraphHistory";',
      "function pushGraphHistorySnapshot(stack, snapshot) { if (stack.length > 100) stack.shift(); }"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /must not own graph-history model invariants/);
});

test("checkWorkflowLineageBoundary rejects Workshop transport folded into the page", () => {
  const errors = [];

  checkWorkflowLineageBoundary(
    "apps/foundry-web/src/features/workflow-lineage/app/WorkflowLineageApp.tsx",
    [
      'import type { WorkflowLineageResponse } from "#shared/workflow-lineage";',
      'import { publishWorkshopDraft } from "../workshop/clients/workshopClient";',
      'const response = apiGet("/api/workflow-lineage");',
      'publishWorkshopDraft({});'
    ].join("\n"),
    errors
  );

  assert(errors.some((error) => error.includes("must not own Workshop bulk-publish transport")));
});

test("checkWorkflowLineageBoundary rejects model replacement transport folded into the page", () => {
  const errors = [];

  checkWorkflowLineageBoundary(
    "apps/foundry-web/src/features/workflow-lineage/app/WorkflowLineageApp.tsx",
    [
      'import type { WorkflowLineageResponse } from "#shared/workflow-lineage";',
      'import { useWorkflowLineageBulkPublish } from "./useWorkflowLineageBulkPublish";',
      'const response = apiGet("/api/workflow-lineage");',
      'apiGet("/api/model-resources");',
      'workflowLineageModelReplacementDefinition(candidate, source, target);'
    ].join("\n"),
    errors
  );

  assert(errors.some((error) => error.includes("must not own model replacement transport")));
});

test("checkWorkflowLineageBoundary rejects Workshop function updates folded into the page", () => {
  const errors = [];

  checkWorkflowLineageBoundary(
    "apps/foundry-web/src/features/workflow-lineage/app/WorkflowLineageApp.tsx",
    [
      'import type { WorkflowLineageResponse } from "#shared/workflow-lineage";',
      'import { useWorkflowLineageBulkPublish } from "./useWorkflowLineageBulkPublish";',
      'import { useWorkflowLineageBulkModelReplacement } from "./useWorkflowLineageBulkModelReplacement";',
      'const response = apiGet("/api/workflow-lineage");',
      'apiPut("/api/workshop/drafts/draft-1");',
      'workflowLineageWorkshopFunctionUpgradePayload(payload, upgrades);'
    ].join("\n"),
    errors
  );

  assert(errors.some((error) => error.includes("must not own Workshop function-upgrade transport")));
});

test("checkWorkflowLineageBoundary rejects governed bulk deletion folded into the page", () => {
  const errors = [];

  checkWorkflowLineageBoundary(
    "apps/foundry-web/src/features/workflow-lineage/app/WorkflowLineageApp.tsx",
    [
      'import type { WorkflowLineageResponse } from "#shared/workflow-lineage";',
      'import { useWorkflowLineageBulkPublish } from "./useWorkflowLineageBulkPublish";',
      'import { useWorkflowLineageBulkModelReplacement } from "./useWorkflowLineageBulkModelReplacement";',
      'import { useWorkflowLineageBulkWorkshopFunctionUpgrade } from "./useWorkflowLineageBulkWorkshopFunctionUpgrade";',
      'const response = apiGet("/api/workflow-lineage");',
      'apiPost("/api/foundry-config/drafts/ontology-resources/delete/preflight", { bulkDeleteObjectTypeIds });'
    ].join("\n"),
    errors
  );

  assert(errors.some((error) => error.includes("must not own governed bulk-delete transport")));
});

test("checkWorkflowLineageBoundary rejects action criteria draft orchestration folded into the page", () => {
  const errors = [];

  checkWorkflowLineageBoundary(
    "apps/foundry-web/src/features/workflow-lineage/app/WorkflowLineageApp.tsx",
    [
      'import type { WorkflowLineageResponse } from "#shared/workflow-lineage";',
      'import { useWorkflowLineageBulkPublish } from "./useWorkflowLineageBulkPublish";',
      'import { useWorkflowLineageBulkModelReplacement } from "./useWorkflowLineageBulkModelReplacement";',
      'import { useWorkflowLineageBulkWorkshopFunctionUpgrade } from "./useWorkflowLineageBulkWorkshopFunctionUpgrade";',
      'import { useWorkflowLineageBulkDelete } from "./useWorkflowLineageBulkDelete";',
      'const response = apiGet("/api/workflow-lineage");',
      'workflowLineageActionCriteriaGuardrails(bulkActionCriteriaCandidates);'
    ].join("\n"),
    errors
  );

  assert(errors.some((error) => error.includes("must not own bulk action-criteria draft orchestration")));
});

test("checkWorkflowLineageBoundary rejects function upgrade draft orchestration folded into the page", () => {
  const errors = [];

  checkWorkflowLineageBoundary(
    "apps/foundry-web/src/features/workflow-lineage/app/WorkflowLineageApp.tsx",
    [
      'import type { WorkflowLineageResponse } from "#shared/workflow-lineage";',
      'import { useWorkflowLineageBulkPublish } from "./useWorkflowLineageBulkPublish";',
      'import { useWorkflowLineageBulkModelReplacement } from "./useWorkflowLineageBulkModelReplacement";',
      'import { useWorkflowLineageBulkWorkshopFunctionUpgrade } from "./useWorkflowLineageBulkWorkshopFunctionUpgrade";',
      'import { useWorkflowLineageBulkDelete } from "./useWorkflowLineageBulkDelete";',
      'import { useWorkflowLineageBulkActionCriteria } from "./useWorkflowLineageBulkActionCriteria";',
      'const response = apiGet("/api/workflow-lineage");',
      'workflowLineageFunctionUpgradePayload(bulkFunctionUpgradeCandidates);'
    ].join("\n"),
    errors
  );

  assert(errors.some((error) => error.includes("must not own bulk function-upgrade draft orchestration")));
});

test("checkWorkflowLineageBoundary rejects SQL preview transport folded into the page", () => {
  const errors = [];

  checkWorkflowLineageBoundary(
    "apps/foundry-web/src/features/workflow-lineage/app/WorkflowLineageApp.tsx",
    [
      'import type { WorkflowLineageResponse } from "#shared/workflow-lineage";',
      'import { useWorkflowLineageBulkPublish } from "./useWorkflowLineageBulkPublish";',
      'import { useWorkflowLineageBulkModelReplacement } from "./useWorkflowLineageBulkModelReplacement";',
      'import { useWorkflowLineageBulkWorkshopFunctionUpgrade } from "./useWorkflowLineageBulkWorkshopFunctionUpgrade";',
      'import { useWorkflowLineageBulkDelete } from "./useWorkflowLineageBulkDelete";',
      'import { useWorkflowLineageBulkActionCriteria } from "./useWorkflowLineageBulkActionCriteria";',
      'import { useWorkflowLineageBulkFunctionUpgrade } from "./useWorkflowLineageBulkFunctionUpgrade";',
      'const response = apiGet("/api/workflow-lineage");',
      'loadSqlStudioWorkspace().then(setSqlStudioPreviewWorkspace);'
    ].join("\n"),
    errors
  );

  assert(errors.some((error) => error.includes("must not own SQL Studio preview transport")));
});

test("checkWorkflowLineageBoundary rejects new TypeScript implementation files at the feature root", () => {
  const errors = [];

  checkWorkflowLineageBoundary(
    "apps/foundry-web/src/features/workflow-lineage/WorkflowLineageLooseHelper.ts",
    "export const looseHelper = true;",
    errors
  );

  assert.match(errors.join("\n"), /only its runtime entrypoint at the feature root/);
});

test("checkWorkflowLineageBoundary keeps HTTP transport out of presentation modules", () => {
  const errors = [];

  checkWorkflowLineageBoundary(
    "apps/foundry-web/src/features/workflow-lineage/panels/WorkflowLineageUnsafePanel.tsx",
    'export function UnsafePanel() { apiGet(withProjectIdQuery("/api/workflow-lineage")); return null; }',
    errors
  );

  assert.match(errors.join("\n"), /presentation modules must delegate HTTP transport/);
});

test("checkWorkflowLineageBoundary keeps domain modules free of browser and React dependencies", () => {
  const errors = [];

  checkWorkflowLineageBoundary(
    "apps/foundry-web/src/features/workflow-lineage/domain/WorkflowLineageUnsafeModel.ts",
    'import { useState } from "react"; export const selected = window.localStorage.getItem("selected");',
    errors
  );

  assert.match(errors.join("\n"), /domain modules must remain pure/);
});

test("checkWorkflowLineageBoundary rejects legacy Workflow Lineage overlay list reads", () => {
  const errors = [];

  checkWorkflowLineageBoundary(
    "apps/api/src/workflow_lineage/relationships/relationships.ts",
    [
      "async function readWorkflowLineageRelationshipRecordOverlay(runtimeId, persistence, scope = {}) {",
      "  const workflowLineage = requireDedicatedWorkflowLineagePersistence(persistence);",
      "  const [relationshipStates, removedEdgeStates] = await Promise.all([",
      "    workflowLineage.listRelationshipStates(namespace, runtimeId, scope, 500),",
      "    workflowLineage.listRemovedEdgeStates(namespace, runtimeId, scope, 500)",
      "  ]);",
      "  return { relationshipStates, removedEdgeStates };",
      "}",
      "const page = await workflowLineage.listRelationshipStatesPage(namespace, runtimeId, scope, { limit: 5000 });"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /Workflow Lineage relationship reads must use paged overlay persistence/);
  assert.match(errors.join("\n"), /Workflow Lineage projection rebuilds must not request 5000 overlay rows per page/);
});

test("checkWorkflowLineageBoundary rejects fixed-page branch draft reads", () => {
  const errors = [];

  checkWorkflowLineageBoundary(
    "apps/api/src/workflow_lineage/builder/workflow_lineage_builder.ts",
    [
      "buildWorkshopBindings();",
      "const visibleObjectBindings = [];",
      "const boundActionIds = [];",
      "const boundToolboxIds = [];",
      "const drafts = foundryConfigService.listDrafts({ limit: 50, ...scope });"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /branch resources must page Foundry Config drafts/);
  assert.match(errors.join("\n"), /must not stop at the first 50 Foundry Config drafts/);
});

test("checkWorkflowLineageBoundary rejects fixed-window relationship history fallback", () => {
  const errors = [];

  checkWorkflowLineageBoundary(
    "apps/api/src/workflow_lineage/relationships/relationships.ts",
    [
      "async function readWorkflowLineageRelationshipHistory() {",
      "  await persistence.workflowLineage.listRelationshipHistory();",
      "  const current = await queryWorkflowLineageRelationships(runtimeId, { includeDeleted: true, limit: 500 }, persistence, scope);",
      "  return current.relationshipRecords;",
      "}",
      "async function readWorkflowLineageRelationshipRecordOverlay() {}",
      "function requirePagedWorkflowLineagePersistence() {}",
      "function listAllWorkflowLineageRelationshipStates() {}",
      "function listAllWorkflowLineageRemovedEdgeStates() {}",
      "const WORKFLOW_LINEAGE_REBUILD_PAGE_SIZE = 1000;",
      "const page = await workflowLineage.listRelationshipStatesPage(namespace, runtimeId, scope, { limit: WORKFLOW_LINEAGE_REBUILD_PAGE_SIZE });",
      "nextWorkflowLineagePaginationCursor(page.nextCursor, seenCursors);",
      "throw new Error('pagination cursor did not advance');",
      "workflowLineage.getRelationshipsSnapshot();",
      "\"workflow-lineage.relationships.upsert\";",
      "\"workflow-lineage.relationship.upserted\";",
      "\"workflow-lineage.relationship.deleted\";"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /relationship history fallback must page relationship states by id/);
});
