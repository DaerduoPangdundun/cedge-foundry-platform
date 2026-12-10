import pg from "pg";
import {compareAndSetPostgresPlatformExecution} from "./domains/platform_persistence_postgres_execution_kernel.js";
import {PlatformPersistenceConflictError} from "../platform_persistence_helpers.js";
import { upsertPostgresAipControlSettings } from "./domains/platform_persistence_postgres_aip_control.js";
import { upsertPostgresMapControlSettings } from "./domains/platform_persistence_postgres_map_control.js";
import {
  appendPostgresEvent,
  appendPostgresTransaction
} from "./platform_persistence_postgres_append.js";
import {
  deletePostgresAgentDraft,
  upsertPostgresAgentDraft,
  upsertPostgresAgentHarnessRun,
  upsertPostgresAgentHarnessSuite,
  upsertPostgresAgentJob,
  upsertPostgresAgentProviderUsageAlert,
  upsertPostgresAgentRuntimeBudgetPolicy,
  upsertPostgresAgentRuntimeSession,
  upsertPostgresAgentRuntimeSessionFiles,
  upsertPostgresAgentRun
} from "./domains/platform_persistence_postgres_agents.js";
import { upsertPostgresApplicationWorkbench } from "./domains/platform_persistence_postgres_application_workbench.js";
import {
  writePostgresAssetGraphSnapshot
} from "./domains/platform_persistence_postgres_asset_graph.js";
import {
  upsertPostgresCodeBranch,
  upsertPostgresCodeBuild,
  upsertPostgresCodeCommit,
  upsertPostgresCodeFile,
  upsertPostgresCodeProposal,
  upsertPostgresCodeRepository
} from "./domains/platform_persistence_postgres_code.js";
import { upsertPostgresDataConnectionConnectorAgent } from "./domains/platform_persistence_postgres_connector_agents.js";
import { upsertPostgresToolResult } from "./domains/platform_persistence_postgres_core_audit.js";
import {
  setPostgresValue,
  upsertPostgresRecord
} from "./platform_persistence_postgres_core_store.js";
import {
  deletePostgresDataConnectionSyncSchedule,
  upsertPostgresDataConnectionOperation,
  upsertPostgresDataConnectionMirrorSchemaReview,
  upsertPostgresDataConnectionMirrorSchemaSnapshot,
  upsertPostgresDataConnectionSourceMirrorCheckpoint,
  upsertPostgresDataConnectionSourceMirrorAlert,
  upsertPostgresDataConnectionSourceMirrorAlertNotification,
  upsertPostgresDataConnectionSourceMirrorAlertSubscription,
  upsertPostgresDataConnectionSourceMirrorRun,
  upsertPostgresDataConnectionSourceMirror,
  upsertPostgresDataConnectionSyncSchedule,
  upsertPostgresDataConnectionSyncRun,
  upsertPostgresDataConnectionSyncSnapshot,
  upsertPostgresDataConnectionWriteBackProposal,
  activatePostgresDataConnectionMirrorGeneration,
  upsertPostgresDataConnectionStreamDefinition,
  appendPostgresDataConnectionStreamRecords,
  archivePostgresDataConnectionStreamRecords,
  upsertPostgresDataConnectionStreamAlert,
  upsertPostgresDataConnectionStreamAlertSubscription,
  upsertPostgresDataConnectionStreamAlertNotification
} from "./domains/platform_persistence_postgres_data_connection.js";
import {
  upsertPostgresControlPanelApproval,
  deletePostgresWorkshopDraft,
  upsertPostgresMarketplaceInstallation,
  upsertPostgresWorkshopDraft,
  upsertPostgresWorkshopPublishedApp
} from "./domains/platform_persistence_postgres_experience.js";
import {
  appendPostgresFoundryConfigAudit,
  setPostgresFoundryConfigWorkspace,
  upsertPostgresFoundryConfigDraft,
  upsertPostgresFoundryConfigOverlayApproval,
  upsertPostgresFoundryConfigPublishedDraft
} from "./domains/platform_persistence_postgres_foundry_config.js";
import {
  publishPostgresLogicFunctionVersion,
  upsertPostgresLogicFunctionVersionConfiguration,
  upsertPostgresLogicFunctionMonitor,
  upsertPostgresLogicFunctionMonitoringAlert,
  upsertPostgresLogicFunctionAlertNotification,
  upsertPostgresLogicFunctionAlertSubscription,
  upsertPostgresLogicDraft,
  upsertPostgresLogicEvalComparison,
  upsertPostgresLogicEvalRun,
  upsertPostgresLogicRun
} from "./domains/platform_persistence_postgres_logic_drafts.js";
import {
  upsertPostgresMemoryEntry,
  upsertPostgresMemoryProposal,
  upsertPostgresMemorySettings,
  upsertPostgresMemorySkill
} from "./domains/platform_persistence_postgres_memory.js";
import {
  cancelQueuedPostgresMaterializationJobOrThrow,
  cancelExpiredRunningPostgresMaterializationJobOrThrow,
  completePostgresMaterializationJobOrThrow,
  upsertPostgresMaterializationJob
} from "./domains/platform_persistence_postgres_materializations.js";
import {
  upsertPostgresGovernedWriteExecutionOutbox,
  upsertPostgresGovernedWriteProposal
} from "./domains/platform_persistence_postgres_write_proposals.js";
import {
  upsertPostgresModelStudioModel,
  upsertPostgresModelStudioTrainingJob
} from "./domains/platform_persistence_postgres_model_studio.js";
import { upsertPostgresModelResourceRegistry } from "./domains/platform_persistence_postgres_model_resources.js";
import {
  activatePostgresOntologyVersion,
  clearPostgresOntologyDefinitionProjections,
  replacePostgresOntologyHealthObservations,
  replacePostgresOntologyDefinitionProjections
} from "./domains/platform_persistence_postgres_ontology.js";
import {
  bindPostgresObjectIndexOntology,
  appendPostgresHistoricalProjectObjectIndex,
  replacePostgresObjectIndex,
  replacePostgresProjectObjectIndex
} from "./domains/platform_persistence_postgres_objects.js";
import {
  deletePostgresSavedObjectSet,
  replacePostgresObjectSetMembersFromQuery,
  upsertPostgresObjectSet,
  upsertPostgresObjectSetPolicy,
  upsertPostgresSavedObjectSet
} from "./domains/platform_persistence_postgres_object_sets.js";
import {
  appendPostgresProjectResourceFiles,
  compactPostgresProjectResourceFiles,
  deletePostgresProjectResourceFiles,
  replacePostgresProjectResourceFiles
} from "./domains/platform_persistence_postgres_project_files.js";
import {
  stagePostgresProjectResourceFiles
} from "./domains/platform_persistence_postgres_project_file_candidates.js";
import {
  deletePostgresProjectResource,
  replacePostgresProjectOntologyResourceAccess,
  upsertPostgresProject,
  upsertPostgresProjectResource
} from "./domains/platform_persistence_postgres_project_resources.js";
import { setPostgresProjectionCheckpoint } from "./platform_persistence_postgres_projection.js";
import { upsertPostgresScenarioRun } from "./domains/platform_persistence_postgres_scenario_runs.js";
import {
  deletePostgresSimulationScenario,
  upsertPostgresSimulationScenario
} from "./domains/platform_persistence_postgres_simulation.js";
import {
  deletePostgresPlatformSecret,
  upsertPostgresPlatformSecret
} from "./domains/platform_persistence_postgres_secrets.js";
import {
  appendPostgresSqlStudioHistory,
  upsertPostgresSqlStudioWorkspaceState
} from "./domains/platform_persistence_postgres_sql_studio.js";
import { replacePostgresPipelineVersionControlState } from "./domains/platform_persistence_postgres_pipeline_version_control.js";
import {
  upsertPostgresWorkflowLineageRelationship,
  upsertPostgresWorkflowLineageRemovedEdge,
  upsertPostgresWorkflowLineageSettings,
  upsertPostgresWorkflowLineageSnapshot
} from "./domains/platform_persistence_postgres_workflow_lineage.js";
import type { PlatformPersistenceWriteOperation } from "../platform_persistence_service.js";
import type { PostgresProjectFileQuotaPolicy } from "./platform_persistence_postgres_project_file_quota_policy.js";

