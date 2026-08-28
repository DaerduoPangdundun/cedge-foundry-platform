import { runtimeCapabilityService } from "../core/runtime/runtime_capabilities.js";
import {
  platformOperationalApplicationRefreshConfig,
  platformOperationalApplicationSceneReadConfig,
  platformBlobBackendConfig,
  platformBlobObjectStoreConfig,
  workshopPublishApprovalRequired
} from "../core/runtime/runtime_env.js";
import { handleActionRoutes } from "../routes/actions.js";
import { handleAipControlRoutes } from "../routes/aip_control.js";
import { handleAgentJobSchedulerRoutes } from "../routes/agent_job_scheduler.js";
import { handleAgentSessionCleanupSchedulerRoutes } from "../routes/agent_session_cleanup_scheduler.js";
import { handlePublicAgentLiteRoutes } from "../routes/agent_lite_public.js";
import { handleAgentRoutes } from "../routes/agents.js";
import { handleAssetGraphRoutes } from "../routes/asset_graph.js";
import { handleAnalysisRoutes } from "../routes/analysis.js";
import { handleApplicationRoutes } from "../routes/applications.js";
import { handleDeveloperApplicationRoutes } from "../routes/developer_applications.js";
import { handleOsdkRegistryRoutes } from "../routes/osdk_registry.js";
import { handleAssistantRoutes } from "../routes/assistant.js";
import { handleAiRoutes } from "../routes/ai.js";
import { handleCodeRoutes } from "../routes/code.js";
import { handleControlPanelRoutes } from "../routes/control_panel.js";
import { handleDataConnectionRoutes } from "../routes/data_connection.js";
import { handleDocumentContentRoutes } from "../routes/document_content.js";
import { handleFoundryCodeRoutes } from "../routes/foundry_code.js";
import { handleFoundryConfigRoutes } from "../routes/foundry_config.js";
import { handleGovernedWriteRoutes } from "../routes/governed_write.js";
import { handleGovernedTaskRoutes } from "../routes/governed_tasks.js";
import { handleIdentityRoutes } from "../routes/identity.js";
import { handleLogicRoutes } from "../routes/logic.js";
import { handleMarketplaceRoutes } from "../routes/marketplace.js";
import { handleMachineryRoutes } from "../routes/machinery.js";
import { handleMapTileRoutes } from "../routes/map_tiles.js";
import { handleMcpRoutes } from "../routes/mcp.js";
import { handleMemoryRoutes } from "../routes/memory.js";
import { handleModelResourceRoutes } from "../routes/model_resources.js";
import { handleModelStudioRoutes } from "../routes/model_studio.js";
import { handleObjectRoutes } from "../routes/objects.js";
import { handleOntologyRoutes } from "../routes/ontology.js";
import { handlePersistenceRoutes } from "../routes/persistence.js";
import { handlePipelineRoutes } from "../routes/pipeline.js";
import { handleProjectRoutes } from "../routes/projects.js";
import { handleProjectionRoutes } from "../routes/projections.js";
import { handleResourceManagementRoutes } from "../routes/resource_management.js";
import { handleRuntimeRoutes } from "../routes/runtime.js";
import {
  handleSimulationRoutes
} from "../routes/simulation.js";
import { handleSqlStudioRoutes } from "../routes/sql_studio.js";
import { handleSystemRoutes } from "../routes/system.js";
import { handleToolRoutes } from "../routes/tools.js";
import { handleVectorStoreRoutes } from "../routes/vector_store.js";
import { handleWorkflowLineageRoutes } from "../routes/workflow_lineage.js";
import { handleWorkshopRoutes } from "../routes/workshop.js";
import { noopRouteHandler, route, serviceRoute, type PlatformRouteContribution } from "./platform_route_types.js";
import { createPlatformCoreMaterializationWorkerService } from "../presets/core/platform_core_runtime_materialization.js";
import { handlePlatformNotepadCollaborationRoutes } from "../notepad/collaboration/platform_notepad_collaboration_routes.js";
import { handlePlatformNotepadDocxRoutes } from "../notepad/documents/platform_notepad_docx_routes.js";
import { handlePlatformNotepadAiRoutes } from "../notepad_ai/platform_notepad_ai_routes.js";
import { handlePlatformNotepadAiAuditRoutes } from "../notepad_ai/audit/platform_notepad_ai_audit_routes.js";
import { handlePlatformNotepadAiJobRoutes } from "../notepad_ai/jobs/platform_notepad_ai_job_routes.js";
import { handlePlatformNotepadAiSessionRoutes } from "../notepad_ai/sessions/platform_notepad_ai_session_routes.js";
import { createPlatformBlobStore } from "../core/persistence/platform_blob_store.js";
import { readActiveOntologyObjectIndex } from "../platform/objects/platform_object_index_lifecycle.js";
import { ActionAttachmentService } from "../actions/attachments/action_attachment_service.js";
import { ActionMediaService } from "../actions/attachments/action_media_service.js";
import { createSimulationWorkerFleetCapacityHandoffService } from "../platform/simulation/simulation_worker_fleet_capacity_handoff_service.js";

function createActionBlobStore(appRoot: string, namespace: string) {
  const blobBackend = platformBlobBackendConfig();
  return createPlatformBlobStore(appRoot, {
    namespace,
    blobBackend,
    blobObjectStore: platformBlobObjectStoreConfig(blobBackend)
  });
}

