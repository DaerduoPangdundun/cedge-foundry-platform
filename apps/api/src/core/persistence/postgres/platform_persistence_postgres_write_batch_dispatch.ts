import pg from "pg";
import {
  appendPostgresEvents,
  appendPostgresTransactions
} from "./platform_persistence_postgres_append.js";
import {
  upsertPostgresAgentDrafts,
  upsertPostgresAgentHarnessRuns,
  upsertPostgresAgentHarnessSuites,
  upsertPostgresAgentJobs,
  upsertPostgresAgentProviderUsageAlerts,
  upsertPostgresAgentRuntimeBudgetPolicies,
  upsertPostgresAgentRuns
} from "./domains/platform_persistence_postgres_agents.js";
import { upsertPostgresApplicationWorkbenches } from "./domains/platform_persistence_postgres_application_workbench.js";
import {
  upsertPostgresCodeBranches,
  upsertPostgresCodeBuilds,
  upsertPostgresCodeCommits,
  upsertPostgresCodeFiles,
  upsertPostgresCodeProposals,
  upsertPostgresCodeRepositories
} from "./domains/platform_persistence_postgres_code.js";
import { upsertPostgresDataConnectionConnectorAgents } from "./domains/platform_persistence_postgres_connector_agents.js";
import {
  upsertPostgresDataConnectionOperations,
  upsertPostgresDataConnectionSyncRuns,
  upsertPostgresDataConnectionSyncSnapshots
} from "./domains/platform_persistence_postgres_data_connection.js";
import {
  upsertPostgresMarketplaceInstallations,
  upsertPostgresWorkshopDrafts,
  upsertPostgresWorkshopPublishedApps
} from "./domains/platform_persistence_postgres_experience.js";
import {
  upsertPostgresLogicDrafts,
  upsertPostgresLogicEvalComparisons,
  upsertPostgresLogicEvalRuns,
  upsertPostgresLogicRuns
} from "./domains/platform_persistence_postgres_logic_drafts.js";
import {
  upsertPostgresMemoryEntries,
  upsertPostgresMemoryProposals,
  upsertPostgresMemorySkills
} from "./domains/platform_persistence_postgres_memory.js";
import { upsertPostgresMaterializationJobs } from "./domains/platform_persistence_postgres_materializations.js";
import {
  upsertPostgresModelStudioModels,
  upsertPostgresModelStudioTrainingJobs
} from "./domains/platform_persistence_postgres_model_studio.js";
import {
  upsertPostgresObjectSetPolicies,
  upsertPostgresObjectSets,
  upsertPostgresSavedObjectSets
} from "./domains/platform_persistence_postgres_object_sets.js";
import {
  upsertPostgresProjectResources,
  upsertPostgresProjects
} from "./domains/platform_persistence_postgres_project_resources.js";
import { upsertPostgresScenarioRuns } from "./domains/platform_persistence_postgres_scenario_runs.js";
import { upsertPostgresPlatformSecrets } from "./domains/platform_persistence_postgres_secrets.js";
import { upsertPostgresSqlStudioWorkspaceStates } from "./domains/platform_persistence_postgres_sql_studio.js";
import {
  upsertPostgresAgentSessions,
  upsertPostgresToolResults
} from "./domains/platform_persistence_postgres_core_audit.js";
import {
  upsertPostgresWorkflowLineageRelationships,
  upsertPostgresWorkflowLineageRemovedEdges
} from "./domains/platform_persistence_postgres_workflow_lineage.js";
import { upsertPostgresRecords } from "./platform_persistence_postgres_core_store.js";
import type { PlatformPersistenceWriteOperation } from "../platform_persistence_service.js";
import {
  contiguousAgentDraftUpserts,
  contiguousAgentHarnessRunUpserts,
  contiguousAgentHarnessSuiteUpserts,
  contiguousAgentJobUpserts,
  contiguousAgentProviderUsageAlertUpserts,
  contiguousAgentRuntimeBudgetPolicyUpserts,
  contiguousAgentRunUpserts,
  contiguousAgentSessionUpserts,
  contiguousApplicationWorkbenchUpserts,
  contiguousCodeBranchUpserts,
  contiguousCodeBuildUpserts,
  contiguousCodeCommitUpserts,
  contiguousCodeFileUpserts,
  contiguousCodeProposalUpserts,
  contiguousCodeRepositoryUpserts,
  contiguousDataConnectionConnectorAgentUpserts,
  contiguousDataConnectionOperationUpserts,
  contiguousDataConnectionSyncRunUpserts,
  contiguousDataConnectionSyncSnapshotUpserts,
  contiguousEventAppends,
  contiguousLogicDraftUpserts,
  contiguousLogicEvalComparisonUpserts,
  contiguousLogicEvalRunUpserts,
  contiguousLogicRunUpserts,
  contiguousMarketplaceInstallationUpserts,
  contiguousMaterializationJobUpserts,
  contiguousMemoryEntryUpserts,
  contiguousMemoryProposalUpserts,
  contiguousMemorySkillUpserts,
  contiguousModelStudioModelUpserts,
  contiguousModelStudioTrainingJobUpserts,
  contiguousObjectSetPolicyUpserts,
  contiguousObjectSetUpserts,
  contiguousPlatformSecretUpserts,
  contiguousProjectResourceUpserts,
  contiguousProjectUpserts,
  contiguousRecordUpserts,
  contiguousSavedObjectSetUpserts,
  contiguousScenarioRunUpserts,
  contiguousSqlStudioWorkspaceStateUpserts,
  contiguousToolResultUpserts,
  contiguousTransactionAppends,
  contiguousWorkflowLineageRelationshipUpserts,
  contiguousWorkflowLineageRemovedEdgeUpserts,
  contiguousWorkshopDraftUpserts,
  contiguousWorkshopPublishedAppUpserts
} from "./platform_persistence_postgres_write_batch.js";

