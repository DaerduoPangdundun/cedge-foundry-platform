import type {
  OntologyStorageKernelMetadata
} from "#shared/ontology";
import type {
  PlatformActionService,
  PlatformFoundryConfigService,
  PlatformLogicService,
  PlatformObjectService,
  PlatformOntologyService
} from "../../core/runtime/platform_runtime_services.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformAuthService } from "../../platform/identity/platform_auth.js";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import type { PlatformAuthUser } from "../../platform/identity/platform_auth.js";
import type { ResolvedPlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import type { PlatformActionBranchService } from "../../actions/branching/action_branch_service.js";
import type { PlatformObjectSetAccessRequest } from "#shared/objects";

export interface OntologyRouteContext {
  ontology: PlatformOntologyService;
  actions?: PlatformActionService;
  actionBranches?: PlatformActionBranchService;
  logic?: PlatformLogicService;
  foundryConfig?: PlatformFoundryConfigService;
  projects?: PlatformProjectService;
  auth?: PlatformAuthService;
  persistence?: PlatformPersistenceService;
  objects?: PlatformObjectService;
  /** Set by the route handler after verifying the session and the exact URL scope. */
  objectReadAccess?: PlatformObjectSetAccessRequest;
  namespace?: string;
}

/**
 * Request-scoped dependencies shared by the Ontology Manager route families.
 * Keeping this contract here lets each family own its route matching and
 * validation without repeating the same twelve-argument function signature.
 */
export interface OntologyRouteRequestContext {
  request: IncomingMessage;
  response: ServerResponse;
  url: URL;
  context: OntologyRouteContext;
  user: PlatformAuthUser;
  tenant: ResolvedPlatformTenantScope;
  foundryConfig?: PlatformFoundryConfigService;
  namespace: string;
}

export interface OntologyRouteKernelOptions {
  activeView?: OntologyStorageKernelMetadata["activeView"];
}

export const ONTOLOGY_DATASET_KERNEL_NAMESPACE = "foundry";

export function ontologyControlPlaneNamespace(context: Pick<OntologyRouteContext, "namespace">): string {
  return context.namespace?.trim() || ONTOLOGY_DATASET_KERNEL_NAMESPACE;
}

export function currentOntologyRegistry(ontologyService: PlatformOntologyService, projectId?: string) {
  return ontologyService.registry(projectId ? { scope: "project", projectId } : undefined);
}

export function readOntologyAuthoringRegistry(
  ontologyService: PlatformOntologyService,
  tenant: ResolvedPlatformTenantScope,
  projectId?: string
) {
  const scope = { ...tenant, ...(projectId ? { projectId, scope: "project" as const } : {}) };
  return ontologyService.readRegistryForAuthoring?.(scope)
    ?? ontologyService.registryForAuthoring?.(scope)
    ?? ontologyService.readRegistry?.(scope)
    ?? ontologyService.registry(scope);
}
