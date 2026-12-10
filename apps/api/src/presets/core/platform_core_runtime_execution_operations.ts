import type { PlatformRuntimeServices } from "../../core/runtime/platform_runtime_services.js";
import type { PlatformAuthService } from "../../platform/identity/platform_auth.js";
import type { ResolvedPlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import { dataConnectionOperationContributions } from "../../data_connection/public_operations/data_connection_operations.js";
import { codeOperationContributions } from "../../code/operations/code_operations.js";
import { pipelineOperationContributions } from "../../pipeline/operations/pipeline_operations.js";
import { createPipelineBuildService } from "../../pipeline/builds/pipeline_build_service.js";
import { PipelineBuildWorkerScheduler } from "../../pipeline/builds/pipeline_build_worker_scheduler.js";
import { pipelineBuildWorkerConfig } from "../../core/runtime/config/pipeline_build_worker_config.js";
import { attachConnectorPluginOperationAuthority } from "../../plugins/operations/connector_plugin_operations.js";
import { createMcpOAuthService } from "../../platform/mcp/oauth/platform_mcp_oauth_service.js";
import { platformMcpOAuthConfig } from "../../core/runtime/config/platform_mcp_oauth_config.js";
import { notepadOperationContributions } from "../../platform/notepad/operations/notepad_operations.js";
import { platformMcpOAuthConsentTargets } from "../../platform/mcp/oauth/platform_mcp_oauth_targets.js";
import { projectFileOperationContributions } from "../../platform/projects/file-operations/file_operations.js";
import {projectFileUploadOperationContributions} from "../../platform/projects/file-operations/file_upload_operations.js";
import {createFileUploadService} from "../../platform/projects/file-operations/file_upload_service.js";
import {createPlatformBlobStore} from "../../core/persistence/platform_blob_store.js";
import { bindPlatformRuntimeModelAuthority } from "../../core/runtime/security/platform_runtime_model_authority.js";
import { memoryOperationContributions } from "../../memory/operations/memory_operations.js";
import { createFunctionModelAuthorityService } from "../../platform/model-resources/platform_function_model_authority.js";
import {attachPlatformCoreOutboundMcp} from "./platform_core_runtime_mcp_outbound.js";
import type {PlatformStorageOptions} from "../../core/persistence/platform_storage.js";
import {attachPlatformCoreNativeApplications,assertPlatformCoreNativeApplicationOwner} from "./platform_core_runtime_native_applications.js";
import {attachPlatformCoreMaps,assertPlatformCoreMapsOwner} from "./platform_core_runtime_maps.js";
import {createNativeOperationCredentialAuthority} from "../../platform/operations/platform_operation_native_credential.js";
import {assertPlatformCoreWorkflowOwner} from "./platform_core_runtime_workflow_operations.js";
import {attachPlatformCoreMcpTasks,assertPlatformCoreMcpTasksOwner} from "./platform_core_runtime_mcp_tasks.js";

interface ExecutionComposition {
  configured: boolean;
  services: PlatformRuntimeServices;
  auth?: PlatformAuthService;
  namespace: string;
  tenants: ResolvedPlatformTenantScope[];
  appRoot?: string;
  storage?: PlatformStorageOptions;
  nativeApplicationTenants?: ResolvedPlatformTenantScope[];
}
const compositions = new WeakMap<object, ExecutionComposition>();
export function attachPlatformCoreExecutionOperations(services: PlatformRuntimeServices, auth?: PlatformAuthService,
  options?: { namespace: string; tenants: ResolvedPlatformTenantScope[]; appRoot?: string;
    storage?: PlatformStorageOptions; nativeApplicationTenants?: ResolvedPlatformTenantScope[] }): void {
  // Composition may clone the services bag. The actual registry owns the
  // namespace and live auth closure; different registries retain separate state.
  const owner = services.tools?.operations ?? services.projects ?? services;
  const state: ExecutionComposition = compositions.get(owner) ?? {configured: false, services, namespace: "platform-core-operations", tenants: []};
  assertPlatformCoreNativeApplicationOwner(services);
  assertPlatformCoreMapsOwner(services);
  assertPlatformCoreWorkflowOwner(services);
  assertPlatformCoreMcpTasksOwner(services,auth);
  if (options) {
    if(state.storage&&options.storage&&JSON.stringify(state.storage)!==JSON.stringify(options.storage)
      ||state.nativeApplicationTenants&&options.nativeApplicationTenants&&JSON.stringify(state.nativeApplicationTenants)!==JSON.stringify(options.nativeApplicationTenants))
      throw new Error("Native application host storage and tenant configuration cannot change within an existing registry owner.");
    if (!options.namespace.trim() || state.configured && (state.namespace !== options.namespace
      || state.appRoot && options.appRoot && state.appRoot !== options.appRoot)) throw new Error("Operation runtime configuration conflicts with its existing registry owner.");
    state.namespace = options.namespace;
    state.tenants = structuredClone(options.tenants);
    state.appRoot ??= options.appRoot;
    state.storage ??= options.storage;
    if(options.nativeApplicationTenants)state.nativeApplicationTenants=structuredClone(options.nativeApplicationTenants);
    state.configured = true;
  }
  state.services = services;
  if (auth) state.auth = auth;
  bindPlatformRuntimeModelAuthority(services.projects, state.auth);
  if (state.auth?.resolveModelAuthorityCredential) services.notepadAiJobScheduler?.attachModelAuthorityCredentialResolver?.(
    reference => state.auth!.resolveModelAuthorityCredential!(reference));
  attachConnectorPluginOperationAuthority(services, auth);
  compositions.set(owner, state);
  const registry = services.tools?.operations;
  if (!registry || !services.projects) return;
  const authority = { projects: () => state.services.projects, auth: () => state.auth };
  attachPlatformCoreMcpTasks(state);
  attachPlatformCoreOutboundMcp(state);
  attachPlatformCoreNativeApplications(state);
  attachPlatformCoreMaps(state);
  if (!services.functionModelAuthority && state.configured && state.appRoot && services.persistence?.executions) {
    services.functionModelAuthority = createFunctionModelAuthorityService({appRoot: state.appRoot, storage: {namespace: state.namespace},
      namespace: state.namespace, kernel: services.persistence.executions, persistence: services.persistence, auth: authority.auth,
      modelResources: services.modelResources, developerApplications: () => state.services.developerApplications});
  }
  if (services.memory) {
    const family = memoryOperationContributions({...authority, memory: () => services.memory});
    registry.replaceOwner(family.owner, family.operations);
  }
  const files = projectFileOperationContributions(authority);
  if(state.appRoot && services.persistence){
    const uploads=projectFileUploadOperationContributions(createFileUploadService({...authority,persistence:services.persistence,
      blobs:createPlatformBlobStore(state.appRoot,{...state.storage,namespace:state.namespace}),namespace:state.namespace}));
    files.operations.push(...uploads.operations);
  }
  registry.replaceOwner(files.owner,files.operations);
  const oauthConfig = platformMcpOAuthConfig();
  if (!services.mcpOAuth && oauthConfig && services.persistence?.executions && state.tenants[0]) {
    services.mcpOAuth = createMcpOAuthService({ ...oauthConfig, storageTenant: state.tenants[0], namespace: state.namespace,
      doubaoAppId: process.env.PLATFORM_DOUBAO_APP_ID,
      doubaoAppSecret: process.env.PLATFORM_DOUBAO_APP_SECRET,
      doubaoPublicOrigin: process.env.PLATFORM_DOUBAO_PUBLIC_ORIGIN,
      kernel: services.persistence.executions, auth: authority.auth, projects: authority.projects, operations: () => registry,
      consentTargets: (actor, projectId) => platformMcpOAuthConsentTargets({ ...authority, ontology: () => services.ontology,
        dataConnection: () => services.dataConnection, tools: () => services.tools }, actor, projectId) });
  }
  if (state.appRoot && services.persistence?.notepadAiJobs) {
    const family = notepadOperationContributions({ ...authority, persistence: () => services.persistence, namespace: () => state.namespace,
      operations: () => state.services.tools?.operations,
      appRoot: () => state.appRoot!, workerAvailable: () => services.notepadAiJobScheduler?.status().started === true });
    registry.replaceOwner(family.owner, family.operations);
  }
  if (services.dataConnection) {
    const family = dataConnectionOperationContributions({ ...authority, dataConnection: () => services.dataConnection });
    registry.replaceOwner(family.owner, family.operations);
  }
  if (services.code) {
    const family = codeOperationContributions({ ...authority, code: () => services.code, persistence: () => services.persistence, namespace: () => state.namespace });
    registry.replaceOwner(family.owner, family.operations);
  }
  if (services.pipeline) {
    const domain = { ...authority, pipeline: () => state.services.pipeline, dataConnection: () => state.services.dataConnection,
      builds: () => state.services.pipelineBuilds, tools: () => state.services.tools };
    if (!services.pipelineBuilds && services.persistence?.executions && state.tenants.length) {
      const config = pipelineBuildWorkerConfig();
      services.pipelineBuilds = createPipelineBuildService({ services: domain, kernel: services.persistence.executions, namespace: state.namespace,
        credentialAuthority:state.appRoot?createNativeOperationCredentialAuthority({appRoot:state.appRoot,namespace:state.namespace,auth:()=>state.auth}):undefined,
        supportedTenants: config.enabled ? state.tenants : [] });
      if (config.enabled) services.pipelineBuildWorkerScheduler = new PipelineBuildWorkerScheduler(services.pipelineBuilds, {
        tenants: state.tenants, workerId: `${state.namespace}:pipeline-build-worker`, ready: () => Boolean(state.auth),
        intervalMs: config.intervalMs, maxJobsPerTick: config.maxJobsPerTick,
        onError: () => console.error("Pipeline build worker tick failed; the native lease remains authoritative.")
      });
    }
    const family = pipelineOperationContributions(domain); registry.replaceOwner(family.owner, family.operations);
  }
}
