import type { PlatformRuntimeServices } from "../../core/runtime/platform_runtime_services.js";
import type { PlatformAuthService } from "../../platform/identity/platform_auth.js";
import { workshopOperationContributions } from "../../workshop/operations/workshop_operations.js";
import { agentOperationContributions } from "../../platform/agents/operations/agent_operations.js";

/** Bind domain services directly; authentication is supplied by the composed API host. */
export function attachPlatformCoreWorkshopOperations(services: PlatformRuntimeServices, auth?: PlatformAuthService): void {
  if (!services.tools?.operations || !services.workshop || !services.projects) return;
  const family = workshopOperationContributions({
    workshop: () => services.workshop, projects: () => services.projects, auth: () => auth,
    actions: () => services.actions, logic: () => services.logic, objects: () => services.objects,
    proposals: () => services.writeProposals, persistence: () => services.persistence,
    ontology: () => services.ontology, foundryConfig: () => services.foundryConfig
  });
  services.tools.operations.replaceOwner(family.owner, family.operations);
}

export function attachPlatformCoreAgentOperations(services: PlatformRuntimeServices, auth?: PlatformAuthService): void {
  if (!services.tools?.operations || !services.agents || !services.projects) return;
  const family = agentOperationContributions({ agents: () => services.agents, projects: () => services.projects, auth: () => auth });
  services.tools.operations.replaceOwner(family.owner, family.operations);
}

export function attachPlatformCorePublishedOperations(services: PlatformRuntimeServices): void {
  attachPlatformCoreWorkshopOperations(services);
  attachPlatformCoreAgentOperations(services);
}
