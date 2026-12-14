import { withProjectResourceQuery } from "../shared/project-query";
import { projectBindingFromUnknown } from "../shared/project-binding-model";
import {
  actionOntologyObjectTypes,
  isRelatedLink,
  objectRecordCount,
  objectRecordCountStatus,
  objectTypeMatchesEndpoint
} from "../shared/ontology-relations";
import type {
  FoundryConfigDraftAction,
  FoundryConfigDraftRecord,
  FoundryConfigTransitionRequest,
  FoundryData,
  LocalObjectType,
  ObjectType,
  ProjectResourceBinding
} from "../shared/types";
import type { I18nApi, MessageKey } from "../i18n";

export function localizedValue(value: unknown): string | undefined {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  const translations = record.translations && typeof record.translations === "object" && !Array.isArray(record.translations)
    ? record.translations as Record<string, unknown>
    : undefined;
  return localizedValue(record.default)
    ?? localizedValue(record["zh-CN"])
    ?? localizedValue(record["en-US"])
    ?? localizedValue(translations?.["zh-CN"])
    ?? localizedValue(translations?.["en-US"])
    ?? Object.values(translations ?? record).map(localizedValue).find(Boolean);
}

export function draftScope(binding: ProjectResourceBinding | undefined): Record<string, string> {
  if (!binding?.projectId) return {};
  return {
    projectId: binding.projectId,
    ...(binding.resourceId ? { resourceId: binding.resourceId } : {}),
    ...(binding.resourceType ? { resourceType: binding.resourceType } : {}),
    ...(binding.resourceName ? { resourceName: binding.resourceName } : {})
  };
}

export function ontologyObjectDraftBinding(
  binding: ProjectResourceBinding | null | undefined,
  fallbackProjectId?: string
): ProjectResourceBinding | undefined {
  const projectId = binding?.projectId ?? fallbackProjectId;
  return projectId ? { projectId } : undefined;
}

export function foundryConfigDraftBinding(draft: {
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  resourceName?: string;
  projectBinding?: ProjectResourceBinding;
  payload?: unknown;
}): ProjectResourceBinding | undefined {
  const payloadBinding = projectBindingFromUnknown(draft.payload);
  const projectId = draft.projectId ?? draft.projectBinding?.projectId ?? payloadBinding?.projectId;
  if (!projectId) return undefined;
  const resourceId = draft.resourceId ?? draft.projectBinding?.resourceId ?? payloadBinding?.resourceId;
  const resourceType = draft.resourceType ?? draft.projectBinding?.resourceType ?? payloadBinding?.resourceType;
  const resourceName = draft.resourceName ?? draft.projectBinding?.resourceName ?? payloadBinding?.resourceName;
  return {
    projectId,
    ...(resourceId ? { resourceId } : {}),
    ...(resourceType ? { resourceType } : {}),
    ...(resourceName ? { resourceName } : {})
  };
}

export function foundryConfigDraftActionPath(draft: {
  draftId?: string;
  projectId?: string;
  branchId?: string;
  resourceId?: string;
  resourceType?: string;
  resourceName?: string;
  projectBinding?: ProjectResourceBinding;
  payload?: unknown;
}, action: FoundryConfigDraftAction): string {
  const binding = foundryConfigDraftBinding(draft);
  return withProjectResourceQuery(
    `/api/foundry-config/drafts/${encodeURIComponent(draft.draftId ?? "")}/${action}`,
    binding?.projectId,
    binding?.resourceId,
    binding?.resourceType,
    draft.branchId
  );
}

export function foundryConfigDraftTransitionRequest(
  draft: Pick<FoundryConfigDraftRecord, "status" | "updatedAt" | "revision">,
  notes: string[]
): FoundryConfigTransitionRequest {
  return {
    notes,
    expectedStatus: draft.status,
    expectedUpdatedAt: draft.updatedAt,
    ...(draft.revision === undefined ? {} : { expectedRevision: draft.revision })
  };
}

export function draftProjectId(draft: LocalObjectType): string | undefined {
  return draft.projectBinding?.projectId;
}

export function draftMatchesProject(draft: LocalObjectType, projectId: string | undefined): boolean {
  const scopedProjectId = draftProjectId(draft);
  return Boolean(projectId && scopedProjectId === projectId);
}

export function replaceDraftObjectsForProject(
  current: LocalObjectType[],
  projectId: string | undefined,
  drafts: LocalObjectType[]
): LocalObjectType[] {
  if (!projectId) return current;
  return [
    // A successful workspace read cannot acknowledge an unsaved object.
    // The save path removes only the exact submitted versions it accepted.
    ...current.filter((draft) => !draft.draftId && draftMatchesProject(draft, projectId)),
    ...drafts,
    ...current.filter((draft) => draftProjectId(draft) && draftProjectId(draft) !== projectId)
  ];
}