export const PLATFORM_SERVICE_ROUTES_BEFORE_PLUGINS: PlatformRouteContribution[] = [
  mapTileRoute(),
  serviceRoute("core.system", "system", (system, { runtime, auth }) => {
    const projects = runtimeCapabilityService(runtime, "core.projects", "projects");
    return (request, response, url) => handleSystemRoutes(request, response, url, { system, projects, auth });
  }, ["/api/health", "/api/ready", "/api/runtime/dependencies", "/api/runtime/dependency-monitor", "/api/runtime/dependency-alerts", "/api/runtime/diagnostic-alerts", "/api/runtime/diagnostics", "/api/runtime/lifecycle-events", "/api/search", "/api/sessions", "/api/summary"]),
  serviceRoute("core.identity", "identity", (identity, { auth }) =>
    (request, response, url) => handleIdentityRoutes(request, response, url, { identity, auth }), ["/api/runtime/identity", "/api/runtime/principal"]),
  serviceRoute("core.governed-tasks", "governedTasks", (tasks, { runtime, auth }) => {
    const controlPanel = runtimeCapabilityService(runtime, "core.control-panel", "controlPanel");
    return (request, response, url) => handleGovernedTaskRoutes(request, response, url, {
      tasks,
      controlPanel,
      auth
    });
  }, ["/api/runtime/governed-tasks", "/api/runtime/backups"]),
  serviceRoute("core.persistence", "persistence", (persistence, { runtime, auth }) => {
    const objects = runtimeCapabilityService(runtime, "core.objects", "objects");
    const workflowLineage = runtimeCapabilityService(runtime, "core.workflow-lineage", "workflowLineage");
    const projects = runtimeCapabilityService(runtime, "core.projects", "projects");
    const aipControl = runtimeCapabilityService(runtime, "core.aip-control", "aipControl");
    const resourceManagement = runtimeCapabilityService(runtime, "core.resource-management", "resourceManagement");
    const dataConnection = runtimeCapabilityService(runtime, "core.data-connections", "dataConnection");
    const ontology = runtimeCapabilityService(runtime, "core.ontology", "ontology");
    const logic = runtimeCapabilityService(runtime, "core.logic", "logic");
    const tools = runtimeCapabilityService(runtime, "core.tools", "tools");
    const materializationWorker = createPlatformCoreMaterializationWorkerService({
      appRoot: process.env.PLATFORM_APP_ROOT ?? process.cwd(),
      persistence,
      resolveObjectSecurityPrincipal: auth?.resolveObjectSecurityPrincipal
        ? (principalId, tenant) => auth.resolveObjectSecurityPrincipal!(principalId, tenant)
        : undefined,
      services: {
        aipControl,
        dataConnection,
        logic,
        objects,
        ontology,
        projects,
        resourceManagement,
        tools,
        workflowLineage
      }
    });
    return (request, response, url) => handlePersistenceRoutes(request, response, url, {
      persistence,
      materializationWorker,
      auth
    });
  }, ["/api/runtime/persistence"]),
  serviceRoute("core.projections", "projections", (projections, { runtime, auth }) => {
    const scheduler = runtimeCapabilityService(runtime, "core.projection-scheduler", "projectionScheduler");
    return (request, response, url) => handleProjectionRoutes(request, response, url, {
      projections,
      scheduler,
      auth
    });
  }, ["/api/runtime/projections"]),
  serviceRoute("core.agent-job-scheduler", "agentJobScheduler", (scheduler, { runtime, auth }) => {
    const agents = runtimeCapabilityService(runtime, "core.agents", "agents");
    return (request, response, url) => handleAgentJobSchedulerRoutes(request, response, url, {
      scheduler,
      agents,
      auth
    });
  }, ["/api/runtime/agents/jobs/scheduler", "/api/runtime/agents/jobs/dynamic-node-queue"]),
  serviceRoute("core.agent-session-cleanup-scheduler", "agentSessionCleanupScheduler", (scheduler, { auth }) =>
    (request, response, url) => handleAgentSessionCleanupSchedulerRoutes(request, response, url, {
      scheduler,
      auth
    }), ["/api/runtime/agents/sessions/cleanup-scheduler"]),
  serviceRoute("core.tools", "tools", (tools, { runtime, auth }) => {
    const projects = runtimeCapabilityService(runtime, "core.projects", "projects");
    return (request, response, url) => handleToolRoutes(request, response, url, {
      tools,
      projects,
      auth
    });
  }, ["/api/tools", "/api/toolboxes", "/api/tool-results"]),
  serviceRoute("core.mcp", "mcp", (mcp, { runtime, auth }) => {
    const projects = runtimeCapabilityService(runtime, "core.projects", "projects");
    const logic = runtimeCapabilityService(runtime, "core.logic", "logic");
    const objects = runtimeCapabilityService(runtime, "core.objects", "objects");
    const identity = runtimeCapabilityService(runtime, "core.identity", "identity");
    return (request, response, url) => handleMcpRoutes(request, response, url, {
      mcp,
      logic,
      objects,
      identity,
      projects,
      auth
    });
  }, ["/api/mcp"]),
  controlPanelRoute(),
  foundryConfigRoute(),
  serviceRoute("core.marketplace", "marketplace", (marketplace, { runtime, auth }) => {
    const projects = runtimeCapabilityService(runtime, "core.projects", "projects");
    return (request, response, url) => handleMarketplaceRoutes(request, response, url, {
      marketplace,
      projects,
      auth
    });
  }, ["/api/marketplace"]),
  notepadAiRoute(),
  notepadDocxRoute(),
  notepadCollaborationRoute(),
  projectRoute(),
  resourceManagementRoute(),
  serviceRoute("core.code", "code", (code, { runtime, auth }) => {
    const projects = runtimeCapabilityService(runtime, "core.projects", "projects");
    return (request, response, url) => handleCodeRoutes(request, response, url, {
      code,
      projects,
      auth
    });
  }, ["/api/code"]),
  serviceRoute("core.code", "code", (code, { runtime, auth }) => {
    const projects = runtimeCapabilityService(runtime, "core.projects", "projects");
    return (request, response, url) => handleFoundryCodeRoutes(request, response, url, {
      code,
      projects,
      auth
    });
  }, ["/api/foundry-code"]),
  serviceRoute("core.data-connections", "dataConnection", (dataConnection, { runtime, auth }) => {
    const projects = runtimeCapabilityService(runtime, "core.projects", "projects");
    const streamKernel = runtimeCapabilityService(
      runtime,
      "core.data-connections.stream-kernel",
      "dataConnectionStreamKernel"
    );
    const streamWorkers = runtimeCapabilityService(
      runtime,
      "core.data-connections.stream-workers",
      "dataConnectionStreamWorkers"
    );
    return (request, response, url) => handleDataConnectionRoutes(request, response, url, {
      dataConnection,
      projects,
      streamKernel,
      streamWorkers,
      auth
    });
  }, ["/api/data-connection"]),
  modelStudioRoute(),
  modelResourceRoute(),
  vectorStoreRoute(),
  pipelineRoute(),
  sqlStudioRoute(),
  workflowLineageRoute(),
  aipControlRoute(),
  aiRoute(),
  actionRoute(),
  serviceRoute("core.logic", "logic", (logic, { runtime, auth }) => {
    const projects = runtimeCapabilityService(runtime, "core.projects", "projects");
    const developerApplications = runtimeCapabilityService(runtime, "core.developer-applications", "developerApplications");
    const code = runtimeCapabilityService(runtime, "core.code", "code");
    const objects = runtimeCapabilityService(runtime, "core.objects", "objects");
    return (request, response, url) => handleLogicRoutes(request, response, url, {
      logic,
      code,
      objects,
      projects,
      developerApplications,
      auth
    });
  }, ["/api/logic"]),
  serviceRoute("core.ontology", "ontology", (ontology, { runtime, auth }) => {
    const actions = runtimeCapabilityService(runtime, "core.actions", "actions");
    const actionBranches = runtimeCapabilityService(runtime, "core.actions.branches", "actionBranches");
    const logic = runtimeCapabilityService(runtime, "core.logic", "logic");
    const objects = runtimeCapabilityService(runtime, "core.objects", "objects");
    const projects = runtimeCapabilityService(runtime, "core.projects", "projects");
    const persistence = runtimeCapabilityService(runtime, "core.persistence", "persistence");
    const foundryConfig = runtimeCapabilityService(runtime, "core.foundry-config", "foundryConfig");
    return (request, response, url) => handleOntologyRoutes(request, response, url, {
      ontology,
      actions,
      actionBranches,
      logic,
      objects,
      foundryConfig,
      projects,
      auth,
      persistence,
      namespace: runtime.id
    });
  }, ["/api/ontology"]),
  objectRoute(),
  machineryRoute(),
  assetGraphRoute(),
  serviceRoute("core.analysis", "analysis", (analysis, { runtime, auth }) => {
    const projects = runtimeCapabilityService(runtime, "core.projects", "projects");
    return (request, response, url) => handleAnalysisRoutes(request, response, url, {
      analysis,
      projects,
      auth
    });
  }, ["/api/analysis"]),
  serviceRoute("core.simulation", "simulation", (simulation, { runtime, auth }) => {
    const projects = runtimeCapabilityService(runtime, "core.projects", "projects");
    const objects = runtimeCapabilityService(runtime, "core.objects", "objects");
    const workerCallbacks = runtimeCapabilityService(runtime, "core.simulation.worker-callbacks", "simulationWorkerCallbacks");
    const workerClaims = runtimeCapabilityService(runtime, "core.simulation.worker-claims", "simulationWorkerClaims");
    const workerTelemetry = runtimeCapabilityService(runtime, "core.simulation.worker-telemetry", "simulationWorkerTelemetry");
    const workerSamplerCoordination = runtimeCapabilityService(
      runtime,
      "core.simulation.worker-fleet-sampler-coordination",
      "simulationWorkerFleetSamplerCoordination"
    );
    const workerFleetScaling = runtimeCapabilityService(
      runtime,
      "core.simulation.worker-fleet-scaling",
      "simulationWorkerFleetScaling"
    );
    const governedTasks = runtimeCapabilityService(runtime, "core.governed-tasks", "governedTasks");
    const proposals = runtimeCapabilityService(runtime, "write.proposals", "writeProposals");
    const workerFleetCapacityHandoffs = governedTasks && proposals
      ? createSimulationWorkerFleetCapacityHandoffService({ governedTasks, proposals })
      : undefined;
    const workerJobEnqueues = runtimeCapabilityService(runtime, "core.simulation.worker-job-enqueues", "simulationWorkerJobEnqueues");
    const workerJobQueries = runtimeCapabilityService(runtime, "core.simulation.worker-job-queries", "simulationWorkerJobQueries");
    const workerResultQueries = runtimeCapabilityService(runtime, "core.simulation.worker-result-queries", "simulationWorkerResultQueries");
    const workerOutputReplayQueries = runtimeCapabilityService(
      runtime,
      "core.simulation.worker-output-replay-queries",
      "simulationWorkerOutputReplayQueries"
    );
    return (request, response, url) => handleSimulationRoutes(request, response, url, {
      simulation,
      workerCallbacks,
      workerClaims,
      workerMetrics: workerTelemetry,
      workerTelemetry,
      workerSamplerCoordination,
      workerFleetScaling,
      workerFleetCapacityHandoffs,
      workerOperations: workerClaims,
      workerRegistrations: workerClaims,
      workerJobEnqueues,
      workerJobQueries,
      workerOutputReplayQueries,
      workerResultQueries,
      objects,
      projects,
      auth
    });
  }, ["/api/simulations", "/api/simulation-runs", "/api/simulation-workers"]),
  serviceRoute("content.document-index", "documentContent", (documentContent, { runtime, auth }) => {
    const projects = runtimeCapabilityService(runtime, "core.projects", "projects");
    return (request, response, url) => handleDocumentContentRoutes(request, response, url, {
      documentContent,
      projects,
      auth
    });
  }, ["/api/document-content"]),
  serviceRoute("core.memory", "memory", (memory, { runtime, auth }) => {
    const projects = runtimeCapabilityService(runtime, "core.projects", "projects");
    return (request, response, url) => handleMemoryRoutes(request, response, url, {
      memory,
      projects,
      auth
    });
  }, ["/api/memory"]),
  publicAgentLiteRoute(),
  agentRoute(),
  workshopRoute(),
  serviceRoute("core.applications", "applications", (applications, { runtime, auth }) => {
    const projects = runtimeCapabilityService(runtime, "core.projects", "projects");
    const ontology = runtimeCapabilityService(runtime, "core.ontology", "ontology");
    const objects = runtimeCapabilityService(runtime, "core.objects", "objects");
    const actions = runtimeCapabilityService(runtime, "core.actions", "actions");
    const foundryConfig = runtimeCapabilityService(runtime, "core.foundry-config", "foundryConfig");
    const tools = runtimeCapabilityService(runtime, "core.tools", "tools");
    const agents = runtimeCapabilityService(runtime, "core.agents", "agents");
    const logic = runtimeCapabilityService(runtime, "core.logic", "logic");
    const proposals = runtimeCapabilityService(runtime, "write.proposals", "writeProposals");
    const persistence = runtimeCapabilityService(runtime, "core.persistence", "persistence");
    return (request, response, url) => handleApplicationRoutes(request, response, url, {
      applications,
      agents,
      projects,
      auth,
      ontology,
      objects,
      actions,
      foundryConfig,
      tools,
      logic,
      proposals,
      persistence,
      persistenceNamespace: runtime.id,
      operationalRefreshIntervalMs: platformOperationalApplicationRefreshConfig().intervalMs,
      operationalSceneReadPolicy: platformOperationalApplicationSceneReadConfig(),
      capabilityAvailable: (capabilityId) => runtime.capabilities.has(capabilityId)
    });
  }, ["/api/apps", "/api/operational-apps"]),
  serviceRoute("core.developer-applications", "developerApplications", (developerApplications, { runtime, auth }) => {
    const projects = runtimeCapabilityService(runtime, "core.projects", "projects");
    return async (request, response, url) => {
      if (await handleDeveloperApplicationRoutes(request, response, url, {
        developerApplications,
        projects,
        auth
      })) return true;
      return handleOsdkRegistryRoutes(request, response, url, {
        developerApplications,
        projects,
        auth
      });
    };
  }, ["/api/developer-applications", "/api/osdk-registry"])
];

