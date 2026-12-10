import type {PlatformAgentJobRecord} from "#shared/agents";

/** Supplied by the caller's governed workflow binding, never inferred from model input. */
export interface AgentJobAssociationScope {
  organizationId: string;
  spaceId: string;
  projectId: string;
  resourceId: string;
  agentId: string;
  actorId: string;
}

export function requireAgentJobAssociation(job: PlatformAgentJobRecord, expected: AgentJobAssociationScope,
  association: unknown, expectedFields: Readonly<Record<string, string>>): void {
  for (const key of ["organizationId", "spaceId", "projectId", "resourceId", "agentId", "actorId"] as const) {
    const value = expected[key];
    if (typeof value !== "string" || !value.trim()) throw new Error(`Agent job association requires ${key}`);
  }
  if (job.organizationId !== expected.organizationId || job.spaceId !== expected.spaceId
    || job.projectId !== expected.projectId || job.resourceId !== expected.resourceId
    || job.agentId !== expected.agentId || job.createdBy !== expected.actorId) {
    throw new Error("Agent job association scope mismatch");
  }
  if (!association || typeof association !== "object" || Array.isArray(association)
    || !Object.keys(expectedFields).length) throw new Error("Agent job association is missing");
  for (const [key, value] of Object.entries(expectedFields)) {
    if (!key.trim() || typeof value !== "string" || !value.trim()
      || !Object.hasOwn(association, key) || (association as Record<string, unknown>)[key] !== value) {
      throw new Error("Agent job association identity mismatch");
    }
  }
}
