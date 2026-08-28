import type {
  PlatformProjectOntologyAccessReason,
  PlatformProjectOntologyCapability,
  PlatformProjectOntologyResourceAccessReason,
  PlatformProjectOntologyResourceCapability,
  PlatformProjectOntologyResourceKind
} from "../../../shared/types";

export function projectOntologyCapabilityLabelKey(capability: PlatformProjectOntologyCapability) {
  if (capability === "ontology.edit") return "account.authorization.permission.ontologyEdit" as const;
  if (capability === "ontology.review") return "account.authorization.permission.ontologyReview" as const;
  if (capability === "ontology.publish") return "account.authorization.permission.ontologyPublish" as const;
  return "account.authorization.permission.ontologyObjectSecurityManage" as const;
}

export function projectOntologyAccessReasonKey(reason: PlatformProjectOntologyAccessReason) {
  if (reason === "allowed_by_dual_grant") return "files.projectOntologyAccessReason.allowed_by_dual_grant" as const;
  if (reason === "missing_account_permission") return "files.projectOntologyAccessReason.missing_account_permission" as const;
  if (reason === "missing_project_capability") return "files.projectOntologyAccessReason.missing_project_capability" as const;
  if (reason === "missing_project_membership") return "files.projectOntologyAccessReason.missing_project_membership" as const;
  if (reason === "principal_disabled") return "files.projectOntologyAccessReason.principal_disabled" as const;
  return "files.projectOntologyAccessReason.project_viewer_read_only" as const;
}

export function ontologyResourceCapabilityLabelKey(capability: PlatformProjectOntologyResourceCapability) {
  if (capability === "view") return "files.ontologyResourceCapability.view" as const;
  if (capability === "ontology.edit") return "files.ontologyResourceCapability.edit" as const;
  if (capability === "ontology.review") return "files.ontologyResourceCapability.review" as const;
  if (capability === "ontology.publish") return "files.ontologyResourceCapability.publish" as const;
  return "files.ontologyResourceCapability.objectSecurityManage" as const;
}

export function ontologyResourceAccessReasonKey(reason: PlatformProjectOntologyResourceAccessReason) {
  if (reason === "allowed_by_project_inheritance") return "files.ontologyResourceAccessReason.allowed_by_project_inheritance" as const;
  if (reason === "allowed_by_resource_grant") return "files.ontologyResourceAccessReason.allowed_by_resource_grant" as const;
  if (reason === "missing_resource_capability") return "files.ontologyResourceAccessReason.missing_resource_capability" as const;
  return projectOntologyAccessReasonKey(reason);
}

export function ontologyResourceKindLabelKey(kind: PlatformProjectOntologyResourceKind) {
  const keys = {
    ontology: "files.ontologyResourceKind.ontology",
    object_type: "files.ontologyResourceKind.objectType",
    action_type: "files.ontologyResourceKind.actionType",
    link_type: "files.ontologyResourceKind.linkType",
    data_source: "files.ontologyResourceKind.dataSource",
    source_mapping: "files.ontologyResourceKind.sourceMapping",
    query_pattern: "files.ontologyResourceKind.queryPattern",
    shared_property: "files.ontologyResourceKind.sharedProperty",
    group: "files.ontologyResourceKind.group",
    interface: "files.ontologyResourceKind.interface",
    value_type: "files.ontologyResourceKind.valueType",
    ontology_code_repository: "files.ontologyResourceKind.ontologyCodeRepository"
  } as const;
  return keys[kind];
}

type OntologyResourceOption = {
  resourceKind: PlatformProjectOntologyResourceKind;
  resourceId: string;
  label: string;
};

export function ontologyResourceOptionLabel(
  resources: OntologyResourceOption[],
  resource: OntologyResourceOption,
  kindLabel: (kind: PlatformProjectOntologyResourceKind) => string
): string {
  const label = `${kindLabel(resource.resourceKind)} · ${resource.label}`;
  const duplicate = resources.some((candidate) => candidate !== resource
    && candidate.resourceKind === resource.resourceKind
    && candidate.label.trim().toLocaleLowerCase() === resource.label.trim().toLocaleLowerCase());
  return duplicate ? `${label} · ${shortResourceId(resource.resourceId)}` : label;
}

function shortResourceId(resourceId: string): string {
  const normalized = resourceId.trim();
  return normalized.length <= 12 ? normalized : `…${normalized.slice(-10)}`;
}