function mapTileRoute(): PlatformRouteContribution {
  return {
    id: "core.map-tiles",
    buildRouteEntry: () => route("core.map-tiles", handleMapTileRoutes, ["/api/map"])
  };
}

export const PLATFORM_SERVICE_ROUTES_AFTER_PLUGINS: PlatformRouteContribution[] = [
  governedWriteRoute(),
  serviceRoute("core.assistant", "assistant", (assistant, { runtime, auth }) => {
    const projects = runtimeCapabilityService(runtime, "core.projects", "projects");
    return (request, response, url) => handleAssistantRoutes(request, response, url, {
      assistant,
      projects,
      auth
    });
  }, ["/api/ask"])
];

export function runtimeRoute(): PlatformRouteContribution {
  return {
    id: "runtime",
    buildRouteEntry: ({ runtime, presets, plugins, pluginDescriptors, pluginRegistry, pluginRegistrySnapshot, auth }) => {
      const projects = runtimeCapabilityService(runtime, "core.projects", "projects");
      return route("runtime", (request, response, url) =>
        handleRuntimeRoutes(request, response, url, {
          runtime,
          presets,
          plugins,
          pluginDescriptors,
          pluginRegistry,
          pluginRegistrySnapshot,
          projects,
          auth
        }), ["/api/runtime"]);
    }
  };
}