export async function applyPostgresWriteOperation(
  client: pg.PoolClient,
  operation: PlatformPersistenceWriteOperation,
  projectFileQuotaPolicy?: PostgresProjectFileQuotaPolicy
): Promise<void> {
  if (operation.kind === "execution.compare-and-set") {
    const saved = await compareAndSetPostgresPlatformExecution(client, operation.execution, operation.expectedRevision);
    if (!saved) throw new PlatformPersistenceConflictError("Execution changed before atomic write");
    return;
  }
  if (operation.kind === "record.upsert") {
    await upsertPostgresRecord(client, operation.record, operation.expected);
    return;
  }
  if (operation.kind === "value.set") {
    await setPostgresValue(client, operation.key, operation.payload);
    return;
  }
  if (operation.kind === "aip-control.settings.upsert") {
    await upsertPostgresAipControlSettings(client, operation);
    return;
  }
  if (operation.kind === "map-control.settings.upsert") {
    await upsertPostgresMapControlSettings(client, operation);
    return;
  }
  if (operation.kind === "asset-graph.snapshot.write") {
    await writePostgresAssetGraphSnapshot(client, operation);
    return;
  }
  if (operation.kind === "platform-secret.upsert") {
    await upsertPostgresPlatformSecret(client, operation);
    return;
  }
  if (operation.kind === "platform-secret.delete") {
    await deletePostgresPlatformSecret(client, operation);
    return;
  }
  if (operation.kind === "workflow-lineage.settings.upsert") {
    await upsertPostgresWorkflowLineageSettings(client, operation);
    return;
  }
  if (operation.kind === "workflow-lineage.relationships.upsert") {
    await upsertPostgresWorkflowLineageSnapshot(client, operation);
    return;
  }
  if (operation.kind === "ontology-definition.projections.replace") {
    await replacePostgresOntologyDefinitionProjections(client, operation);
    return;
  }
  if (operation.kind === "ontology-definition.projections.clear") {
    await clearPostgresOntologyDefinitionProjections(client, operation);
    return;
  }
  if (operation.kind === "ontology-version.activate") {
    await activatePostgresOntologyVersion(client, operation);
    return;
  }
  if (operation.kind === "ontology-health.observations.replace") {
    await replacePostgresOntologyHealthObservations(client, operation);
    return;
  }
  if (operation.kind === "object-set.upsert") {
    await upsertPostgresObjectSet(client, operation);
    return;
  }
  if (operation.kind === "saved-object-set.upsert") {
    await upsertPostgresSavedObjectSet(client, operation);
    return;
  }
  if (operation.kind === "saved-object-set.delete") {
    await deletePostgresSavedObjectSet(client, operation);
    return;
  }
  if (operation.kind === "object-set-policy.upsert") {
    await upsertPostgresObjectSetPolicy(client, operation);
    return;
  }
  if (operation.kind === "object-set-members.replace-from-query") {
    await replacePostgresObjectSetMembersFromQuery(client, operation);
    return;
  }
  if (operation.kind === "object-index.replace") {
    await replacePostgresObjectIndex(client, operation);
    return;
  }
  if (operation.kind === "object-index.bind-ontology") {
    await bindPostgresObjectIndexOntology(client, operation);
    return;
  }
  if (operation.kind === "object-index.replace-project") {
    await replacePostgresProjectObjectIndex(client, operation);
    return;
  }
  if (operation.kind === "object-index.append-historical-project") {
    await appendPostgresHistoricalProjectObjectIndex(client, operation);
    return;
  }
  if (operation.kind === "foundry-config.draft.upsert") {
    await upsertPostgresFoundryConfigDraft(client, operation);
    return;
  }
  if (operation.kind === "foundry-config.published-draft.upsert") {
    await upsertPostgresFoundryConfigPublishedDraft(client, operation);
    return;
  }
  if (operation.kind === "foundry-config.workspace.set") {
    await setPostgresFoundryConfigWorkspace(client, operation);
    return;
  }
  if (operation.kind === "foundry-config.audit.append") {
    await appendPostgresFoundryConfigAudit(client, operation);
    return;
  }
  if (operation.kind === "foundry-config.overlay-approval.upsert") {
    await upsertPostgresFoundryConfigOverlayApproval(client, operation);
    return;
  }
  if (operation.kind === "code.build.upsert") {
    await upsertPostgresCodeBuild(client, operation);
    return;
  }
  if (operation.kind === "code.proposal.upsert") {
    await upsertPostgresCodeProposal(client, operation);
    return;
  }
  if (operation.kind === "code.repository.upsert") {
    await upsertPostgresCodeRepository(client, operation);
    return;
  }
  if (operation.kind === "code.branch.upsert") {
    await upsertPostgresCodeBranch(client, operation);
    return;
  }
  if (operation.kind === "code.file.upsert") {
    await upsertPostgresCodeFile(client, operation);
    return;
  }
  if (operation.kind === "code.commit.upsert") {
    await upsertPostgresCodeCommit(client, operation);
    return;
  }
  if (operation.kind === "project.upsert") {
    await upsertPostgresProject(client, operation);
    return;
  }
  if (operation.kind === "project-ontology-resource-access.replace") {
    await replacePostgresProjectOntologyResourceAccess(client, operation);
    return;
  }
  if (operation.kind === "project-resource.upsert") {
    await upsertPostgresProjectResource(client, operation);
    return;
  }
  if (operation.kind === "pipeline-version-control.state.replace") {
    await replacePostgresPipelineVersionControlState(client, operation);
    return;
  }
  if (operation.kind === "project-resource.delete") {
    await deletePostgresProjectResource(client, operation);
    return;
  }
  if (operation.kind === "model-resource-registry.upsert") {
    await upsertPostgresModelResourceRegistry(client, operation);
    return;
  }
  if (operation.kind === "agent-draft.upsert") {
    await upsertPostgresAgentDraft(client, operation);
    return;
  }
  if (operation.kind === "agent-draft.delete") {
    await deletePostgresAgentDraft(client, operation);
    return;
  }
  if (operation.kind === "agent-runtime-session.upsert") {
    await upsertPostgresAgentRuntimeSession(client, operation);
    return;
  }
  if (operation.kind === "agent-runtime-session-files.upsert") {
    await upsertPostgresAgentRuntimeSessionFiles(client, operation);
    return;
  }
  if (operation.kind === "agent-run.upsert") {
    await upsertPostgresAgentRun(client, operation);
    return;
  }
  if (operation.kind === "agent-harness-run.upsert") {
    await upsertPostgresAgentHarnessRun(client, operation);
    return;
  }
  if (operation.kind === "agent-harness-suite.upsert") {
    await upsertPostgresAgentHarnessSuite(client, operation);
    return;
  }
  if (operation.kind === "agent-job.upsert") {
    await upsertPostgresAgentJob(client, operation);
    return;
  }
  if (operation.kind === "agent-provider-usage-alert.upsert") {
    await upsertPostgresAgentProviderUsageAlert(client, operation);
    return;
  }
  if (operation.kind === "agent-runtime-budget-policy.upsert") {
    await upsertPostgresAgentRuntimeBudgetPolicy(client, operation);
    return;
  }
  if (operation.kind === "logic-draft.upsert") {
    await upsertPostgresLogicDraft(client, operation);
    return;
  }
  if (operation.kind === "logic-function-version.publish") {
    await publishPostgresLogicFunctionVersion(client, operation);
    return;
  }
  if (operation.kind === "logic-function-version-configuration.upsert") {
    await upsertPostgresLogicFunctionVersionConfiguration(client, operation);
    return;
  }
  if (operation.kind === "logic-function-monitor.upsert") {
    await upsertPostgresLogicFunctionMonitor(client, operation);
    return;
  }
  if (operation.kind === "logic-function-monitoring-alert.upsert") {
    await upsertPostgresLogicFunctionMonitoringAlert(client, operation);
    return;
  }
  if (operation.kind === "logic-function-alert-subscription.upsert") {
    await upsertPostgresLogicFunctionAlertSubscription(client, operation);
    return;
  }
  if (operation.kind === "logic-function-alert-notification.upsert") {
    await upsertPostgresLogicFunctionAlertNotification(client, operation);
    return;
  }
  if (operation.kind === "logic-run.upsert") {
    await upsertPostgresLogicRun(client, operation);
    return;
  }
  if (operation.kind === "logic-eval-run.upsert") {
    await upsertPostgresLogicEvalRun(client, operation);
    return;
  }
  if (operation.kind === "logic-eval-comparison.upsert") {
    await upsertPostgresLogicEvalComparison(client, operation);
    return;
  }
  if (operation.kind === "data-connection.connector-agent.upsert") {
    await upsertPostgresDataConnectionConnectorAgent(client, operation);
    return;
  }
  if (operation.kind === "data-connection.operation.upsert") {
    await upsertPostgresDataConnectionOperation(client, operation);
    return;
  }
  if (operation.kind === "data-connection.sync-run.upsert") {
    await upsertPostgresDataConnectionSyncRun(client, operation);
    return;
  }
  if (operation.kind === "data-connection.sync-snapshot.upsert") {
    await upsertPostgresDataConnectionSyncSnapshot(client, operation);
    return;
  }
  if (operation.kind === "data-connection.sync-schedule.upsert") {
    await upsertPostgresDataConnectionSyncSchedule(client, operation);
    return;
  }
  if (operation.kind === "data-connection.sync-schedule.delete") {
    await deletePostgresDataConnectionSyncSchedule(client, operation);
    return;
  }
  if (operation.kind === "data-connection.source-mirror.upsert") {
    await upsertPostgresDataConnectionSourceMirror(client, operation);
    return;
  }
  if (operation.kind === "data-connection.source-mirror-run.upsert") {
    await upsertPostgresDataConnectionSourceMirrorRun(client, operation);
    return;
  }
  if (operation.kind === "data-connection.source-mirror-checkpoint.upsert") {
    await upsertPostgresDataConnectionSourceMirrorCheckpoint(client, operation);
    return;
  }
  if (operation.kind === "data-connection.source-mirror-alert.upsert") {
    await upsertPostgresDataConnectionSourceMirrorAlert(client, operation);
    return;
  }
  if (operation.kind === "data-connection.source-mirror-alert-subscription.upsert") {
    await upsertPostgresDataConnectionSourceMirrorAlertSubscription(client, operation);
    return;
  }
  if (operation.kind === "data-connection.source-mirror-alert-notification.upsert") {
    await upsertPostgresDataConnectionSourceMirrorAlertNotification(client, operation);
    return;
  }
  if (operation.kind === "data-connection.mirror-schema-review.upsert") {
    await upsertPostgresDataConnectionMirrorSchemaReview(client, operation);
    return;
  }
  if (operation.kind === "data-connection.mirror-schema-snapshot.upsert") {
    await upsertPostgresDataConnectionMirrorSchemaSnapshot(client, operation);
    return;
  }
  if (operation.kind === "data-connection.mirror-generation.activate") {
    await activatePostgresDataConnectionMirrorGeneration(client, operation);
    return;
  }
  if (operation.kind === "data-connection.stream-definition.upsert") {
    await upsertPostgresDataConnectionStreamDefinition(client, operation);
    return;
  }
  if (operation.kind === "data-connection.stream-records.append") {
    await appendPostgresDataConnectionStreamRecords(client, operation);
    return;
  }
  if (operation.kind === "data-connection.stream-records.archive") {
    await archivePostgresDataConnectionStreamRecords(client, operation);
    return;
  }
  if (operation.kind === "data-connection.stream-alert.upsert") {
    await upsertPostgresDataConnectionStreamAlert(client, operation);
    return;
  }
  if (operation.kind === "data-connection.stream-alert-subscription.upsert") {
    await upsertPostgresDataConnectionStreamAlertSubscription(client, operation);
    return;
  }
  if (operation.kind === "data-connection.stream-alert-notification.upsert") {
    await upsertPostgresDataConnectionStreamAlertNotification(client, operation);
    return;
  }
  if (operation.kind === "data-connection.writeback-proposal.upsert") {
    await upsertPostgresDataConnectionWriteBackProposal(client, operation);
    return;
  }
  if (operation.kind === "governed-write.proposal.upsert") {
    await upsertPostgresGovernedWriteProposal(client, operation);
    return;
  }
  if (operation.kind === "governed-write.execution-outbox.upsert") {
    await upsertPostgresGovernedWriteExecutionOutbox(client, operation);
    return;
  }
  if (operation.kind === "tool-result.upsert") {
    await upsertPostgresToolResult(client, operation);
    return;
  }
  if (operation.kind === "memory-entry.upsert") {
    await upsertPostgresMemoryEntry(client, operation);
    return;
  }
  if (operation.kind === "memory-proposal.upsert") {
    await upsertPostgresMemoryProposal(client, operation);
    return;
  }
  if (operation.kind === "memory-skill.upsert") {
    await upsertPostgresMemorySkill(client, operation);
    return;
  }
  if (operation.kind === "materialization-job.upsert") {
    await upsertPostgresMaterializationJob(client, operation);
    return;
  }
  if (operation.kind === "materialization-job.complete") {
    await completePostgresMaterializationJobOrThrow(client, operation);
    return;
  }
  if (operation.kind === "materialization-job.cancel-queued") {
    await cancelQueuedPostgresMaterializationJobOrThrow(client, operation);
    return;
  }
  if (operation.kind === "materialization-job.cancel-expired-running") {
    await cancelExpiredRunningPostgresMaterializationJobOrThrow(client, operation);
    return;
  }
  if (operation.kind === "scenario-run.upsert") {
    await upsertPostgresScenarioRun(client, operation);
    return;
  }
  if (operation.kind === "simulation-scenario.upsert") {
    await upsertPostgresSimulationScenario(client, operation);
    return;
  }
  if (operation.kind === "simulation-scenario.delete") {
    await deletePostgresSimulationScenario(client, operation);
    return;
  }
  if (operation.kind === "sql-studio.workspace-state.upsert") {
    await upsertPostgresSqlStudioWorkspaceState(client, operation);
    return;
  }
  if (operation.kind === "sql-studio.history.append") {
    await appendPostgresSqlStudioHistory(client, operation);
    return;
  }
  if (operation.kind === "application-workbench.upsert") {
    await upsertPostgresApplicationWorkbench(client, operation);
    return;
  }
  if (operation.kind === "model-studio.model.upsert") {
    await upsertPostgresModelStudioModel(client, operation);
    return;
  }
  if (operation.kind === "model-studio.training-job.upsert") {
    await upsertPostgresModelStudioTrainingJob(client, operation);
    return;
  }
  if (operation.kind === "marketplace-installation.upsert") {
    await upsertPostgresMarketplaceInstallation(client, operation);
    return;
  }
  if (operation.kind === "workshop-draft.upsert") {
    await upsertPostgresWorkshopDraft(client, operation);
    return;
  }
  if (operation.kind === "workshop-draft.delete") {
    await deletePostgresWorkshopDraft(client, operation);
    return;
  }
  if (operation.kind === "workshop-published-app.upsert") {
    await upsertPostgresWorkshopPublishedApp(client, operation);
    return;
  }
  if (operation.kind === "control-panel-approval.upsert") {
    await upsertPostgresControlPanelApproval(client, operation);
    return;
  }
  if (operation.kind === "project-resource-files.replace") {
    await replacePostgresProjectResourceFiles(client, operation, projectFileQuotaPolicy);
    return;
  }
  if (operation.kind === "project-resource-files.stage") {
    await stagePostgresProjectResourceFiles(client, operation);
    return;
  }
  if (operation.kind === "project-resource-files.append") {
    await appendPostgresProjectResourceFiles(client, operation, projectFileQuotaPolicy);
    return;
  }
  if (operation.kind === "project-resource-files.compact") {
    await compactPostgresProjectResourceFiles(client, operation);
    return;
  }
  if (operation.kind === "project-resource-files.delete") {
    await deletePostgresProjectResourceFiles(client, operation);
    return;
  }
  if (operation.kind === "workflow-lineage.relationship-state.upsert") {
    await upsertPostgresWorkflowLineageRelationship(client, operation.namespace, operation.state);
    return;
  }
  if (operation.kind === "workflow-lineage.removed-edge-state.upsert") {
    await upsertPostgresWorkflowLineageRemovedEdge(client, operation.namespace, operation.state);
    return;
  }
  if (operation.kind === "event.append") {
    await appendPostgresEvent(client, operation.event);
    return;
  }
  if (operation.kind === "transaction.append") {
    await appendPostgresTransaction(client, operation.transaction);
    return;
  }
  if (operation.kind === "projection-checkpoint.set") {
    await setPostgresProjectionCheckpoint(client, operation.checkpoint);
    return;
  }
  if (operation.kind === "memory-settings.upsert") {
    await upsertPostgresMemorySettings(client, operation);
    return;
  }
  const exhaustive: never = operation;
  throw new Error(`Unsupported platform persistence write operation: ${JSON.stringify(exhaustive)}`);
}
