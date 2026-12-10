import type { PlatformPersistenceService } from "./platform_persistence_service.js";
import { createMemoryAgentSituationRepository } from "../../platform/agent-supervision/platform_agent_supervision_storage.js";
import { createPlatformGovernedExternalTaskPersistence } from "./platform_governed_external_task_persistence.js";
import { createMemoryPlatformPersistenceContext } from "./platform_persistence_memory_state.test_support.js";
import { createMemoryCorePersistence } from "./platform_persistence_memory_core.test_support.js";
import { createMemoryStoragePersistence } from "./platform_persistence_memory_storage.test_support.js";
import { createMemoryObjectsPersistence } from "./platform_persistence_memory_objects.test_support.js";
import { createMemoryAgentsPersistence } from "./platform_persistence_memory_agents.test_support.js";
import { createMemoryLogicPersistence } from "./platform_persistence_memory_logic.test_support.js";
import { createMemoryDataConnectionPersistence } from "./platform_persistence_memory_data_connection.test_support.js";
import { createMemoryFeaturePersistence } from "./platform_persistence_memory_features.test_support.js";
import { createMemoryWriteBatchPersistence } from "./platform_persistence_memory_write_batch.test_support.js";
import { createMemoryProjectFilePersistence } from "./platform_persistence_memory_project_files.test_support.js";
import { createMemoryPersistenceExtensions } from "./platform_persistence_memory_extensions.test_support.js";
import { createPlatformActionMediaPersistence } from "./platform_action_media_persistence.js";
import { createPlatformActionAttachmentPersistence } from "./platform_action_attachment_persistence.js";
import {
  createPlatformLogicFunctionDeploymentPersistence,
  platformLogicFunctionDeploymentRecordId
} from "./platform_logic_function_deployment_persistence.js";
import { createMemoryPlatformExecutionKernel } from "./platform_execution_kernel_memory.test_support.js";
import { createPlatformMarketplaceConnectedHubPersistence } from "./platform_marketplace_connected_hub_persistence.js";
import { createPlatformMarketplaceInstallationDraftPersistence } from "./platform_marketplace_installation_draft_persistence.js";
import { createMemoryPlatformGeneratedJoinEdgePersistence } from "./platform_generated_join_edge_memory.test_support.js";
import { createPlatformMobilePersistence } from "./platform_mobile_persistence.js";
import {createMemoryApplicationResultSharePersistence} from "./platform_application_result_share_persistence.js";

export function createMemoryPlatformPersistence(): PlatformPersistenceService {
  const context = createMemoryPlatformPersistenceContext();
  const service: Partial<PlatformPersistenceService> = {};
  Object.assign(
    service,
    createMemoryCorePersistence(context),
    createMemoryStoragePersistence(context, service),
    createMemoryObjectsPersistence(context),
    createMemoryAgentsPersistence(context),
    createMemoryLogicPersistence(context),
    createMemoryDataConnectionPersistence(context),
    createMemoryFeaturePersistence(context),
    createMemoryProjectFilePersistence(context)
  );
  Object.assign(service, createMemoryWriteBatchPersistence(context, service));
  Object.assign(service, createMemoryPersistenceExtensions(context));
  Object.assign(service, {
    supportsExecutionProjectBatch: true,
    applicationResultShares:createMemoryApplicationResultSharePersistence(),
    executions: createMemoryPlatformExecutionKernel(),
    agentGoals: createMemoryAgentGoalRepository(),
    agentSituations: createMemoryAgentSituationRepository(),
    ontologyGeneratedJoinEdges: createMemoryPlatformGeneratedJoinEdgePersistence({
      writeBatch: (operations) => service.writeBatch!(operations),
      withAdvisoryLock: service.withAdvisoryLock!
    }),
    actionAttachments: createPlatformActionAttachmentPersistence(service as PlatformPersistenceService),
    logicFunctionDeployments: createPlatformLogicFunctionDeploymentPersistence(
      service as PlatformPersistenceService,
      platformLogicFunctionDeploymentRecordId
    ),
    actionMedia: createPlatformActionMediaPersistence(service as PlatformPersistenceService),
    marketplaceConnectedHubs: createPlatformMarketplaceConnectedHubPersistence(service as PlatformPersistenceService),
    marketplaceInstallationDrafts: createPlatformMarketplaceInstallationDraftPersistence(service as PlatformPersistenceService),
    governedExternalTasks: createPlatformGovernedExternalTaskPersistence(service as PlatformPersistenceService),
    mobile: createPlatformMobilePersistence(service as PlatformPersistenceService)
  });
  return service as PlatformPersistenceService;
}
import {createMemoryAgentGoalRepository} from "../../platform/agent-supervision/platform_agent_supervision_storage.js";
