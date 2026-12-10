import pg from "pg";
import type { PlatformWriteProposalPersistence } from "../../../actions/proposals/write_proposal_persistence.js";
import type { PlatformAssetGraphPersistence } from "../../../asset_graph/platform_asset_graph_persistence.js";
import type { PlatformAipControlPersistence } from "../../../aip_control/platform_aip_control_persistence.js";
import type { PlatformMapControlPersistence } from "../../../control_panel/map_control_persistence.js";
import type { PlatformCodePersistence } from "../../../code/repositories/code_persistence.js";
import type {
  DataConnectionAuditPersistence,
  DataConnectionConnectorAgentPersistence,
  DataConnectionMirrorGenerationPersistence,
  DataConnectionMirrorDatasetPersistence,
  DataConnectionStreamPersistence
} from "../platform_persistence_extensions.js";
import type { PlatformMemoryPersistence } from "../../../memory/memory_persistence.js";
import type { PlatformOntologyDefinitionPersistence } from "../../../ontology/storage/platform_ontology_definition_persistence.js";
import type { PlatformGeneratedJoinEdgePersistence } from "../../../ontology/storage/platform_ontology_generated_join_edge_persistence.js";
import type { PlatformOntologyManagerPersistence } from "../../../ontology/manager/ontology_manager_persistence.js";
import type { PlatformAgentPersistence } from "../../../platform/agents/support/platform_agent_persistence.js";
import type { PlatformApplicationWorkbenchPersistence } from "../../../platform/applications/workbench/platform_application_workbench_persistence.js";
import type { DeveloperApplicationPersistence } from "../../../platform/developer-applications/developer_application_persistence.js";
import type { PlatformExperiencePersistence } from "../../../platform/experience_persistence.js";
import type { PlatformExecutionKernelPersistence } from "../../../platform/executions/platform_execution_kernel.js";
import type { PlatformLogicDraftPersistence } from "../../../platform/logic/drafts/platform_logic_draft_persistence.js";
import type { PlatformModelResourceRegistryPersistence } from "../../../platform/model-resources/platform_model_resource_registry_persistence.js";
import type { PlatformModelStudioPersistence } from "../../../platform/models/platform_model_studio_persistence.js";
import type { PlatformObjectIndexPersistence } from "../../../platform/objects/index/platform_object_index_persistence.js";
import type { PlatformProjectResourceFilePersistence } from "../../../platform/projects/files/platform_project_resource_file_persistence.js";
import type { PlatformProjectResourcePersistence } from "../../../platform/projects/resources/platform_project_resource_persistence.js";
import type { PlatformResourceManagementPersistence } from "../../../platform/resource-management/platform_resource_management_persistence.js";
import type { PlatformScenarioRunPersistence } from "../../../platform/scenarios/platform_scenario_run_persistence.js";
import type { PlatformSecretPersistence } from "../../../platform/secrets/platform_secret_persistence.js";
import type { PlatformGlobalSearchPersistence } from "../../../platform/search/platform_global_search_persistence.js";
import type { PlatformNotepadAiAuditPersistence } from "../../../notepad_ai/audit/platform_notepad_ai_audit_persistence.js";
import type { PlatformNotepadAiJobPersistence } from "../../../notepad_ai/jobs/platform_notepad_ai_job_persistence.js";
import type { PlatformNotepadAiSessionPersistence } from "../../../notepad_ai/sessions/platform_notepad_ai_session_persistence.js";
import type { PlatformSqlStudioPersistence } from "../../../platform/sql-studio/persistence/platform_sql_studio_persistence.js";
import type { PlatformAccountUsagePersistence } from "../../../platform/identity/activity/platform_account_usage.js";
import type { PlatformWorkflowLineagePersistence } from "../../../workflow_lineage/persistence/platform_workflow_lineage_persistence.js";
import type { PlatformCoreAuditPersistence } from "../platform_core_audit_persistence.js";
import type { PlatformMaterializationPersistence } from "../platform_materialization_persistence.js";
import type { PlatformDatasetKernelProjectionHeadPersistence } from "../platform_dataset_kernel_projection_head_persistence.js";
import type { PipelineEventReplayGovernancePersistence } from "../../../pipeline/scheduling/event_replay_governance_persistence.js";
import type { PipelineVersionControlPersistence } from "../../../pipeline/versioning/version_control_persistence.js";
import type { MarketplaceCatalogProjectionPersistence } from "../../../platform/marketplace_catalog_persistence.js";
import { PostgresPlatformAipControlPersistence } from "./domains/platform_persistence_postgres_aip_control.js";
import { PostgresPlatformMapControlPersistence } from "./domains/platform_persistence_postgres_map_control.js";
import { PostgresPlatformAgentPersistence } from "./domains/platform_persistence_postgres_agents.js";
import { PostgresPlatformApplicationWorkbenchPersistence } from "./domains/platform_persistence_postgres_application_workbench.js";
import { PostgresDeveloperApplicationPersistence } from "./domains/platform_persistence_postgres_developer_applications.js";
import { PostgresPlatformAssetGraphPersistence } from "./domains/platform_persistence_postgres_asset_graph.js";
import { PostgresPlatformCodePersistence } from "./domains/platform_persistence_postgres_code.js";
import { PostgresDataConnectionConnectorAgentPersistence } from "./domains/platform_persistence_postgres_connector_agents.js";
import { PostgresPlatformCoreAuditPersistence } from "./domains/platform_persistence_postgres_core_audit.js";
import {
  PostgresDataConnectionAuditPersistence,
  PostgresDataConnectionMirrorGenerationPersistence,
  PostgresDataConnectionMirrorDatasetPersistence,
  PostgresDataConnectionStreamPersistence
} from "./domains/platform_persistence_postgres_data_connection.js";
import { PostgresPlatformExperiencePersistence } from "./domains/platform_persistence_postgres_experience.js";
import { PostgresPlatformExecutionKernelPersistence } from "./domains/platform_persistence_postgres_execution_kernel.js";
import { PostgresFoundryConfigPersistence } from "./domains/platform_persistence_postgres_foundry_config.js";
import { PostgresPlatformGlobalSearchPersistence } from "./domains/platform_persistence_postgres_global_search.js";
import { PostgresPlatformLogicDraftPersistence } from "./domains/platform_persistence_postgres_logic_drafts.js";
import { PostgresPlatformMemoryPersistence } from "./domains/platform_persistence_postgres_memory.js";
import { PostgresPlatformMaterializationPersistence } from "./domains/platform_persistence_postgres_materializations.js";
import { PostgresPlatformModelResourceRegistryPersistence } from "./domains/platform_persistence_postgres_model_resources.js";
import { PostgresPlatformModelStudioPersistence } from "./domains/platform_persistence_postgres_model_studio.js";
import { PostgresPlatformObjectIndexPersistence } from "./domains/platform_persistence_postgres_object_index.js";
import { PostgresPlatformNotepadAiAuditPersistence } from "./domains/platform_persistence_postgres_notepad_ai_audit.js";
import { PostgresPlatformNotepadAiJobPersistence } from "./domains/platform_persistence_postgres_notepad_ai_jobs.js";
import { PostgresPlatformNotepadAiSessionPersistence } from "./domains/platform_persistence_postgres_notepad_ai_sessions.js";
import { PostgresPlatformOntologyDefinitionPersistence } from "./domains/platform_persistence_postgres_ontology.js";
import { PostgresPlatformGeneratedJoinEdgePersistence } from "./domains/platform_persistence_postgres_generated_join_edges.js";
import { PostgresPlatformOntologyManagerPersistence } from "./domains/platform_persistence_postgres_ontology_manager.js";
import { PostgresPlatformProjectResourceFilePersistence } from "./domains/platform_persistence_postgres_project_file_reads.js";
import { PostgresPlatformProjectResourcePersistence } from "./domains/platform_persistence_postgres_project_resources.js";
import { PostgresPlatformResourceManagementPersistence } from "./domains/platform_persistence_postgres_resource_management.js";
import { PostgresPlatformScenarioRunPersistence } from "./domains/platform_persistence_postgres_scenario_runs.js";
import { PostgresPlatformSecretPersistence } from "./domains/platform_persistence_postgres_secrets.js";
import { PostgresPlatformSqlStudioPersistence } from "./domains/platform_persistence_postgres_sql_studio.js";
import { PostgresPlatformAccountUsagePersistence } from "./domains/platform_persistence_postgres_account_usage.js";
import { PostgresPlatformWorkflowLineagePersistence } from "./domains/platform_persistence_postgres_workflow_lineage.js";
import { PostgresPlatformWriteProposalPersistence } from "./domains/platform_persistence_postgres_write_proposals.js";
import { PostgresPlatformDatasetKernelProjectionHeadPersistence } from "./domains/platform_persistence_postgres_dataset_kernel.js";
import { PostgresPipelineEventReplayGovernancePersistence } from "./domains/platform_persistence_postgres_pipeline_event_replay.js";
import { PostgresPipelineVersionControlPersistence } from "./domains/platform_persistence_postgres_pipeline_version_control.js";
import { PostgresMarketplaceCatalogProjectionPersistence } from "./domains/platform_persistence_postgres_marketplace_catalog.js";