function governedWriteRoute(): PlatformRouteContribution {
  return {
    id: "governed-write",
    buildRouteEntry: ({ appRoot, runtime, auth }) => {
      const proposals = runtimeCapabilityService(runtime, "write.proposals", "writeProposals");
      const persistence = runtimeCapabilityService(runtime, "core.persistence", "persistence");
      const dryRuns = runtimeCapabilityService(runtime, "write.dry-runs", "writeDryRuns");
      const executions = runtimeCapabilityService(runtime, "write.executions", "writeExecutions");
      const actions = runtimeCapabilityService(runtime, "core.actions", "actions");
      const actionBranches = runtimeCapabilityService(
        runtime,
        "core.actions.branches",
        "actionBranches"
      );
      const objects = runtimeCapabilityService(runtime, "core.objects", "objects");
      const ontology = runtimeCapabilityService(runtime, "core.ontology", "ontology");
      const identity = runtimeCapabilityService(runtime, "core.identity", "identity");
      const projects = runtimeCapabilityService(runtime, "core.projects", "projects");
      const controlPanel = runtimeCapabilityService(runtime, "core.control-panel", "controlPanel");
      const developerApplications = runtimeCapabilityService(runtime, "core.developer-applications", "developerApplications");
      const simulation = runtimeCapabilityService(runtime, "core.simulation", "simulation");
      const foundryConfig = runtimeCapabilityService(runtime, "core.foundry-config", "foundryConfig");
      const governedTasks = runtimeCapabilityService(runtime, "core.governed-tasks", "governedTasks");
      const workerFleetCapacityHandoffs = governedTasks && proposals
        ? createSimulationWorkerFleetCapacityHandoffService({ governedTasks, proposals })
        : undefined;
      const attachments = persistence
        ? new ActionAttachmentService(
            createActionBlobStore(appRoot, runtime.id),
            persistence,
            runtime.id
          )
        : undefined;
      const media = persistence
        ? new ActionMediaService(
            createActionBlobStore(appRoot, runtime.id),
            persistence,
            runtime.id
          )
        : undefined;
      return route("governed-write", proposals && dryRuns && executions
        ? (request, response, url) => handleGovernedWriteRoutes(request, response, url, {
            proposals,
            persistence,
            attachments,
            media,
            dryRuns,
            executions,
            actions,
            controlPanel,
            objects,
            ontology,
            identity,
            projects,
            developerApplications,
            simulation,
            foundryConfig,
            actionBranches,
            workerFleetCapacityHandoffs,
            auth
          })
        : noopRouteHandler, ["/api/proposals", "/api/actions/proposals"]);
    }
  };
}

