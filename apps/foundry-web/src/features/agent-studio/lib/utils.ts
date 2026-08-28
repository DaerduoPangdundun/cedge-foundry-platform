import type {
  PlatformAgentApplicationVariable,
  PlatformAgentDraftRecord
} from "#shared/agents";
import type { LocalizedText } from "#shared/ontology";
import type {
  FileExplorerRecord,
  PlatformAuthSessionResponse
} from "../../../shared/types";
import type { AgentHomeRow } from "../model/types";
import {
  RUNTIME_AGENT_RESOURCE_TYPE,
  runtimeAgentBindingFromDraft
} from "../model/resourceBinding";

export function formatAgentDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric"
  }).format(date);
}

export function localizedRuntimeValue(value: LocalizedText | undefined, locale: string): string | null {
  if (!value) return null;
  if (typeof value === "string") return value;
  return value.translations?.[locale] ?? value.default;
}

export function objectSetIdsFromVariables(variables: PlatformAgentApplicationVariable[]): string[] {
  return Array.from(new Set(
    variables
      .map((variable) => variable.savedObjectSetId)
      .filter((value): value is string => Boolean(value))
  ));
}

export function agentActorDisplayNames(
  authSession: PlatformAuthSessionResponse | null,
  projectContext: FileExplorerRecord | null
): Map<string, string> {
  const names = new Map<string, string>();
  const currentUserId = textRecordValue(authSession?.user?.userId);
  const currentDisplayName = textRecordValue(authSession?.user?.displayName)
    ?? textRecordValue(authSession?.user?.username)
    ?? textRecordValue(authSession?.user?.email);
  if (currentUserId && currentDisplayName) names.set(currentUserId, currentDisplayName);

  const principal = recordValue(authSession?.principal);
  const principalId = textRecordValue(principal?.id);
  const principalName = textRecordValue(principal?.displayName) ?? textRecordValue(principal?.name);
  if (principalId && principalName) names.set(principalId, principalName);

  const project = recordValue(projectContext?.payload);
  const members = Array.isArray(project?.members) ? project.members : [];
  for (const memberValue of members) {
    const member = recordValue(memberValue);
    const principalId = textRecordValue(member?.principalId);
    const displayName = textRecordValue(member?.displayName);
    if (principalId && displayName) names.set(principalId, displayName);
  }
  return names;
}

export function displayActor(
  actor: string | null | undefined,
  actorDisplayNames: ReadonlyMap<string, string>,
  fallback = "Platform Runtime"
): string {
  const value = actor?.trim() ?? "";
  if (!value) return fallback;
  return actorDisplayNames.get(value) ?? compactActorId(value);
}

export function compactActorId(actor: string): string {
  if (actor.length <= 24) return actor;
  if (/^user_[0-9a-f-]{16,}$/i.test(actor)) return `${actor.slice(0, 13)}...${actor.slice(-6)}`;
  return `${actor.slice(0, 18)}...${actor.slice(-6)}`;
}

export function rowFromAgent(agent: PlatformAgentDraftRecord): AgentHomeRow | null {
  const binding = runtimeAgentBindingFromDraft(agent);
  if (!binding) return null;
  return {
    id: binding.resourceId,
    agentId: agent.agentId,
    projectId: binding.projectId,
    resourceId: binding.resourceId,
    resourceType: RUNTIME_AGENT_RESOURCE_TYPE,
    title: agent.name,
    subtitle: binding.resourceId,
    createdBy: agent.createdBy,
    lastModified: formatAgentDate(agent.updatedAt),
    status: agent.status
  };
}

function recordValue(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function textRecordValue(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}
