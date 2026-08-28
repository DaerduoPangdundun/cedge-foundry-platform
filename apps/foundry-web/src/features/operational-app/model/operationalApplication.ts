import type {
  PlatformApplicationOperationalRole,
  PlatformApplicationSummary,
  PlatformOperationalApplicationActivityKind
} from "#shared/applications";
import { PLATFORM_AGENT_SEARCH_CONTEXT_TOOL_NAME } from "#shared/agents";
import { WORKSHOP_RESOURCE_TYPE } from "#shared/workshop-resource";

export type OperationalSituationRoleFilter = "all" | PlatformApplicationOperationalRole;
export type OperationalActivityFilter = "all" | PlatformOperationalApplicationActivityKind;

export interface OperationalObjectFocus {
  objectTypeId: string;
  objectId: string;
  objectSetId?: string;
}

export interface OperationalWorkshopBinding {
  projectId: string;
  resourceId: string;
  resourceType: typeof WORKSHOP_RESOURCE_TYPE;
}

export interface OperationalApplicationBinding {
  projectId: string;
  resourceId: string;
  resourceType: string;
}

export type OperationalApplicationResolution =
  | { status: "missing_project"; candidates: PlatformApplicationSummary[] }
  | { status: "choose_application"; candidates: PlatformApplicationSummary[] }
  | {
      status: "application_not_found";
      candidates: PlatformApplicationSummary[];
      requestedApplicationId: string;
    }
  | {
      status: "application_not_supported";
      candidates: PlatformApplicationSummary[];
      application: PlatformApplicationSummary;
    }
  | {
      status: "ready";
      candidates: PlatformApplicationSummary[];
      application: PlatformApplicationSummary;
      binding: OperationalWorkshopBinding;
    };