export async function applyPostgresBulkWriteBatch(
  client: pg.PoolClient,
  operations: PlatformPersistenceWriteOperation[],
  index: number
): Promise<number> {
  const operation = operations[index];
  if (!operation) return index;
  if (operation.kind === "record.upsert") {
    const recordUpserts = contiguousRecordUpserts(operations, index);
    if (recordUpserts.length > 1) {
      await upsertPostgresRecords(client, recordUpserts);
      return index + recordUpserts.length;
    }
  }
  if (operation.kind === "event.append") {
    const events = contiguousEventAppends(operations, index);
    if (events.length > 1) {
      await appendPostgresEvents(client, events);
      return index + events.length;
    }
  }
  if (operation.kind === "transaction.append") {
    const transactions = contiguousTransactionAppends(operations, index);
    if (transactions.length > 1) {
      await appendPostgresTransactions(client, transactions);
      return index + transactions.length;
    }
  }
  if (operation.kind === "project-resource.upsert") {
    const resourceUpserts = contiguousProjectResourceUpserts(operations, index);
    if (resourceUpserts.length > 1) {
      await upsertPostgresProjectResources(client, resourceUpserts);
      return index + resourceUpserts.length;
    }
  }
  if (operation.kind === "project.upsert") {
    const projectUpserts = contiguousProjectUpserts(operations, index);
    if (projectUpserts.length > 1) {
      await upsertPostgresProjects(client, projectUpserts);
      return index + projectUpserts.length;
    }
  }
  if (operation.kind === "platform-secret.upsert") {
    const secretUpserts = contiguousPlatformSecretUpserts(operations, index);
    if (secretUpserts.length > 1) {
      await upsertPostgresPlatformSecrets(client, secretUpserts);
      return index + secretUpserts.length;
    }
  }
  if (operation.kind === "code.build.upsert") {
    const buildUpserts = contiguousCodeBuildUpserts(operations, index);
    if (buildUpserts.length > 1) {
      await upsertPostgresCodeBuilds(client, buildUpserts);
      return index + buildUpserts.length;
    }
  }
  if (operation.kind === "code.proposal.upsert") {
    const proposalUpserts = contiguousCodeProposalUpserts(operations, index);
    if (proposalUpserts.length > 1) {
      await upsertPostgresCodeProposals(client, proposalUpserts);
      return index + proposalUpserts.length;
    }
  }
  if (operation.kind === "code.repository.upsert") {
    const repositoryUpserts = contiguousCodeRepositoryUpserts(operations, index);
    if (repositoryUpserts.length > 1) {
      await upsertPostgresCodeRepositories(client, repositoryUpserts);
      return index + repositoryUpserts.length;
    }
  }
  if (operation.kind === "code.branch.upsert") {
    const branchUpserts = contiguousCodeBranchUpserts(operations, index);
    if (branchUpserts.length > 1) {
      await upsertPostgresCodeBranches(client, branchUpserts);
      return index + branchUpserts.length;
    }
  }
  if (operation.kind === "code.file.upsert") {
    const fileUpserts = contiguousCodeFileUpserts(operations, index);
    if (fileUpserts.length > 1) {
      await upsertPostgresCodeFiles(client, fileUpserts);
      return index + fileUpserts.length;
    }
  }
  if (operation.kind === "code.commit.upsert") {
    const commitUpserts = contiguousCodeCommitUpserts(operations, index);
    if (commitUpserts.length > 1) {
      await upsertPostgresCodeCommits(client, commitUpserts);
      return index + commitUpserts.length;
    }
  }
  if (operation.kind === "data-connection.operation.upsert") {
    const operationUpserts = contiguousDataConnectionOperationUpserts(operations, index);
    if (operationUpserts.length > 1) {
      await upsertPostgresDataConnectionOperations(client, operationUpserts);
      return index + operationUpserts.length;
    }
  }
  if (operation.kind === "data-connection.connector-agent.upsert") {
    const agentUpserts = contiguousDataConnectionConnectorAgentUpserts(operations, index);
    if (agentUpserts.length > 1) {
      await upsertPostgresDataConnectionConnectorAgents(client, agentUpserts);
      return index + agentUpserts.length;
    }
  }
  if (operation.kind === "object-set-policy.upsert") {
    const policyUpserts = contiguousObjectSetPolicyUpserts(operations, index);
    if (policyUpserts.length > 1 && policyUpserts.every((candidate) => candidate.expectedUpdatedAt === undefined)) {
      await upsertPostgresObjectSetPolicies(client, policyUpserts);
      return index + policyUpserts.length;
    }
  }
  if (operation.kind === "object-set.upsert") {
    const objectSetUpserts = contiguousObjectSetUpserts(operations, index);
    if (objectSetUpserts.length > 1) {
      await upsertPostgresObjectSets(client, objectSetUpserts);
      return index + objectSetUpserts.length;
    }
  }
  if (operation.kind === "saved-object-set.upsert") {
    const objectSetUpserts = contiguousSavedObjectSetUpserts(operations, index);
    if (objectSetUpserts.length > 1) {
      await upsertPostgresSavedObjectSets(client, objectSetUpserts);
      return index + objectSetUpserts.length;
    }
  }
  if (operation.kind === "data-connection.sync-run.upsert") {
    const runUpserts = contiguousDataConnectionSyncRunUpserts(operations, index);
    if (runUpserts.length > 1) {
      await upsertPostgresDataConnectionSyncRuns(client, runUpserts);
      return index + runUpserts.length;
    }
  }
  if (operation.kind === "data-connection.sync-snapshot.upsert") {
    const snapshotUpserts = contiguousDataConnectionSyncSnapshotUpserts(operations, index);
    if (snapshotUpserts.length > 1) {
      await upsertPostgresDataConnectionSyncSnapshots(client, snapshotUpserts);
      return index + snapshotUpserts.length;
    }
  }
  if (operation.kind === "agent-draft.upsert") {
    const draftUpserts = contiguousAgentDraftUpserts(operations, index);
    if (draftUpserts.length > 1) {
      await upsertPostgresAgentDrafts(client, draftUpserts);
      return index + draftUpserts.length;
    }
  }
  if (operation.kind === "agent-run.upsert") {
    const runUpserts = contiguousAgentRunUpserts(operations, index);
    if (runUpserts.length > 1) {
      await upsertPostgresAgentRuns(client, runUpserts);
      return index + runUpserts.length;
    }
  }
  if (operation.kind === "agent-harness-run.upsert") {
    const runUpserts = contiguousAgentHarnessRunUpserts(operations, index);
    if (runUpserts.length > 1) {
      await upsertPostgresAgentHarnessRuns(client, runUpserts);
      return index + runUpserts.length;
    }
  }
  if (operation.kind === "agent-harness-suite.upsert") {
    const suiteUpserts = contiguousAgentHarnessSuiteUpserts(operations, index);
    if (suiteUpserts.length > 1) {
      await upsertPostgresAgentHarnessSuites(client, suiteUpserts);
      return index + suiteUpserts.length;
    }
  }
  if (operation.kind === "agent-job.upsert") {
    const jobUpserts = contiguousAgentJobUpserts(operations, index);
    if (jobUpserts.length > 1) {
      await upsertPostgresAgentJobs(client, jobUpserts);
      return index + jobUpserts.length;
    }
  }
  if (operation.kind === "agent-provider-usage-alert.upsert") {
    const alertUpserts = contiguousAgentProviderUsageAlertUpserts(operations, index);
    if (alertUpserts.length > 1) {
      await upsertPostgresAgentProviderUsageAlerts(client, alertUpserts);
      return index + alertUpserts.length;
    }
  }
  if (operation.kind === "agent-runtime-budget-policy.upsert") {
    const policyUpserts = contiguousAgentRuntimeBudgetPolicyUpserts(operations, index);
    if (policyUpserts.length > 1) {
      await upsertPostgresAgentRuntimeBudgetPolicies(client, policyUpserts);
      return index + policyUpserts.length;
    }
  }
  if (operation.kind === "logic-draft.upsert") {
    const draftUpserts = contiguousLogicDraftUpserts(operations, index);
    if (draftUpserts.length > 1) {
      await upsertPostgresLogicDrafts(client, draftUpserts);
      return index + draftUpserts.length;
    }
  }
  if (operation.kind === "logic-run.upsert") {
    const runUpserts = contiguousLogicRunUpserts(operations, index);
    if (runUpserts.length > 1) {
      await upsertPostgresLogicRuns(client, runUpserts);
      return index + runUpserts.length;
    }
  }
  if (operation.kind === "logic-eval-run.upsert") {
    const evalRunUpserts = contiguousLogicEvalRunUpserts(operations, index);
    if (evalRunUpserts.length > 1) {
      await upsertPostgresLogicEvalRuns(client, evalRunUpserts);
      return index + evalRunUpserts.length;
    }
  }
  if (operation.kind === "logic-eval-comparison.upsert") {
    const comparisonUpserts = contiguousLogicEvalComparisonUpserts(operations, index);
    if (comparisonUpserts.length > 1) {
      await upsertPostgresLogicEvalComparisons(client, comparisonUpserts);
      return index + comparisonUpserts.length;
    }
  }
  if (operation.kind === "model-studio.model.upsert") {
    const modelUpserts = contiguousModelStudioModelUpserts(operations, index);
    if (modelUpserts.length > 1) {
      await upsertPostgresModelStudioModels(client, modelUpserts);
      return index + modelUpserts.length;
    }
  }
  if (operation.kind === "model-studio.training-job.upsert") {
    const trainingJobUpserts = contiguousModelStudioTrainingJobUpserts(operations, index);
    if (trainingJobUpserts.length > 1) {
      await upsertPostgresModelStudioTrainingJobs(client, trainingJobUpserts);
      return index + trainingJobUpserts.length;
    }
  }
  if (operation.kind === "tool-result.upsert") {
    const resultUpserts = contiguousToolResultUpserts(operations, index);
    if (resultUpserts.length > 1) {
      await upsertPostgresToolResults(client, resultUpserts);
      return index + resultUpserts.length;
    }
  }
  if (operation.kind === "memory-entry.upsert") {
    const entryUpserts = contiguousMemoryEntryUpserts(operations, index);
    if (entryUpserts.length > 1) {
      await upsertPostgresMemoryEntries(client, entryUpserts);
      return index + entryUpserts.length;
    }
  }
  if (operation.kind === "memory-proposal.upsert") {
    const proposalUpserts = contiguousMemoryProposalUpserts(operations, index);
    if (proposalUpserts.length > 1) {
      await upsertPostgresMemoryProposals(client, proposalUpserts);
      return index + proposalUpserts.length;
    }
  }
  if (operation.kind === "memory-skill.upsert") {
    const skillUpserts = contiguousMemorySkillUpserts(operations, index);
    if (skillUpserts.length > 1) {
      await upsertPostgresMemorySkills(client, skillUpserts);
      return index + skillUpserts.length;
    }
  }
  if (operation.kind === "materialization-job.upsert") {
    const jobUpserts = contiguousMaterializationJobUpserts(operations, index);
    if (jobUpserts.length > 1) {
      await upsertPostgresMaterializationJobs(client, jobUpserts);
      return index + jobUpserts.length;
    }
  }
  if (operation.kind === "agent-session.upsert") {
    const sessionUpserts = contiguousAgentSessionUpserts(operations, index);
    if (sessionUpserts.length > 1) {
      await upsertPostgresAgentSessions(client, sessionUpserts);
      return index + sessionUpserts.length;
    }
  }
  if (operation.kind === "scenario-run.upsert") {
    const runUpserts = contiguousScenarioRunUpserts(operations, index);
    if (runUpserts.length > 1) {
      await upsertPostgresScenarioRuns(client, runUpserts);
      return index + runUpserts.length;
    }
  }
  if (operation.kind === "sql-studio.workspace-state.upsert") {
    const stateUpserts = contiguousSqlStudioWorkspaceStateUpserts(operations, index);
    if (stateUpserts.length > 1) {
      await upsertPostgresSqlStudioWorkspaceStates(client, stateUpserts);
      return index + stateUpserts.length;
    }
  }
  if (operation.kind === "application-workbench.upsert") {
    const appUpserts = contiguousApplicationWorkbenchUpserts(operations, index);
    if (appUpserts.length > 1) {
      await upsertPostgresApplicationWorkbenches(client, appUpserts);
      return index + appUpserts.length;
    }
  }
  if (operation.kind === "marketplace-installation.upsert") {
    const installationUpserts = contiguousMarketplaceInstallationUpserts(operations, index);
    if (installationUpserts.length > 1) {
      await upsertPostgresMarketplaceInstallations(client, installationUpserts);
      return index + installationUpserts.length;
    }
  }
  if (operation.kind === "workshop-draft.upsert") {
    const draftUpserts = contiguousWorkshopDraftUpserts(operations, index);
    if (draftUpserts.length > 1) {
      await upsertPostgresWorkshopDrafts(client, draftUpserts);
      return index + draftUpserts.length;
    }
  }
  if (operation.kind === "workshop-published-app.upsert") {
    const appUpserts = contiguousWorkshopPublishedAppUpserts(operations, index);
    if (appUpserts.length > 1) {
      await upsertPostgresWorkshopPublishedApps(client, appUpserts);
      return index + appUpserts.length;
    }
  }
  if (operation.kind === "workflow-lineage.relationship-state.upsert") {
    const relationshipUpserts = contiguousWorkflowLineageRelationshipUpserts(operations, index);
    if (relationshipUpserts.length > 1) {
      await upsertPostgresWorkflowLineageRelationships(client, relationshipUpserts);
      return index + relationshipUpserts.length;
    }
  }
  if (operation.kind === "workflow-lineage.removed-edge-state.upsert") {
    const removedEdgeUpserts = contiguousWorkflowLineageRemovedEdgeUpserts(operations, index);
    if (removedEdgeUpserts.length > 1) {
      await upsertPostgresWorkflowLineageRemovedEdges(client, removedEdgeUpserts);
      return index + removedEdgeUpserts.length;
    }
  }
  return index;
}