export interface PostgresPlatformPersistenceDomains {
  executions: PlatformExecutionKernelPersistence;
  ontologyManager: PlatformOntologyManagerPersistence;
  datasetKernelProjectionHeads: PlatformDatasetKernelProjectionHeadPersistence;
  pipelineEventReplayGovernance: PipelineEventReplayGovernancePersistence;
  pipelineVersionControl: PipelineVersionControlPersistence;
  assetGraph: PlatformAssetGraphPersistence;
  aipControl: PlatformAipControlPersistence;
  mapControl: PlatformMapControlPersistence;
  code: PlatformCodePersistence;
  connectorAgents: DataConnectionConnectorAgentPersistence;
  workflowLineage: PlatformWorkflowLineagePersistence;
  ontologyDefinitions: PlatformOntologyDefinitionPersistence;
  ontologyGeneratedJoinEdges: PlatformGeneratedJoinEdgePersistence;
  objectIndex: PlatformObjectIndexPersistence;
  foundryConfig: PostgresFoundryConfigPersistence;
  marketplaceCatalog: MarketplaceCatalogProjectionPersistence;
  agents: PlatformAgentPersistence;
  logicDrafts: PlatformLogicDraftPersistence;
  modelResourceRegistry: PlatformModelResourceRegistryPersistence;
  dataConnectionAudit: DataConnectionAuditPersistence;
  dataConnectionMirrorGenerations: DataConnectionMirrorGenerationPersistence;
  dataConnectionMirrorDataset: DataConnectionMirrorDatasetPersistence;
  dataConnectionStream: DataConnectionStreamPersistence;
  coreAudit: PlatformCoreAuditPersistence;
  memory: PlatformMemoryPersistence;
  materializations: PlatformMaterializationPersistence;
  scenarioRuns: PlatformScenarioRunPersistence;
  sqlStudio: PlatformSqlStudioPersistence;
  applicationWorkbench: PlatformApplicationWorkbenchPersistence;
  developerApplications: DeveloperApplicationPersistence;
  modelStudio: PlatformModelStudioPersistence;
  secrets: PlatformSecretPersistence;
  experience: PlatformExperiencePersistence;
  projectResources: PlatformProjectResourcePersistence;
  projectResourceFiles: PlatformProjectResourceFilePersistence;
  writeProposals: PlatformWriteProposalPersistence;
  accountUsage: PlatformAccountUsagePersistence;
  resourceManagement: PlatformResourceManagementPersistence;
  globalSearch: PlatformGlobalSearchPersistence;
  notepadAiAudit: PlatformNotepadAiAuditPersistence;
  notepadAiJobs: PlatformNotepadAiJobPersistence;
  notepadAiSessions: PlatformNotepadAiSessionPersistence;
}