export function objectTypeImpactLabel(value: { id: string; label?: unknown; name?: unknown; title?: unknown }): string {
  return localizedValue(value.label) ?? localizedValue(value.name) ?? localizedValue(value.title) ?? value.id;
}

export function deletionPolicyItem(kind: string, id: string, label: string, reason: string, action: string): Record<string, unknown> {
  return { kind, id, label, reason, action };
}

type DeletionPolicyCopy = Pick<I18nApi, "number" | "t">;

function policyText(copy: DeletionPolicyCopy | undefined, key: MessageKey, fallback: string, params?: Record<string, string | number>): string {
  return copy ? copy.t(key, params) : fallback;
}

function policyCount(copy: DeletionPolicyCopy | undefined, value: number): string {
  return copy ? copy.number(value) : String(value);
}

export function deletionPolicyFromImpact(impact: Record<string, unknown>, copy?: DeletionPolicyCopy): Record<string, unknown> {
  const objectTypeId = typeof impact.objectTypeId === "string" ? impact.objectTypeId : "object type";
  const objectLabel = typeof impact.objectTypeLabel === "string" ? impact.objectTypeLabel : objectTypeId;
  const objectCount = typeof impact.objectCount === "number" && Number.isFinite(impact.objectCount) ? impact.objectCount : undefined;
  const objectCountReady = impact.objectCountStatus === "ready" && objectCount !== undefined;
  const resolvedObjectCount = objectCount ?? 0;
  const dataSources = Array.isArray(impact.dataSources) ? impact.dataSources : [];
  const links = Array.isArray(impact.links) ? impact.links : [];
  const queryPatterns = Array.isArray(impact.queryPatterns) ? impact.queryPatterns : [];
  const actions = Array.isArray(impact.actions) ? impact.actions.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object" && !Array.isArray(item)) : [];
  const applications = Array.isArray(impact.applications) ? impact.applications.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object" && !Array.isArray(item)) : [];
  const businessCapabilities = Array.isArray(impact.businessCapabilities) ? impact.businessCapabilities.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object" && !Array.isArray(item)) : [];
  const itemLabel = (item: Record<string, unknown>, fallback: string) =>
    localizedValue(item.label) ?? localizedValue(item.name) ?? localizedValue(item.title) ?? (typeof item.id === "string" ? item.id : fallback);
  const blockingDependencies = [
    ...(!objectCountReady ? [deletionPolicyItem(
      "object_index",
      objectTypeId,
      policyText(copy, "reviewChanges.policy.kind.objectIndex", "Object count unavailable"),
      policyText(copy, "reviewChanges.policy.reason.objectIndex", `The active Object Index cannot provide an authoritative record count for ${objectLabel}.`, { object: objectLabel }),
      policyText(copy, "reviewChanges.policy.action.objectIndex", "Wait for the active ontology version to finish indexing, then run deletion preflight again.")
    )] : []),
    ...actions.map((item) => {
      const label = itemLabel(item, policyText(copy, "reviewChanges.policy.kind.actionType", "Action type"));
      return deletionPolicyItem(
        "action_type",
        typeof item.id === "string" ? item.id : "action",
        label,
        policyText(copy, "reviewChanges.policy.reason.actionType", `${label} still references ${objectLabel}.`, { label, object: objectLabel }),
        policyText(copy, "reviewChanges.policy.action.actionType", "Remove or retarget the action type before publishing this deletion.")
      );
    }),
    ...applications.map((item) => {
      const label = itemLabel(item, policyText(copy, "reviewChanges.policy.kind.application", "Application"));
      return deletionPolicyItem(
        "application",
        typeof item.id === "string" ? item.id : "application",
        label,
        policyText(copy, "reviewChanges.policy.reason.application", `${label} still depends on ${objectLabel}.`, { label, object: objectLabel }),
        policyText(copy, "reviewChanges.policy.action.application", "Remove the application binding or republish the application without this object type.")
      );
    }),
    ...businessCapabilities.map((item) => {
      const label = itemLabel(item, policyText(copy, "reviewChanges.policy.kind.businessCapability", "Business capability"));
      return deletionPolicyItem(
        "business_capability",
        typeof item.id === "string" ? item.id : "business-capability",
        label,
        policyText(copy, "reviewChanges.policy.reason.businessCapability", `${label} still declares ${objectLabel}.`, { label, object: objectLabel }),
        policyText(copy, "reviewChanges.policy.action.businessCapability", "Remove or retarget the capability reference before publishing this deletion.")
      );
    })
  ];
  const objectCountText = policyCount(copy, resolvedObjectCount);
  const dataSourceCountText = policyCount(copy, dataSources.length);
  const linkCountText = policyCount(copy, links.length);
  const queryPatternCountText = policyCount(copy, queryPatterns.length);
  const transitionTasks = [
    ...(objectCountReady && resolvedObjectCount > 0 ? [deletionPolicyItem(
      "object_records",
      objectTypeId,
      policyText(copy, "reviewChanges.policy.label.objectRecords", `${resolvedObjectCount} object record(s)`, { count: objectCountText }),
      policyText(copy, "reviewChanges.policy.reason.objectRecords", `${objectLabel} has ${resolvedObjectCount} object record(s).`, { object: objectLabel, count: objectCountText }),
      policyText(copy, "reviewChanges.policy.action.objectRecords", "Archive or transition object records outside the ontology registry.")
    )] : []),
    ...(dataSources.length ? [deletionPolicyItem(
      "data_sources",
      objectTypeId,
      policyText(copy, "reviewChanges.policy.label.dataSources", `${dataSources.length} backing datasource(s)`, { count: dataSourceCountText }),
      policyText(copy, "reviewChanges.policy.reason.dataSources", `${objectLabel} is backed by ${dataSources.length} datasource(s).`, { object: objectLabel, count: dataSourceCountText }),
      policyText(copy, "reviewChanges.policy.action.dataSources", "Confirm the datasource can remain shared or retire it separately.")
    )] : []),
    ...(links.length ? [deletionPolicyItem(
      "links",
      objectTypeId,
      policyText(copy, "reviewChanges.policy.label.links", `${links.length} related link type(s)`, { count: linkCountText }),
      policyText(copy, "reviewChanges.policy.reason.links", `Deleting ${objectLabel} removes ${links.length} related link type(s).`, { object: objectLabel, count: linkCountText }),
      policyText(copy, "reviewChanges.policy.action.links", "The ontology promotion will remove these link definitions automatically.")
    )] : []),
    ...(queryPatterns.length ? [deletionPolicyItem(
      "query_patterns",
      objectTypeId,
      policyText(copy, "reviewChanges.policy.label.queryPatterns", `${queryPatterns.length} query pattern(s)`, { count: queryPatternCountText }),
      policyText(copy, "reviewChanges.policy.reason.queryPatterns", `Deleting ${objectLabel} removes ${queryPatterns.length} query pattern(s).`, { object: objectLabel, count: queryPatternCountText }),
      policyText(copy, "reviewChanges.policy.action.queryPatterns", "The ontology promotion will remove these query patterns automatically.")
    )] : [])
  ];
  return {
    canPublish: blockingDependencies.length === 0,
    blockingDependencies,
    transitionTasks
  };
}