function pipelineRoute(): PlatformRouteContribution {
  return {
    id: "core.pipeline",
    buildRouteEntry: ({ runtime, auth }) => {
      const pipeline = runtimeCapabilityService(runtime, "core.pipeline", "pipeline");
      const projects = runtimeCapabilityService(runtime, "core.projects", "projects");
      return route("core.pipeline", pipeline
        ? (request, response, url) => handlePipelineRoutes(request, response, url, {
            pipeline,
            projects,
            auth
          })
        : noopRouteHandler, ["/api/pipeline"]);
    }
  };
}

function modelStudioRoute(): PlatformRouteContribution {
  return {
    id: "core.model-studio",
    buildRouteEntry: ({ runtime, auth }) => {
      const modelStudio = runtimeCapabilityService(runtime, "core.model-studio", "modelStudio");
      const projects = runtimeCapabilityService(runtime, "core.projects", "projects");
      return route("core.model-studio", modelStudio
        ? (request, response, url) => handleModelStudioRoutes(request, response, url, {
            modelStudio,
            projects,
            auth
          })
        : noopRouteHandler, ["/api/model-studio"]);
    }
  };
}

function modelResourceRoute(): PlatformRouteContribution {
  return {
    id: "core.model-resources",
    buildRouteEntry: ({ runtime, auth }) => {
      const modelResources = runtimeCapabilityService(runtime, "core.model-resources", "modelResources");
      return route("core.model-resources", modelResources
        ? (request, response, url) => handleModelResourceRoutes(request, response, url, {
            modelResources,
            auth
          })
        : noopRouteHandler, ["/api/model-resources"]);
    }
  };
}

function vectorStoreRoute(): PlatformRouteContribution {
  return {
    id: "core.vector-store",
    buildRouteEntry: ({ runtime, auth }) => {
      const vectorStore = runtimeCapabilityService(runtime, "core.vector-store", "vectorStore");
      return route("core.vector-store", vectorStore
        ? (request, response, url) => handleVectorStoreRoutes(request, response, url, {
            vectorStore,
            auth
          })
        : noopRouteHandler, ["/api/vector-store"]);
    }
  };
}

function sqlStudioRoute(): PlatformRouteContribution {
  return {
    id: "core.sql-studio",
    buildRouteEntry: ({ runtime, auth }) => {
      const sqlStudio = runtimeCapabilityService(runtime, "core.sql-studio", "sqlStudio");
      const projects = runtimeCapabilityService(runtime, "core.projects", "projects");
      return route("core.sql-studio", sqlStudio
        ? (request, response, url) => handleSqlStudioRoutes(request, response, url, {
            sqlStudio,
            projects,
            auth
          })
        : noopRouteHandler, ["/api/sql-studio"]);
    }
  };
}

