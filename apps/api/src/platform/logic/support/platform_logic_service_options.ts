import type { AipModelAccessContext } from "../../../aip_control/aip_control.js";
import type { LogicFunctionDefinition, LogicEvalSuiteDefinition, LogicPublicationSurface, LogicFunctionRuntimeConfiguration } from "#shared/logic";
import type { PlatformStorageOptions } from "../../../core/persistence/platform_storage.js";
import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import type { PlatformToolService, PlatformObjectService, PlatformOntologyService, PlatformVectorStoreService,PlatformRuntimeServices } from "../../../core/runtime/platform_runtime_services.js";
import type { PlatformProjectService } from "../../projects/platform_project_contract.js";
import type { PlatformProjectContextFilters } from "../../projects/access/project_context_filtering.js";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import type { LogicLlmClient } from "../models/platform_logic_llm_model.js";
import type { LogicEmbeddingClient } from "../models/platform_logic_embedding_model.js";
import type { LogicSpeechClient } from "../models/platform_logic_speech_model.js";
import type { PlatformModelResourceRegistryService } from "../../model-resources/platform_model_resource_registry.js";
import type { LogicDynamicFunctionRunner } from "../evaluation/platform_logic_eval_service.js";
import type { LogicIsolatedArtifactExecutor } from "../execution/platform_logic_isolated_execution.js";
import type { LogicFunctionDeploymentRuntime } from "../functions/platform_logic_function_deployments.js";
import type { LogicFunctionMonitorScopeResolver } from "../monitoring/platform_logic_monitor_scopes.js";
import type { LogicFunctionTelemetryExporter } from "../monitoring/platform_logic_otlp_exporter.js";
import type { LogicActionProposalPersistenceRuntime } from "../execution/platform_logic_execution.js";

export interface StaticLogicServiceOptions {
  code?:()=>PlatformRuntimeServices["code"];
  resolveModelPrincipal?: AipModelAccessContext["resolvePrincipal"];
  version: string;
  functions: LogicFunctionDefinition[];
  evalSuites: LogicEvalSuiteDefinition[];
  gaps: string[];
  nextActions: string[];
  appRoot: string;
  storage?: PlatformStorageOptions;
  persistence?: PlatformPersistenceService;
  tools?: PlatformToolService;
  objects?: PlatformObjectService;
  ontology?: Pick<PlatformOntologyService, "registry" | "readRegistry">;
  vectorStore?: PlatformVectorStoreService;
  projects?: PlatformProjectService;
  llm?: LogicLlmClient;
  embeddings?: LogicEmbeddingClient;
  speech?: LogicSpeechClient;
  modelResources?: PlatformModelResourceRegistryService;
  maxPublishedDraftTenantCaches?: number;
  dynamicFunctions?: (
    filters?: PlatformProjectContextFilters & PlatformTenantScope
  ) => Promise<LogicFunctionDefinition[]>;
  updateDynamicFunctionPublicationSurfaces?: (
    functionId: string,
    surfaces: LogicPublicationSurface[],
    options?: { actor?: string; filters?: PlatformProjectContextFilters & PlatformTenantScope }
  ) => Promise<LogicFunctionDefinition>;
  updateDynamicFunctionRuntimeConfiguration?: (
    functionId: string,
    configuration: LogicFunctionRuntimeConfiguration,
    options?: { actor?: string; filters?: PlatformProjectContextFilters & PlatformTenantScope }
  ) => Promise<LogicFunctionDefinition>;
  runDynamicFunction?: LogicDynamicFunctionRunner;
  isolatedArtifactExecutor?: (
    tenant: PlatformTenantScope
  ) => LogicIsolatedArtifactExecutor | undefined;
  deploymentRuntime?: LogicFunctionDeploymentRuntime;
  resolveMonitorScope?: LogicFunctionMonitorScopeResolver;
  telemetryExporter?: LogicFunctionTelemetryExporter;
  actionProposals?: LogicActionProposalPersistenceRuntime;
}
