import {
  PLATFORM_PROJECT_ONTOLOGY_CAPABILITIES,
  PLATFORM_PROJECT_ONTOLOGY_RESOURCE_CAPABILITIES,
  type PlatformProjectOntologyAccessDecision,
  type PlatformProjectOntologyAccessReason,
  type PlatformProjectOntologyAccessResponse,
  type PlatformProjectOntologyCapability,
  type PlatformProjectOntologyResourceAccessDecision,
  type PlatformProjectOntologyResourceAccessReason,
  type PlatformProjectOntologyResourceKind,
  type PlatformProjectPrincipalRecord,
  type PlatformProjectRecord
} from "#shared/projects";
import {
  projectPrincipalOntologyCapabilities,
  projectPrincipalOntologyResourceCapabilities,
  projectPrincipalRole
} from "../model/platform_project_model.js";

const PLATFORM_ADMIN_PERMISSION = "platform.admin";

export function projectOntologyAccessResponse(
  project: PlatformProjectRecord,
  principal: PlatformProjectPrincipalRecord,
  generatedAt = new Date().toISOString(),
  resource?: { resourceKind: PlatformProjectOntologyResourceKind; resourceId: string }
): PlatformProjectOntologyAccessResponse {
  const principalIds = new Set([
    principal.principalId,
    ...(principal.groups ?? [])
  ].map((value) => value.trim().toLowerCase()).filter(Boolean));
  const matchedMembers = project.members.filter((member) => principalIds.has(member.principalId.toLowerCase()));
  const projectRole = projectPrincipalRole(project, {
    actor: principal.principalId,
    groups: principal.groups ?? []
  });
  const delegatedCapabilities = projectPrincipalOntologyCapabilities(project, {
    actor: principal.principalId,
    groups: principal.groups ?? []
  });
  const accountPermissions = new Set((principal.permissions ?? []).map(normalizedPermission).filter(Boolean));
  const platformAdmin = accountPermissions.has(PLATFORM_ADMIN_PERMISSION);
  const decisions = PLATFORM_PROJECT_ONTOLOGY_CAPABILITIES.map((capability) => accessDecision({
    capability,
    principal,
    projectRole,
    platformAdmin,
    accountPermissions,
    delegatedCapabilities,
    matchedMembers
  }));
  const response: PlatformProjectOntologyAccessResponse = {
    ok: true,
    kind: "platform_project_ontology_access",
    generatedAt,
    projectId: project.projectId,
    principal,
    projectRole,
    matchedMemberPrincipalIds: matchedMembers.map((member) => member.principalId),
    platformAdmin,
    effectiveCapabilities: decisions.filter((decision) => decision.allowed).map((decision) => decision.capability),
    decisions
  };
  if (resource) {
    const policy = project.ontologyResourceAccess?.find((candidate) =>
      candidate.resourceKind === resource.resourceKind
      && candidate.resourceId.toLowerCase() === resource.resourceId.trim().toLowerCase()
    );
    const inheritance = policy?.inheritance ?? "project";
    const resourceCapabilities = projectPrincipalOntologyResourceCapabilities(project, {
      actor: principal.principalId,
      groups: principal.groups ?? []
    }, resource);
    const resourceDecisions = PLATFORM_PROJECT_ONTOLOGY_RESOURCE_CAPABILITIES.map((capability) => {
      const projectDecision = capability === "view"
        ? undefined
        : decisions.find((decision) => decision.capability === capability);
      const resourceCapability = resourceCapabilities.has(capability);
      const projectAllowed = capability === "view"
        ? Boolean(projectRole)
        : Boolean(projectDecision?.allowed);
      const allowed = principal.status === "active" && projectAllowed && resourceCapability;
      const resourceCapabilityPrincipalIds = inheritance === "restricted"
        ? (policy?.grants ?? [])
            .filter((grant) => principalIds.has(grant.principalId.toLowerCase()) && grant.capabilities.includes(capability))
            .map((grant) => grant.principalId)
        : matchedMembers
            .filter((member) => capability === "view" || member.capabilities?.includes(capability))
            .map((member) => member.principalId);
      return {
        capability,
        allowed,
        projectAllowed,
        resourceCapability,
        resourceCapabilityPrincipalIds,
        reason: ontologyResourceAccessReason({
          allowed,
          inheritance,
          projectDecision,
          principal,
          projectRole,
          platformAdmin,
          resourceCapability
        })
      } satisfies PlatformProjectOntologyResourceAccessDecision;
    });
    response.resourceAccess = {
      ...resource,
      inheritance,
      effectiveCapabilities: resourceDecisions
        .filter((decision) => decision.allowed)
        .map((decision) => decision.capability),
      decisions: resourceDecisions
    };
  }
  return response;
}

function ontologyResourceAccessReason(options: {
  allowed: boolean;
  inheritance: "project" | "restricted";
  projectDecision?: PlatformProjectOntologyAccessDecision;
  principal: PlatformProjectPrincipalRecord;
  projectRole: PlatformProjectOntologyAccessResponse["projectRole"];
  platformAdmin: boolean;
  resourceCapability: boolean;
}): PlatformProjectOntologyResourceAccessReason {
  if (options.principal.status !== "active") return "principal_disabled";
  if (!options.projectRole) return "missing_project_membership";
  if (options.projectDecision && !options.projectDecision.allowed) return options.projectDecision.reason;
  if (!options.resourceCapability || !options.allowed) return "missing_resource_capability";
  return options.inheritance === "project"
    ? "allowed_by_project_inheritance"
    : "allowed_by_resource_grant";
}

function accessDecision(options: {
  capability: PlatformProjectOntologyCapability;
  principal: PlatformProjectPrincipalRecord;
  projectRole: PlatformProjectOntologyAccessResponse["projectRole"];
  platformAdmin: boolean;
  accountPermissions: Set<string>;
  delegatedCapabilities: Set<PlatformProjectOntologyCapability>;
  matchedMembers: PlatformProjectRecord["members"];
}): PlatformProjectOntologyAccessDecision {
  const accountPermission = options.platformAdmin || options.accountPermissions.has(options.capability);
  const projectCapability = options.delegatedCapabilities.has(options.capability);
  const projectCapabilityPrincipalIds = options.matchedMembers
    .filter((member) => member.capabilities?.includes(options.capability))
    .map((member) => member.principalId);
  const reason = accessReason({
    active: options.principal.status === "active",
    platformAdmin: options.platformAdmin,
    projectRole: options.projectRole,
    accountPermission,
    projectCapability
  });
  return {
    capability: options.capability,
    allowed: reason === "allowed_by_dual_grant",
    accountPermission,
    projectCapability,
    projectCapabilityPrincipalIds,
    reason
  };
}

function accessReason(options: {
  active: boolean;
  platformAdmin: boolean;
  projectRole: PlatformProjectOntologyAccessResponse["projectRole"];
  accountPermission: boolean;
  projectCapability: boolean;
}): PlatformProjectOntologyAccessReason {
  if (!options.active) return "principal_disabled";
  if (!options.projectRole) return "missing_project_membership";
  if (options.projectRole === "viewer") return "project_viewer_read_only";
  if (!options.accountPermission) return "missing_account_permission";
  if (!options.projectCapability) return "missing_project_capability";
  return "allowed_by_dual_grant";
}

function normalizedPermission(value: string): string {
  return value.trim().toLowerCase();
}