function workflowLineageRoute(): PlatformRouteContribution {
  return {
    id: "core.workflow-lineage",
    buildRouteEntry: ({ runtime, auth }) => {
      const workflowLineage = runtimeCapabilityService(runtime, "core.workflow-lineage", "workflowLineage");
      const projects = runtimeCapabilityService(runtime, "core.projects", "projects");
      return route("core.workflow-lineage", workflowLineage
        ? (request, response, url) => handleWorkflowLineageRoutes(request, response, url, {
          workflowLineage,
          projects,
          auth
        })
        : noopRouteHandler, ["/api/workflow-lineage"]);
    }
  };
}

function controlPanelRoute(): PlatformRouteContribution {
  return {
    id: "core.control-panel",
    buildRouteEntry: ({ runtime, auth }) => {
      const controlPanel = runtimeCapabilityService(runtime, "core.control-panel", "controlPanel");
      return route("core.control-panel", controlPanel
        ? (request, response, url) => handleControlPanelRoutes(request, response, url, {
            controlPanel,
            auth
          })
        : noopRouteHandler, ["/api/control-panel"]);
    }
  };
}

function foundryConfigRoute(): PlatformRouteContribution {
  return {
    id: "core.foundry-config",
    buildRouteEntry: ({ runtime, auth }) => {
      const foundryConfig = runtimeCapabilityService(runtime, "core.foundry-config", "foundryConfig");
      const projects = runtimeCapabilityService(runtime, "core.projects", "projects");
      return route("core.foundry-config", foundryConfig
        ? (request, response, url) => handleFoundryConfigRoutes(request, response, url, {
            foundryConfig,
            projects,
            auth
          })
        : noopRouteHandler, ["/api/foundry-config"]);
    }
  };
}

function aipControlRoute(): PlatformRouteContribution {
  return {
    id: "core.aip-control",
    buildRouteEntry: ({ runtime, auth }) => {
      const aipControl = runtimeCapabilityService(runtime, "core.aip-control", "aipControl");
      return route("core.aip-control", aipControl
        ? (request, response, url) => handleAipControlRoutes(request, response, url, {
            aipControl,
            auth
          })
        : noopRouteHandler, ["/api/aip-control"]);
    }
  };
}

function assetGraphRoute(): PlatformRouteContribution {
  return {
    id: "core.asset-graph",
    buildRouteEntry: ({ runtime, auth }) => {
      const assetGraph = runtimeCapabilityService(runtime, "core.asset-graph", "assetGraph");
      const projects = runtimeCapabilityService(runtime, "core.projects", "projects");
      return route("core.asset-graph", assetGraph
        ? (request, response, url) => handleAssetGraphRoutes(request, response, url, {
            assetGraph,
            projects,
            auth
          })
        : noopRouteHandler, ["/api/assets"]);
    }
  };
}

function aiRoute(): PlatformRouteContribution {
  return {
    id: "core.ai-scenarios",
    buildRouteEntry: ({ runtime, auth }) => {
      const ai = runtimeCapabilityService(runtime, "core.ai-scenarios", "ai");
      const objects = runtimeCapabilityService(runtime, "core.objects", "objects");
      const identity = runtimeCapabilityService(runtime, "core.identity", "identity");
      const projects = runtimeCapabilityService(runtime, "core.projects", "projects");
      return route("core.ai-scenarios", ai
        ? (request, response, url) => handleAiRoutes(request, response, url, {
            ai,
            objects,
            identity,
            projects,
            auth
          })
        : noopRouteHandler, ["/api/ai"]);
    }
  };
}

function actionRoute(): PlatformRouteContribution {
  return {
    id: "core.actions",
    buildRouteEntry: ({ appRoot, runtime, auth }) => {
      const actions = runtimeCapabilityService(runtime, "core.actions", "actions");
      const schedules = runtimeCapabilityService(
        runtime,
        "core.actions.schedules",
        "actionSchedules"
      );
      const foundryConfig = runtimeCapabilityService(runtime, "core.foundry-config", "foundryConfig");
      const objects = runtimeCapabilityService(runtime, "core.objects", "objects");
      const identity = runtimeCapabilityService(runtime, "core.identity", "identity");
      const modelStudio = runtimeCapabilityService(runtime, "core.model-studio", "modelStudio");
      const projects = runtimeCapabilityService(runtime, "core.projects", "projects");
      const persistence = runtimeCapabilityService(runtime, "core.persistence", "persistence");
      const ontology = runtimeCapabilityService(runtime, "core.ontology", "ontology");
      const actionTestRuns = runtimeCapabilityService(runtime, "core.actions.test-runs", "actionTestRuns");
      const attachments = persistence
        ? new ActionAttachmentService(
            createActionBlobStore(appRoot, runtime.id),
            persistence,
            runtime.id
          )
        : undefined;
      const media = persistence
        ? new ActionMediaService(
            createActionBlobStore(appRoot, runtime.id),
            persistence,
            runtime.id
          )
        : undefined;
      const controlPanel = runtimeCapabilityService(runtime, "core.control-panel", "controlPanel");
      const developerApplications = runtimeCapabilityService(runtime, "core.developer-applications", "developerApplications");
      return route("core.actions", actions
        ? (request, response, url) => handleActionRoutes(request, response, url, {
            actions,
            foundryConfig,
            objects,
            identity,
            modelStudio,
            projects,
            persistence,
            attachments,
            media,
            schedules,
            ontology,
            actionTestRuns,
            controlPanel,
            developerApplications,
            auth
          })
        : noopRouteHandler, ["/api/action-types", "/api/action-validations", "/api/action-attachments", "/api/action-schedules", "/api/media-sets"]);
    }
  };
}