export function objectTypeDeletionImpact(objectType: ObjectType, data: FoundryData, copy?: DeletionPolicyCopy): Record<string, unknown> {
  const objectTypeId = objectType.id;
  const links = (data.ontology?.links ?? []).filter((link) => isRelatedLink(objectType, link));
  const linkIds = new Set(links.map((link) => link.id));
  const queryPatterns = (data.ontology?.queryPatterns ?? []).filter((pattern) =>
    pattern.startTypes.some((startType) => objectTypeMatchesEndpoint(objectType, startType))
      || pattern.traverses.some((linkId) => linkIds.has(linkId))
  );
  const actions = (data.actions?.actionTypes ?? []).filter((action) =>
    actionOntologyObjectTypes(action).some((endpoint) => objectTypeMatchesEndpoint(objectType, endpoint))
  );
  const applications = (data.applicationRegistry?.apps ?? []).filter((app) => app.references.ontologyObjectTypes.includes(objectTypeId));
  const businessCapabilities = (data.runtime?.businessCapabilities ?? []).filter((capability) => capability.objectTypes.includes(objectTypeId));
  const impact = {
    objectTypeId,
    objectTypeLabel: objectTypeImpactLabel(objectType),
    objectCount: objectRecordCount(objectType),
    objectCountStatus: objectRecordCountStatus(objectType),
    links: links.map((link) => ({
      id: link.id,
      label: link.label,
      from: link.from,
      to: link.to
    })),
    queryPatterns: queryPatterns.map((pattern) => ({
      id: pattern.id,
      label: pattern.label
    })),
    actions: actions.map((action) => ({
      id: action.id,
      label: objectTypeImpactLabel(action)
    })),
    applications: applications.map((app) => ({
      id: app.applicationId,
      label: app.title,
      producer: app.producer
    })),
    businessCapabilities: businessCapabilities.map((capability) => ({
      id: capability.id,
      label: localizedValue(capability.title) ?? capability.id
    }))
  };
  return {
    ...impact,
    deletionPolicy: deletionPolicyFromImpact(impact, copy)
  };
}
