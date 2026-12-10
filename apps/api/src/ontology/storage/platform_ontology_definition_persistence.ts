import type {
  OntologyActiveVersion,
  OntologyCatalogHealthIssueCode,
  OntologyHealthObservation,
  OntologyHealthObservationStatus,
  OntologyVersion
} from "#shared/ontology";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import type { OntologyHealthReadOptions, OntologyHealthReadPage } from "./platform_ontology_health_read.js";
import type {
  PlatformObjectSecurityReferenceUsageResponse,
  PlatformObjectSecurityReferenceValidationRequest
} from "#shared/identity";

export type PlatformOntologyDefinitionType =
  | "object_type"
  | "link"
  | "data_source"
  | "source_mapping"
  | "query_pattern"
  | "shared_property"
  | "group"
  | "interface"
  | "value_type"
  | "ontology_code_repository";

export type PlatformOntologyDefinitionStatus = "published";

export interface PlatformOntologyDefinitionProjectBinding {
  projectId: string;
  resourceId?: string;
  resourceType?: string;
  resourceName?: string;
}

export interface PlatformOntologyDefinitionProjectScope {
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  resourceName?: string;
  projectBinding?: PlatformOntologyDefinitionProjectBinding;
}

export function ontologyDefinitionScopeIdentity(scope: PlatformOntologyDefinitionProjectScope): [string, string, string] {
  return [
    scope.projectId || scope.projectBinding?.projectId || "",
    scope.resourceId || scope.projectBinding?.resourceId || "",
    scope.resourceType || scope.projectBinding?.resourceType || ""
  ];
}

export interface PlatformOntologyDefinitionProjection extends PlatformTenantScope {
  namespace: string;
  status: PlatformOntologyDefinitionStatus;
  definitionType: PlatformOntologyDefinitionType;
  definitionId: string;
  draftId: string;
  sourceKind: "ontology_object_type" | "ontology";
  title: string;
  publishedVersion: string;
  publishedAt: string;
  updatedAt: string;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  resourceName?: string;
  projectBinding?: PlatformOntologyDefinitionProjectBinding;
  payload: Record<string, unknown>;
}

export type PlatformOntologyDefinitionPublishedCursor = Pick<PlatformOntologyDefinitionProjection,
  "publishedAt" | "draftId" | "publishedVersion" | "definitionType" | "definitionId" | "projectId" | "resourceId" | "resourceType">;

export interface PlatformOntologyPublishedSourceMappingBinding {
  projectId: string;
  sourceId: string;
  sourceInstanceId?: string;
  entityId: string;
  dataSourceId: string;
}

export interface PlatformOntologyDefinitionReplaceOperation extends PlatformTenantScope {
  // Derived read-model write emitted from Foundry Config publish/import flows.
  kind: "ontology-definition.projections.replace";
  namespace: string;
  status: PlatformOntologyDefinitionStatus;
  draftId: string;
  sourceKind: "ontology_object_type" | "ontology";
  title: string;
  publishedVersion: string;
  publishedAt: string;
  updatedAt: string;
  definitions: Array<{
    definitionType: PlatformOntologyDefinitionType;
    definitionId: string;
    projectId?: string;
    resourceId?: string;
    resourceType?: string;
    resourceName?: string;
    projectBinding?: PlatformOntologyDefinitionProjectBinding;
    payload: Record<string, unknown>;
  }>;
}

export interface PlatformOntologyDefinitionClearOperation extends PlatformTenantScope {
  // Maintenance-only reset used before replaying published Foundry Config records.
  kind: "ontology-definition.projections.clear";
  namespace: string;
  status: PlatformOntologyDefinitionStatus;
}

export type PlatformOntologyVersionRecord = Omit<OntologyVersion, "state">;

export interface PlatformOntologyVersionReadScope {
  projectId: string;
  resource?: Pick<OntologyVersion["affectedResources"][number], "kind" | "id">;
  versionId?: string;
  beforeVersionId?: string;
}

export interface PlatformOntologyVersionActivateOperation extends PlatformTenantScope {
  kind: "ontology-version.activate";
  namespace: string;
  version: PlatformOntologyVersionRecord;
  activation: OntologyActiveVersion;
}

export interface PlatformOntologyHealthObservationsReplaceOperation extends PlatformTenantScope {
  kind: "ontology-health.observations.replace";
  namespace: string;
  activeVersionId?: string;
  evaluatedAt: string;
  observations: OntologyHealthObservation[];
  resolution?: {
    codes: readonly OntologyCatalogHealthIssueCode[];
    resourceKinds: readonly OntologyHealthObservation["resourceKind"][];
    resources?: readonly PlatformOntologyHealthResolutionTarget[];
  };
}

export interface PlatformOntologyHealthResolutionTarget extends Pick<OntologyHealthObservation, "resourceKind" | "resourceId" | "resourceScope"> {
  exceptCodes?: readonly OntologyCatalogHealthIssueCode[];
}

export interface PlatformOntologyDefinitionPersistence {
  listPublishedRevision?(
    namespace: string, draftId: string, publishedVersion: string, tenant?: PlatformTenantScope
  ): Promise<PlatformOntologyDefinitionProjection[]>;
  listPublished(
    namespace: string,
    limit?: number,
    tenant?: PlatformTenantScope,
    after?: PlatformOntologyDefinitionPublishedCursor,
    sourceMappingBindings?: readonly PlatformOntologyPublishedSourceMappingBinding[]
  ): Promise<PlatformOntologyDefinitionProjection[]>;
  objectSecurityReferenceUsage?(
    namespace: string,
    request: PlatformObjectSecurityReferenceValidationRequest,
    tenant?: PlatformTenantScope
  ): Promise<PlatformObjectSecurityReferenceUsageResponse>;
  getActiveVersion?(namespace: string, tenant?: PlatformTenantScope): Promise<OntologyActiveVersion | null>;
  listVersions?(
    namespace: string,
    limit?: number,
    tenant?: PlatformTenantScope,
    scope?: PlatformOntologyVersionReadScope
  ): Promise<PlatformOntologyVersionRecord[]>;
  listHealthObservations?(namespace: string, limit?: number, tenant?: PlatformTenantScope): Promise<OntologyHealthObservation[]>;
  pageHealthObservations?(namespace: string, options: OntologyHealthReadOptions, tenant?: PlatformTenantScope): Promise<OntologyHealthReadPage>;
  getHealthObservation?(namespace: string, issueId: string, tenant?: PlatformTenantScope): Promise<OntologyHealthObservation | null>;
  updateHealthObservation?(
    namespace: string,
    issueId: string,
    update: {
      status: Exclude<OntologyHealthObservationStatus, "resolved">;
      owner?: string;
      remediation?: string;
      updatedAt: string;
      updatedBy: string;
    },
    tenant?: PlatformTenantScope
  ): Promise<boolean>;
}