function objectRoute(): PlatformRouteContribution {
  return {
    id: "core.objects",
    buildRouteEntry: ({ runtime, auth }) => {
      const objects = runtimeCapabilityService(runtime, "core.objects", "objects");
      const identity = runtimeCapabilityService(runtime, "core.identity", "identity");
      const projects = runtimeCapabilityService(runtime, "core.projects", "projects");
      const developerApplications = runtimeCapabilityService(runtime, "core.developer-applications", "developerApplications");
      const persistence = runtimeCapabilityService(runtime, "core.persistence", "persistence");
      const foundryConfig = runtimeCapabilityService(runtime, "core.foundry-config", "foundryConfig");
      const ontology = runtimeCapabilityService(runtime, "core.ontology", "ontology");
      return route("core.objects", objects
        ? (request, response, url) => handleObjectRoutes(request, response, url, {
            objects,
            identity,
            projects,
            developerApplications,
            persistence,
            foundryConfig,
            ontology,
            namespace: runtime.id,
            auth
          })
        : noopRouteHandler, ["/api/objects", "/api/object-sets", "/api/object-links", "/api/object-tiles"]);
    }
  };
}

function machineryRoute(): PlatformRouteContribution {
  return {
    id: "core.machinery",
    buildRouteEntry: ({ runtime, auth }) => {
      const objects = runtimeCapabilityService(runtime, "core.objects", "objects");
      const projects = runtimeCapabilityService(runtime, "core.projects", "projects");
      const ontology = runtimeCapabilityService(runtime, "core.ontology", "ontology");
      const marketplace = runtimeCapabilityService(runtime, "core.marketplace", "marketplace");
      const pipeline = runtimeCapabilityService(runtime, "core.pipeline", "pipeline");
      const persistence = runtimeCapabilityService(runtime, "core.persistence", "persistence");
      return route("core.machinery", objects && projects && ontology && marketplace && pipeline
        ? (request, response, url) => handleMachineryRoutes(request, response, url, {
            objects,
            ontology,
            marketplace,
            pipeline,
            projects,
            ...(persistence ? {
              objectIndex: (options) => readActiveOntologyObjectIndex(persistence, {
                namespace: runtime.id,
                options: {
                  ...options,
                  scope: "project"
                }
              })
            } : {}),
            auth,
          })
        : noopRouteHandler, ["/api/machinery"]);
    },
  };
}

function agentRoute(): PlatformRouteContribution {
  return {
    id: "core.agents",
    buildRouteEntry: ({ appRoot, runtime, auth }) => {
      const agents = runtimeCapabilityService(runtime, "core.agents", "agents");
      const objects = runtimeCapabilityService(runtime, "core.objects", "objects");
      const tools = runtimeCapabilityService(runtime, "core.tools", "tools");
      const logic = runtimeCapabilityService(runtime, "core.logic", "logic");
      const projects = runtimeCapabilityService(runtime, "core.projects", "projects");
      const dataConnectionStreamKernel = runtimeCapabilityService(
        runtime,
        "core.data-connections.stream-kernel",
        "dataConnectionStreamKernel"
      );
      const voiceMediaStore = createPlatformBlobStore(appRoot, { namespace: runtime.id });
      return route("core.agents", agents
        ? (request, response, url) => handleAgentRoutes(request, response, url, {
            agents,
            objects,
            tools,
            logic,
            projects,
            dataConnectionStreamKernel,
            readVoiceMedia: (blobRef) => voiceMediaStore.read(blobRef),
            auth
          })
        : noopRouteHandler, ["/api/agents"]);
    }
  };
}

function publicAgentLiteRoute(): PlatformRouteContribution {
  return {
    id: "core.agents.public-lite",
    buildRouteEntry: ({ runtime }) => {
      const agents = runtimeCapabilityService(runtime, "core.agents", "agents");
      const objects = runtimeCapabilityService(runtime, "core.objects", "objects");
      const tools = runtimeCapabilityService(runtime, "core.tools", "tools");
      const logic = runtimeCapabilityService(runtime, "core.logic", "logic");
      const rateLimits = runtimeCapabilityService(runtime, "core.rate-limits", "rateLimits");
      return route("core.agents.public-lite", agents
        ? (request, response, url) => handlePublicAgentLiteRoutes(request, response, url, {
            agents,
            rateLimits,
            objects,
            tools,
            logic
          })
        : noopRouteHandler, ["/api/public/agent-lite"]);
    }
  };
}

