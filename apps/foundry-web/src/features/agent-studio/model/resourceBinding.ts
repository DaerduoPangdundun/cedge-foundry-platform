import type { PlatformAgentDraftRecord } from "#shared/agents";
import type {
  FileExplorerRecord,
  PlatformProjectResourceRecord,
  Selection
} from "../../../shared/types";

export const RUNTIME_AGENT_RESOURCE_TYPE = "runtime-agent";

export type RuntimeAgentResourceBinding = {
  projectId: string;
  resourceId: string;
  resourceType: typeof RUNTIME_AGENT_RESOURCE_TYPE;
  resourceName?: string;
};

export type RuntimeAgentAnchoredDraft = PlatformAgentDraftRecord & RuntimeAgentResourceBinding & {
  projectBinding: RuntimeAgentResourceBinding;
};

function recordValue(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" ? value as Record<string, unknown> : null;
}

function textValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function bindingFromRecord(record: Record<string, unknown>): RuntimeAgentResourceBinding | null {
  const nested = recordValue(record.projectBinding);
  const projectId = textValue(record.projectId) ?? textValue(nested?.projectId);
  const resourceId = textValue(record.resourceId) ?? textValue(nested?.resourceId);
  const resourceType = textValue(record.resourceType) ?? textValue(nested?.resourceType);
  if (!projectId || !resourceId || resourceType !== RUNTIME_AGENT_RESOURCE_TYPE) return null;
  const resourceName = textValue(record.resourceName) ?? textValue(record.name) ?? textValue(nested?.resourceName);
  return {
    projectId,
    resourceId,
    resourceType: RUNTIME_AGENT_RESOURCE_TYPE,
    ...(resourceName ? { resourceName } : {})
  };
}

export function runtimeAgentBindingFromProjectResource(resource: unknown): RuntimeAgentResourceBinding | null {
  const record = recordValue(resource);
  if (!record) return null;
  return bindingFromRecord(record);
}

export function runtimeAgentBindingFromSelection(selection: Selection): RuntimeAgentResourceBinding | null {
  const payload = recordValue(selection?.payload);
  if (!payload) return null;
  return bindingFromRecord(payload) ?? runtimeAgentBindingFromProjectResource(payload.resource);
}

export function runtimeAgentBindingFromProjectContext(projectContext: FileExplorerRecord | null): RuntimeAgentResourceBinding | null {
  const payload = recordValue(projectContext?.payload);
  if (!payload) return null;
  return bindingFromRecord(payload) ?? runtimeAgentBindingFromProjectResource(payload.resource);
}

export function runtimeAgentBindingFromDraft(agent: PlatformAgentDraftRecord | null | undefined): RuntimeAgentResourceBinding | null {
  const record = recordValue(agent);
  if (!record) return null;
  return bindingFromRecord(record);
}

export function normalizeRuntimeAgentDraft(
  agent: PlatformAgentDraftRecord,
  binding: RuntimeAgentResourceBinding
): RuntimeAgentAnchoredDraft {
  const projectBinding: RuntimeAgentResourceBinding = {
    projectId: binding.projectId,
    resourceId: binding.resourceId,
    resourceType: RUNTIME_AGENT_RESOURCE_TYPE,
    ...(binding.resourceName ? { resourceName: binding.resourceName } : {})
  };
  return {
    ...agent,
    projectId: binding.projectId,
    resourceId: binding.resourceId,
    resourceType: RUNTIME_AGENT_RESOURCE_TYPE,
    projectBinding
  };
}

export function runtimeAgentRequestScope(
  binding: RuntimeAgentResourceBinding
): RuntimeAgentResourceBinding & { projectBinding: RuntimeAgentResourceBinding } {
  const projectBinding: RuntimeAgentResourceBinding = {
    projectId: binding.projectId,
    resourceId: binding.resourceId,
    resourceType: RUNTIME_AGENT_RESOURCE_TYPE
  };
  return {
    projectId: projectBinding.projectId,
    resourceId: projectBinding.resourceId,
    resourceType: RUNTIME_AGENT_RESOURCE_TYPE,
    projectBinding
  };
}

export function runtimeAgentResourceName(agentName: string, projectName: string): string {
  return agentName.trim() || `${projectName} Agent`;
}

export function projectResourceBindingFromResource(resource: PlatformProjectResourceRecord): RuntimeAgentResourceBinding | null {
  return runtimeAgentBindingFromProjectResource(resource);
}
