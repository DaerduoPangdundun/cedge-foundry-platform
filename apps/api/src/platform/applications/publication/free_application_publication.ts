import {
  PLATFORM_FREE_APPLICATION_RESOURCE_TYPE,
  readFreeApplicationGovernedActionBindings,
  type PlatformFreeApplicationBridgePolicy,
  type PlatformFreeApplicationPublication
} from "#shared/applications";
import type { PlatformProjectResourceRecord } from "#shared/projects";
import type { PlatformAgentStudioService } from "../../agents/platform_agent_contract.js";
import type { PlatformProjectAccessOptions, PlatformProjectService } from "../../projects/platform_project_contract.js";
import { HttpRouteError } from "../../../http/route_helpers.js";
import { canonicalApplicationJson } from "../runtime/free_application_json.js";
import {readFreeApplicationReadPolicy} from "../access/free_application_read_policy.js";
import {readFreeApplicationLogicPolicy} from "../access/free_application_logic_policy.js";
import {readFreeApplicationConnectorReadPolicy} from "../access/free_application_connector_read_policy.js";

export const FREE_APPLICATION_SLUG_PATTERN = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/u;
const validToolName=(tool:unknown):tool is string=>typeof tool==="string"&&/^[a-zA-Z][a-zA-Z0-9_.:-]{0,199}$/u.test(tool);

export function freeApplicationPublication(resource: PlatformProjectResourceRecord): PlatformFreeApplicationPublication | null {
  if (resource.resourceType !== PLATFORM_FREE_APPLICATION_RESOURCE_TYPE) return null;
  const value = resource.metadata?.freeApplicationPublication;
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const publication = value as unknown as PlatformFreeApplicationPublication;
  if (publication.schemaVersion !== 1 || !Number.isSafeInteger(publication.version) || publication.version < 1
    || typeof publication.slug !== "string" || publication.slug.length > 80 || !FREE_APPLICATION_SLUG_PATTERN.test(publication.slug)
    || typeof publication.title !== "string" || !publication.title.trim() || typeof publication.description !== "string"
    || (publication.maturity !== "controlled_trial" && publication.maturity !== "production")
    || typeof publication.sourceTransactionId !== "string" || !publication.sourceTransactionId
    || !Array.isArray(publication.sourceFiles) || !publication.sourceFiles.length
    || !publication.artifact || typeof publication.artifact.fileId !== "string" || typeof publication.artifact.transactionId !== "string"
    || !/^[a-f0-9]{64}$/u.test(publication.artifact.sha256)
    || !publication.bridge || !Array.isArray(publication.bridge.tools) || !Array.isArray(publication.bridge.resourceIds)
    || !publication.bridge.tools.every(validToolName)
    || !publication.bridge.resourceIds.every(id => typeof id === "string" && id.trim())) return null;
  try {readFreeApplicationReadPolicy(publication.bridge);readFreeApplicationConnectorReadPolicy(publication.bridge);readFreeApplicationLogicPolicy(publication.bridge);}catch{return null;}
  return publication;
}

