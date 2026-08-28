import type {
  OntologyActiveVersion,
  OntologyHealthObservation,
  OntologyHealthObservationStatus,
  OntologyVersion
} from "#shared/ontology";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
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
}

export interface PlatformOntologyDefinitionPersistence {
  listPublished(
    namespace: string,
    limit?: number,
    tenant?: PlatformTenantScope
  ): Promise<PlatformOntologyDefinitionProjection[]>;
  objectSecurityReferenceUsage?(
    namespace: string,
    request: PlatformObjectSecurityReferenceValidationRequest,
    tenant?: PlatformTenantScope
  ): Promise<PlatformObjectSecurityReferenceUsageResponse>;
  getActiveVersion?(namespace: string, tenant?: PlatformTenantScope): Promise<OntologyActiveVersion | null>;
  listVersions?(namespace: string, limit?: number, tenant?: PlatformTenantScope): Promise<PlatformOntologyVersionRecord[]>;
  listHealthObservations?(namespace: string, limit?: number, tenant?: PlatformTenantScope): Promise<OntologyHealthObservation[]>;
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
