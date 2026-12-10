import {
  createPlatformMaterializationWorkerService,
  type PlatformMaterializationObjectSecurityPrincipalResolver,
  type PlatformMaterializationWorkerService
} from "../../core/persistence/platform_materialization_worker.js";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformRuntimeServices } from "../../core/runtime/platform_runtime_services.js";
import {
  objectIndexCompactionMaterializationHandler,
  objectIndexRebuildMaterializationHandler
} from "../../platform/objects/index/platform_object_index_materialization.js";
import { objectEventReplayRuntimeMaterializationHandler } from "../../platform/objects/replay/platform_object_event_replay_materialization.js";
import {
  projectResourceFileBlobCleanupMaterializationHandler,
  projectResourceFileCompactionMaterializationHandler
} from "../../platform/projects/files/platform_project_resource_file_materialization.js";
import {
  resourceSummaryCompactionMaterializationHandler,
  resourceSummaryRebuildMaterializationHandler
} from "../../platform/resource-management/resource_management_materialization.js";
import {
  globalSearchCompactionMaterializationHandler,
  globalSearchRebuildMaterializationHandler
} from "./platform_core_runtime_search_materialization.js";
import {
  workflowLineageCompactionMaterializationHandler,
  workflowLineageRebuildMaterializationHandler
} from "../../workflow_lineage/workflow_lineage_materialization.js";

export function createPlatformCoreMaterializationWorkerService({
  appRoot,
  persistence,
  services,
  resolveObjectSecurityPrincipal
}: {
  appRoot: string;
  persistence: PlatformPersistenceService;
  services: Partial<Pick<
    PlatformRuntimeServices,
    | "aipControl"
    | "dataConnection"
    | "logic"
    | "objects"
    | "ontology"
    | "projects"
    | "resourceManagement"
    | "tools"
    | "workflowLineage"
  >>;
  resolveObjectSecurityPrincipal?: PlatformMaterializationObjectSecurityPrincipalResolver;
}): PlatformMaterializationWorkerService {
  const {
    aipControl,
    dataConnection,
    logic,
    objects,
    ontology,
    projects,
    resourceManagement,
    tools,
    workflowLineage
  } = services;
  let currentPrincipalResolver = resolveObjectSecurityPrincipal;
  const worker = createPlatformMaterializationWorkerService(persistence, {
    ...(objects ? {
      object_index_rebuild: objectIndexRebuildMaterializationHandler(objects, {
        ontologyDefinitions: persistence.ontologyDefinitions,
        objectIndex: persistence.objectIndex,
        resolveObjectSecurityPrincipal: async (principalId, tenant) => {
          if (!currentPrincipalResolver) {
            throw new Error("Object Index materialization authorization refresh is unavailable");
          }
          return currentPrincipalResolver(principalId, tenant);
        }
      }),
      object_index_compaction: objectIndexCompactionMaterializationHandler(objects),
      ...(projects ? {
        object_index_historical_replay: objectEventReplayRuntimeMaterializationHandler({
          objects,
          projects,
          persistence,
          resolveObjectSecurityPrincipal: async (principalId, tenant) => {
            if (!currentPrincipalResolver) {
              throw new Error("historical replay materialization authorization refresh is unavailable");
            }
            return currentPrincipalResolver(principalId, tenant);
          }
        })
      } : {})
    } : {}),
    global_search_rebuild: globalSearchRebuildMaterializationHandler({
      persistence: persistence.globalSearch,
      sources: {
        dataConnection,
        dataConnectionMirrorDataset: persistence.dataConnectionMirrorDataset,
        logic,
        ontology,
        projects,
        tools
      }
    }),
    global_search_compaction: globalSearchCompactionMaterializationHandler(persistence.globalSearch),
    ...(workflowLineage ? {
      workflow_lineage_rebuild: workflowLineageRebuildMaterializationHandler(workflowLineage),
      workflow_lineage_compaction: workflowLineageCompactionMaterializationHandler(workflowLineage)
    } : {}),
    ...(projects && resourceManagement ? {
      resource_summary_rebuild: resourceSummaryRebuildMaterializationHandler({
        projects,
        aipControl,
        resourceManagement
      }),
      resource_summary_compaction: resourceSummaryCompactionMaterializationHandler(resourceManagement)
    } : {}),
    ...(projects ? {
      project_resource_compaction: projectResourceFileCompactionMaterializationHandler(projects),
      project_resource_blob_cleanup: projectResourceFileBlobCleanupMaterializationHandler({
        appRoot,
        persistence
      })
    } : {})
  });
  return {
    ...worker,
    attachObjectSecurityPrincipalResolver: (resolver) => {
      currentPrincipalResolver = resolver;
    }
  };
}