function workshopRoute(): PlatformRouteContribution {
  return {
    id: "core.workshop",
    buildRouteEntry: ({ appRoot, runtime, auth }) => {
      const workshop = runtimeCapabilityService(runtime, "core.workshop", "workshop");
      const ontology = runtimeCapabilityService(runtime, "core.ontology", "ontology");
      const actions = runtimeCapabilityService(runtime, "core.actions", "actions");
      const tools = runtimeCapabilityService(runtime, "core.tools", "tools");
      const objects = runtimeCapabilityService(runtime, "core.objects", "objects");
      const logic = runtimeCapabilityService(runtime, "core.logic", "logic");
      const identity = runtimeCapabilityService(runtime, "core.identity", "identity");
      const projects = runtimeCapabilityService(runtime, "core.projects", "projects");
      const controlPanel = runtimeCapabilityService(runtime, "core.control-panel", "controlPanel");
      const foundryConfig = runtimeCapabilityService(runtime, "core.foundry-config", "foundryConfig");
      const proposals = runtimeCapabilityService(runtime, "write.proposals", "writeProposals");
      const persistence = runtimeCapabilityService(runtime, "core.persistence", "persistence");
      const attachments = persistence
        ? new ActionAttachmentService(
            createActionBlobStore(appRoot, runtime.id),
            persistence,
            runtime.id
          )
        : undefined;
      const media = persistence
        ? new ActionMediaService(
            createActionBlobStore(appRoot, runtime.id),
            persistence,
            runtime.id
          )
        : undefined;
      return route("core.workshop", workshop
        ? (request, response, url) => handleWorkshopRoutes(request, response, url, {
            workshop,
            ontology,
            actions,
            tools,
            objects,
            logic,
            identity,
            projects,
            controlPanel,
            foundryConfig,
            proposals,
            persistence,
            attachments,
            media,
            publishApprovalRequired: workshopPublishApprovalRequired(),
            auth
          })
        : noopRouteHandler, ["/api/workshop"]);
    }
  };
}

function projectRoute(): PlatformRouteContribution {
  return {
    id: "core.projects",
    buildRouteEntry: ({ runtime, auth }) => {
      const projects = runtimeCapabilityService(runtime, "core.projects", "projects");
      const actions = runtimeCapabilityService(runtime, "core.actions", "actions");
      const logic = runtimeCapabilityService(runtime, "core.logic", "logic");
      const controlPanel = runtimeCapabilityService(runtime, "core.control-panel", "controlPanel");
      const ontology = runtimeCapabilityService(runtime, "core.ontology", "ontology");
      const objects = runtimeCapabilityService(runtime, "core.objects", "objects");
      const persistence = runtimeCapabilityService(runtime, "core.persistence", "persistence");
      const foundryConfig = runtimeCapabilityService(runtime, "core.foundry-config", "foundryConfig");
      return route("core.projects", projects
          ? (request, response, url) => handleProjectRoutes(request, response, url, {
            projects,
            actions,
            logic,
            controlPanel,
            ontology,
            objects,
            persistence,
            foundryConfig,
            objectIndexNamespace: runtime.id,
            auth
          })
        : noopRouteHandler, ["/api/projects"]);
    }
  };
}

function notepadCollaborationRoute(): PlatformRouteContribution {
  return {
    id: "core.notepad-collaboration",
    buildRouteEntry: ({ runtime, auth, notepadCollaboration }) => {
      const projects = runtimeCapabilityService(runtime, "core.projects", "projects");
      return route("core.notepad-collaboration", projects && notepadCollaboration
        ? (request, response, url) => handlePlatformNotepadCollaborationRoutes(request, response, url, {
            projects,
            collaboration: notepadCollaboration,
            auth
          })
        : noopRouteHandler, ["/api/projects"]);
    }
  };
}

function notepadDocxRoute(): PlatformRouteContribution {
  return {
    id: "core.notepad-docx",
    buildRouteEntry: ({ runtime, auth }) => {
      const projects = runtimeCapabilityService(runtime, "core.projects", "projects");
      return route("core.notepad-docx", projects
        ? (request, response, url) => handlePlatformNotepadDocxRoutes(request, response, url, { projects, auth })
        : noopRouteHandler, ["/api/projects"]);
    }
  };
}

function notepadAiRoute(): PlatformRouteContribution {
  return {
    id: "core.notepad-ai",
    buildRouteEntry: ({ appRoot, runtime, auth }) => {
      const projects = runtimeCapabilityService(runtime, "core.projects", "projects");
      const persistence = runtimeCapabilityService(runtime, "core.persistence", "persistence");
      const vectorStore = runtimeCapabilityService(runtime, "core.vector-store", "vectorStore");
      const notepadAiJobScheduler = runtimeCapabilityService(
        runtime,
        "core.notepad-ai-job-scheduler",
        "notepadAiJobScheduler"
      );
      return route("core.notepad-ai", projects
        ? async (request, response, url) => {
            const common = {
              projects,
              persistence,
              storage: { namespace: runtime.id },
              auth
            };
            if (await handlePlatformNotepadAiSessionRoutes(request, response, url, common)) return true;
            if (await handlePlatformNotepadAiJobRoutes(request, response, url, {
              ...common,
              workerAvailable: notepadAiJobScheduler?.status().started === true
            })) return true;
            if (await handlePlatformNotepadAiAuditRoutes(request, response, url, common)) return true;
            return handlePlatformNotepadAiRoutes(request, response, url, {
              ...common,
              appRoot,
              vectorStore
            });
          }
        : noopRouteHandler, ["/api/projects"]);
    }
  };
}

function resourceManagementRoute(): PlatformRouteContribution {
  return {
    id: "core.resource-management",
    buildRouteEntry: ({ runtime, auth }) => {
      const projects = runtimeCapabilityService(runtime, "core.projects", "projects");
      const aipControl = runtimeCapabilityService(runtime, "core.aip-control", "aipControl");
      const resourceManagement = runtimeCapabilityService(runtime, "core.resource-management", "resourceManagement");
      return route("core.resource-management", projects
        ? (request, response, url) => handleResourceManagementRoutes(request, response, url, {
            projects,
            aipControl,
            resourceManagement,
            auth
          })
        : noopRouteHandler, ["/api/resource-management"]);
    }
  };
}