function stringValue(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

export function operationalSituationRoleFilter(
  value: string | null | undefined
): OperationalSituationRoleFilter {
  return value === "event"
    || value === "risk"
    || value === "focus"
    || value === "evidence"
    || value === "decision"
    || value === "context"
    ? value
    : "all";
}

export function operationalActivityFilter(
  value: string | null | undefined
): OperationalActivityFilter {
  return value === "application_audit"
    || value === "governance_audit"
    || value === "object_snapshot"
    ? value
    : "all";
}

export function operationalWorkshopBinding(
  application: PlatformApplicationSummary
): OperationalWorkshopBinding | null {
  if (application.producer !== "workshop" || application.status !== "published") return null;
  const projectId = stringValue(application.projectBinding?.projectId)
    ?? stringValue(application.projectId);
  const resourceId = stringValue(application.projectBinding?.resourceId)
    ?? stringValue(application.resourceId);
  const resourceType = stringValue(application.projectBinding?.resourceType)
    ?? stringValue(application.resourceType);
  if (!projectId || !resourceId || resourceType !== WORKSHOP_RESOURCE_TYPE) return null;
  return { projectId, resourceId, resourceType: WORKSHOP_RESOURCE_TYPE };
}

export function operationalApplicationBinding(
  application: PlatformApplicationSummary
): OperationalApplicationBinding | null {
  if (application.status !== "published") return null;
  const projectId = stringValue(application.projectBinding?.projectId)
    ?? stringValue(application.projectId);
  const resourceId = stringValue(application.projectBinding?.resourceId)
    ?? stringValue(application.resourceId);
  const resourceType = stringValue(application.projectBinding?.resourceType)
    ?? stringValue(application.resourceType);
  if (!projectId || !resourceId || !resourceType) return null;
  return { projectId, resourceId, resourceType };
}

export function operationalAwarenessAgentCandidates(
  applications: PlatformApplicationSummary[],
  projectId: string | null | undefined,
  objectTypeId: string | null | undefined
): PlatformApplicationSummary[] {
  const normalizedProjectId = stringValue(projectId);
  const normalizedObjectTypeId = stringValue(objectTypeId);
  if (!normalizedProjectId || !normalizedObjectTypeId) return [];
  return applications
    .filter((application) => {
      const binding = operationalApplicationBinding(application);
      if (
        !binding
        || binding.projectId !== normalizedProjectId
        || binding.resourceType !== "runtime-agent"
        || application.producer !== "agent"
        || application.status !== "published"
        || !application.references.tools.includes(
          PLATFORM_AGENT_SEARCH_CONTEXT_TOOL_NAME
        )
      ) {
        return false;
      }
      const declaredObjectTypes = application.references.ontologyObjectTypes;
      return !declaredObjectTypes.length
        || declaredObjectTypes.includes(normalizedObjectTypeId);
    })
    .sort((left, right) => {
      const leftExact = left.references.ontologyObjectTypes.includes(normalizedObjectTypeId);
      const rightExact = right.references.ontologyObjectTypes.includes(normalizedObjectTypeId);
      if (leftExact !== rightExact) return leftExact ? -1 : 1;
      return left.title.localeCompare(right.title);
    });
}

export function operationalAwarenessActionIds(
  hostActionIds: readonly string[] | undefined,
  application: PlatformApplicationSummary | null | undefined
): readonly string[] | undefined {
  const applicationActionIds = application?.references.actionTypes ?? [];
  if (!applicationActionIds.length) return hostActionIds;
  if (!hostActionIds) return applicationActionIds;
  const allowedByHost = new Set(hostActionIds);
  return applicationActionIds.filter((id) => allowedByHost.has(id));
}

export function operationalDecisionApplicationCandidates(
  applications: PlatformApplicationSummary[],
  projectId: string | null | undefined,
  objectTypeId: string | null | undefined
): PlatformApplicationSummary[] {
  const normalizedProjectId = stringValue(projectId);
  const normalizedObjectTypeId = stringValue(objectTypeId);
  if (!normalizedProjectId || !normalizedObjectTypeId) return [];
  return applications
    .filter((application) => {
      const binding = operationalWorkshopBinding(application);
      if (!binding || binding.projectId !== normalizedProjectId) return false;
      const exposesDecisionSurface = application.references.actionTypes.length > 0
        || application.assetReferences.some((reference) => (
          reference.operationalRole === "decision"
          && (reference.kind === "saved_object_set" || reference.kind === "action_type")
        ));
      return exposesDecisionSurface;
    })
    .sort((left, right) => {
      const leftExact = left.references.ontologyObjectTypes.includes(normalizedObjectTypeId);
      const rightExact = right.references.ontologyObjectTypes.includes(normalizedObjectTypeId);
      if (leftExact !== rightExact) return leftExact ? -1 : 1;
      return left.title.localeCompare(right.title);
    });
}

export function operationalApplicationCandidates(
  applications: PlatformApplicationSummary[],
  projectId: string
): PlatformApplicationSummary[] {
  return applications.filter(
    (application) => operationalWorkshopBinding(application)?.projectId === projectId
  );
}

export function operationalSituationApplicationCandidates(
  applications: PlatformApplicationSummary[],
  projectId: string | null | undefined,
  selectedObjectTypeIds: readonly string[]
): PlatformApplicationSummary[] {
  const normalizedProjectId = stringValue(projectId);
  const selectedTypes = new Set(
    selectedObjectTypeIds.map((objectTypeId) => objectTypeId.trim()).filter(Boolean)
  );
  if (!normalizedProjectId || !selectedTypes.size) return [];

  return applications
    .map((application) => {
      const binding = operationalApplicationBinding(application);
      const declaredTypes = new Set(application.references.ontologyObjectTypes);
      const matchingTypeCount = [...selectedTypes].filter((objectTypeId) => (
        declaredTypes.has(objectTypeId)
      )).length;
      const hasSituationSources = application.references.savedObjectSets.length > 0
        || application.assetReferences.some((reference) => reference.kind === "saved_object_set");
      return { application, binding, matchingTypeCount, hasSituationSources };
    })
    .filter(({ binding, matchingTypeCount, hasSituationSources }) => (
      binding?.projectId === normalizedProjectId
      && matchingTypeCount > 0
      && hasSituationSources
    ))
    .sort((left, right) => (
      right.matchingTypeCount - left.matchingTypeCount
      || left.application.title.localeCompare(right.application.title)
    ))
    .map(({ application }) => application);
}

export function resolveOperationalApplication(options: {
  applications: PlatformApplicationSummary[];
  projectId: string | null | undefined;
  requestedApplicationId: string | null | undefined;
}): OperationalApplicationResolution {
  const projectId = stringValue(options.projectId);
  if (!projectId) return { status: "missing_project", candidates: [] };

  const projectApplications = options.applications.filter(
    (application) => application.projectId === projectId
  );
  const candidates = operationalApplicationCandidates(projectApplications, projectId);
  const requestedApplicationId = stringValue(options.requestedApplicationId);
  if (!requestedApplicationId) {
    if (candidates.length !== 1) return { status: "choose_application", candidates };
    const application = candidates[0]!;
    return {
      status: "ready",
      candidates,
      application,
      binding: operationalWorkshopBinding(application)!
    };
  }

  const application = projectApplications.find(
    (candidate) => candidate.applicationId === requestedApplicationId
  );
  if (!application) {
    return {
      status: "application_not_found",
      candidates,
      requestedApplicationId
    };
  }
  const binding = operationalWorkshopBinding(application);
  if (!binding || binding.projectId !== projectId) {
    return { status: "application_not_supported", candidates, application };
  }
  return { status: "ready", candidates, application, binding };
}

export function operationalApplicationResolutionKey(
  resolution: OperationalApplicationResolution
): string | null {
  if (resolution.status !== "ready") return null;
  return JSON.stringify([
    resolution.application.applicationId,
    resolution.application.version,
    resolution.binding.projectId,
    resolution.binding.resourceId,
    resolution.binding.resourceType
  ]);
}