/** Rechecks resources and Agent authority; CAD-only applications may retain an approved capability baseline across compatible Agent edits. */
export async function resolveFreeApplicationBridge(options: {
  projectId: string;
  bridge: PlatformFreeApplicationBridgePolicy;
  projects: PlatformProjectService;
  agents?: PlatformAgentStudioService;
  access: PlatformProjectAccessOptions;
}): Promise<PlatformFreeApplicationBridgePolicy> {
  const input = options.bridge;
  if (!Array.isArray(input.tools) || !Array.isArray(input.resourceIds) || input.tools.length > 16 || input.resourceIds.length > 100
    || !input.tools.every(validToolName) || !input.resourceIds.every(id => typeof id === "string" && Boolean(id.trim()))) {
    throw new HttpRouteError("application bridge capabilities are invalid", 422);
  }
  const tools = [...new Set(input.tools)];
  const resourceIds = [...new Set(input.resourceIds)];
  const readPolicy=readFreeApplicationReadPolicy(input);
  const logicPolicy=readFreeApplicationLogicPolicy(input);
  const connectorReadPolicy=readFreeApplicationConnectorReadPolicy(input);
  let governedActions: ReturnType<typeof readFreeApplicationGovernedActionBindings>;
  try { governedActions = readFreeApplicationGovernedActionBindings(input); }
  catch { throw new HttpRouteError("application governed Action bindings are invalid", 422); }
  if (input.uploadResourceId !== undefined && !resourceIds.includes(input.uploadResourceId)) throw new HttpRouteError("application upload resource must be declared in the bridge", 422);
  if (!options.projects.getResource) throw new HttpRouteError("application resource lookup is unavailable", 503);
  for (const resourceId of resourceIds) {
    const resource = (await options.projects.getResource(options.projectId, resourceId, options.access)).resource;
    const reviewDraft = resource?.status === "draft" && resource.resourceType === "action-type"
      && governedActions.some(binding => binding.resourceId === resourceId && binding.reviewDraftId);
    if (!resource || resource.projectId !== options.projectId || resource.resourceId !== resourceId || resource.status !== "active" && !reviewDraft) {
      throw new HttpRouteError("application bridge resource is unavailable", 409);
    }
    if (governedActions.some(binding => binding.resourceId === resourceId) && resource.resourceType !== "action-type") {
      throw new HttpRouteError("application governed Action resource type is invalid", 409);
    }
  }
  let agent: PlatformFreeApplicationBridgePolicy["agent"];
  const toolConfigurations: Record<string, Record<string, unknown>> = {};
  if (tools.length) {
    if (!input.agent || typeof input.agent.agentId !== "string" || typeof input.agent.resourceId !== "string" || !Number.isSafeInteger(input.agent.version) || input.agent.version < 1) {
      throw new HttpRouteError("application tool bridge requires a pinned published Agent", 422);
    }
    if (input.agent.updatePolicy !== undefined && input.agent.updatePolicy !== "compatible_cad_tools") {
      throw new HttpRouteError("application Agent update policy is invalid", 422);
    }
    const followCompatibleCad = input.agent.updatePolicy === "compatible_cad_tools";
    if (followCompatibleCad && (tools.length !== 1 || tools[0] !== "agent.cad")) {
      throw new HttpRouteError("automatic Agent association is limited to the CAD analysis tool", 422);
    }
    if (!options.agents) throw new HttpRouteError("application Agent service is unavailable", 503);
    const agentResource = (await options.projects.getResource(options.projectId, input.agent.resourceId, options.access)).resource;
    if (!agentResource || agentResource.status !== "active" || agentResource.resourceType !== "runtime-agent" || agentResource.projectId !== options.projectId) {
      throw new HttpRouteError("application Agent resource is unavailable", 409);
    }
    const response = await options.agents.getPublishedApp(input.agent.agentId, {
      ...options.access,
      projectId: options.projectId,
      resourceId: input.agent.resourceId,
      resourceType: "runtime-agent"
    });
    if (!response.app || !Number.isSafeInteger(response.app.version) || response.app.version < input.agent.version
      || !followCompatibleCad && response.app.version !== input.agent.version
      || response.app.projectId !== options.projectId || response.app.resourceId !== input.agent.resourceId) {
      throw new HttpRouteError("application Agent publication changed; publish an updated application explicitly", 409);
    }
    if (followCompatibleCad && (response.app.toolNames.length !== 1 || response.app.toolNames[0] !== "agent.cad")) {
      throw new HttpRouteError("application Agent tools changed; publish an updated application explicitly", 409);
    }
    for (const tool of tools) {
      if (!response.app.toolNames.includes(tool)) throw new HttpRouteError("application tool is outside its published Agent capabilities", 422);
      const binding = response.app.toolBindings?.find(binding => binding.toolName === tool);
      toolConfigurations[tool] = structuredClone(binding?.config ?? {});
      if (followCompatibleCad) {
        const approved = input.toolConfigurations?.[tool];
        // Pagination budgets are not data access grants. Retain the application's
        // own approved budgets while allowing the chat Agent to tune its limits.
        const authorityFields = (config: Record<string, unknown>) => Object.fromEntries(
          Object.entries(config).filter(([key]) => key !== "maxRows" && key !== "maxDiscoveryRows"));
        if (approved === undefined && response.app.version !== input.agent.version
          || approved !== undefined && canonicalApplicationJson(authorityFields(approved)) !== canonicalApplicationJson(authorityFields(toolConfigurations[tool]))) {
          throw new HttpRouteError("application CAD configuration changed; publish an updated application explicitly", 409);
        }
        if (approved !== undefined) toolConfigurations[tool] = structuredClone(approved);
      }
    }
    // Keep the approved capability baseline stable for saved tasks and existing
    // anonymous links. Every operation still rechecks the current Agent and its
    // exact CAD configuration; no Agent prompt is executed through this bridge.
    agent = { ...input.agent };
  }
  const publicConfiguration = input.publicConfiguration ?? {};
  if (typeof publicConfiguration !== "object" || Array.isArray(publicConfiguration) || JSON.stringify(publicConfiguration).length > 16_384) {
    throw new HttpRouteError("application public configuration is invalid", 422);
  }
  return {
    ...readPolicy,
    ...logicPolicy,
    ...connectorReadPolicy,
    ...(input.nativeOperations ? {nativeOperations:structuredClone(input.nativeOperations)} : {}),
    ...(input.nativeOperationBindings ? {nativeOperationBindings:structuredClone(input.nativeOperationBindings)} : {}),
    tools,
    resourceIds,
    ...(input.uploadResourceId ? { uploadResourceId: input.uploadResourceId } : {}),
    ...(agent ? { agent } : {}),
    toolConfigurations,
    publicConfiguration: structuredClone(publicConfiguration)
  };
}