export function createPostgresPlatformPersistenceDomains(
  pool: pg.Pool,
  ready: () => Promise<void>
): PostgresPlatformPersistenceDomains {
  return {
    executions: new PostgresPlatformExecutionKernelPersistence(pool, ready),
    ontologyManager: new PostgresPlatformOntologyManagerPersistence(pool, ready),
    datasetKernelProjectionHeads: new PostgresPlatformDatasetKernelProjectionHeadPersistence(pool, ready),
    pipelineEventReplayGovernance: new PostgresPipelineEventReplayGovernancePersistence(pool, ready),
    pipelineVersionControl: new PostgresPipelineVersionControlPersistence(pool, ready),
    assetGraph: new PostgresPlatformAssetGraphPersistence(pool),
    aipControl: new PostgresPlatformAipControlPersistence(pool, ready),
    mapControl: new PostgresPlatformMapControlPersistence(pool, ready),
    code: new PostgresPlatformCodePersistence(pool, ready),
    connectorAgents: new PostgresDataConnectionConnectorAgentPersistence(pool, ready),
    workflowLineage: new PostgresPlatformWorkflowLineagePersistence(pool),
    ontologyDefinitions: new PostgresPlatformOntologyDefinitionPersistence(pool, ready),
    ontologyGeneratedJoinEdges: new PostgresPlatformGeneratedJoinEdgePersistence(pool, ready),
    objectIndex: new PostgresPlatformObjectIndexPersistence(pool, ready),
    foundryConfig: new PostgresFoundryConfigPersistence(pool, ready),
    marketplaceCatalog: new PostgresMarketplaceCatalogProjectionPersistence(pool, ready),
    agents: new PostgresPlatformAgentPersistence(pool, ready),
    logicDrafts: new PostgresPlatformLogicDraftPersistence(pool, ready),
    modelResourceRegistry: new PostgresPlatformModelResourceRegistryPersistence(pool, ready),
    dataConnectionAudit: new PostgresDataConnectionAuditPersistence(pool, ready),
    dataConnectionMirrorGenerations: new PostgresDataConnectionMirrorGenerationPersistence(pool, ready),
    dataConnectionMirrorDataset: new PostgresDataConnectionMirrorDatasetPersistence(pool, ready),
    dataConnectionStream: new PostgresDataConnectionStreamPersistence(pool, ready),
    coreAudit: new PostgresPlatformCoreAuditPersistence(pool, ready),
    memory: new PostgresPlatformMemoryPersistence(pool, ready),
    materializations: new PostgresPlatformMaterializationPersistence(pool, ready),
    scenarioRuns: new PostgresPlatformScenarioRunPersistence(pool, ready),
    sqlStudio: new PostgresPlatformSqlStudioPersistence(pool, ready),
    applicationWorkbench: new PostgresPlatformApplicationWorkbenchPersistence(pool, ready),
    developerApplications: new PostgresDeveloperApplicationPersistence(pool, ready),
    modelStudio: new PostgresPlatformModelStudioPersistence(pool, ready),
    secrets: new PostgresPlatformSecretPersistence(pool, ready),
    experience: new PostgresPlatformExperiencePersistence(pool, ready),
    projectResources: new PostgresPlatformProjectResourcePersistence(pool, ready),
    projectResourceFiles: new PostgresPlatformProjectResourceFilePersistence(pool, ready),
    writeProposals: new PostgresPlatformWriteProposalPersistence(pool, ready),
    accountUsage: new PostgresPlatformAccountUsagePersistence(pool, ready),
    resourceManagement: new PostgresPlatformResourceManagementPersistence(pool, ready),
    globalSearch: new PostgresPlatformGlobalSearchPersistence(pool, ready),
    notepadAiAudit: new PostgresPlatformNotepadAiAuditPersistence(pool, ready),
    notepadAiJobs: new PostgresPlatformNotepadAiJobPersistence(pool, ready),
    notepadAiSessions: new PostgresPlatformNotepadAiSessionPersistence(pool, ready)
  };
}
