import type { ActionTypeRegistryResponse } from "#shared/actions";
import type {
  OntologyObjectIndexState,
  OntologyOverlayRefreshResult,
  OntologyRegistryResponse
} from "#shared/ontology";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import type { PlatformProjectService } from "../../projects/platform_project_contract.js";
import type {
  PlatformObjectSecurityReferenceValidationRequest,
  PlatformObjectSecurityReferenceValidationResponse
} from "#shared/identity";
import type { MarketplaceProductPublicationPolicy } from "#shared/marketplace";
import type { ActionTestRunEvidenceRecord } from "#shared/action-test-runs";

export type {
  FoundryConfigDraftCreateRequest,
  FoundryConfigDraftKind,
  FoundryConfigDraftRecord,
  FoundryConfigDraftResponse,
  FoundryConfigDraftsResponse,
  FoundryConfigDraftStatus,
  FoundryConfigDraftValidationResponse,
  FoundryConfigObjectTypeDeleteImpact,
  FoundryConfigObjectTypeDeletePolicyItem,
  FoundryConfigObjectTypeDeletePreflightResponse,
  FoundryConfigObjectTypesDeleteRequest,
  FoundryConfigObjectTypesDeletePreflightItem,
  FoundryConfigObjectTypesDeletePreflightResponse,
  FoundryConfigOntologyResourceDeleteActionItem,
  FoundryConfigOntologyResourcesDeletePreflightResponse,
  FoundryConfigOntologyResourcesDeleteRequest,
  FoundryConfigOntologyOverlayApprovalRecord,
  FoundryConfigOntologyOverlayApprovalResponse,
  FoundryConfigOntologyOverlayApprovalsResponse,
  FoundryConfigOntologyOverlayArtifactEvaluation,
  FoundryConfigOntologyOverlayBundle,
  FoundryConfigOntologyOverlayDiffChange,
  FoundryConfigOntologyOverlayDiffEntry,
  FoundryConfigOntologyOverlayDiffSection,
  FoundryConfigOntologyOverlayImportConflict,
  FoundryConfigOntologyOverlayImportConflictRecordSummary,
  FoundryConfigOntologyOverlayImportPreview,
  FoundryConfigOntologyOverlayImportRequest,
  FoundryConfigOntologyOverlayImportResult,
  FoundryConfigOntologyOverlayImportSkippedResult,
  FoundryConfigOntologyOverlayImportSuccessResult,
  FoundryConfigOntologyOverlayPromotionMetadata,
  FoundryConfigOntologyProjectionRebuildResult,
  FoundryConfigOntologyPromotionDraftKind,
  FoundryConfigOntologyPromotionPromoted,
  FoundryConfigOntologyPromotionValidationField,
  FoundryConfigOntologyPromotionValidationIssue,
  FoundryConfigOntologyPromotionValidationResult,
  FoundryConfigProjectBinding,
  FoundryConfigTransitionRequest,
  FoundryConfigValidation,
  FoundryConfigWorkspaceOptions,
  FoundryConfigWorkspaceResponse
} from "#shared/foundry-config";

export class FoundryConfigError extends Error {
  constructor(message: string, readonly status = 400, readonly details?: Record<string, unknown>) {
    super(message);
  }
}

export interface FoundryConfigAuthoringScope extends PlatformTenantScope {
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  scope?: "project" | "global" | "all";
}

export interface FoundryConfigValidationContext {
  tenant?: PlatformTenantScope;
  marketplaceProductPublicationPolicy?: (
    request: { storeId: string; projectId: string },
    tenant: PlatformTenantScope
  ) => Promise<MarketplaceProductPublicationPolicy | undefined>;
  validateObjectSecurityReferences?: (
    request: PlatformObjectSecurityReferenceValidationRequest,
    tenant: PlatformTenantScope
  ) => Promise<PlatformObjectSecurityReferenceValidationResponse>;
  projects?: Pick<PlatformProjectService, "getResource" | "getResourceCreateOperations">;
  ontology?: (scope?: FoundryConfigAuthoringScope) => OntologyRegistryResponse | undefined;
  readOntologyForAuthoring?: (scope: FoundryConfigAuthoringScope) => Promise<OntologyRegistryResponse | undefined>;
  actions?: () => ActionTypeRegistryResponse | undefined;
  readActionsForAuthoring?: (scope: FoundryConfigAuthoringScope) => Promise<ActionTypeRegistryResponse>;
  actionTestRunEvidence?: (query: {
    actionTypeId: string;
    organizationId: string;
    spaceId: string;
    projectId?: string;
    branchId?: string;
    limit?: number;
  }) => Promise<ActionTestRunEvidenceRecord[]>;
  ontologyOverlays?: {
    refresh?(tenant?: PlatformTenantScope): Promise<OntologyOverlayRefreshResult>;
  };
  objectIndex?: {
    read(options?: PlatformTenantScope & {
      projectId?: string;
      resourceId?: string;
      scope?: "global" | "project" | "all";
    }): Promise<{
      state: OntologyObjectIndexState;
      objectTypes?: Record<string, number>;
    }>;
  };
}
