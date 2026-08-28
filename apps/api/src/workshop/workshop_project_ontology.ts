import type { FoundryConfigDraftRecord } from "#shared/foundry-config";
import type { OntologyObjectTypeDefinition, OntologyRegistryResponse } from "#shared/ontology";
import type {
  PlatformFoundryConfigService,
  PlatformObjectSetAccessRequest,
  PlatformOntologyService
} from "../core/runtime/platform_runtime_services.js";
import {
  applyPlatformOntologyPromotionDraft,
  createPlatformOntologyPromotionPromoted,
  type PlatformOntologyDefinitions,
  type PlatformOntologyPromotionValidationIssue
} from "../ontology/promotion/platform_ontology_promotion_validation.js";

const WORKSHOP_CANDIDATE_DRAFT_STATUSES = new Set(["validated", "in_review"]);
const WORKSHOP_CANDIDATE_DRAFT_KINDS = new Set(["ontology", "ontology_object_type"]);
const WORKSHOP_CANDIDATE_DRAFT_LIMIT = 5_000;

function projectIdForDraft(draft: FoundryConfigDraftRecord): string | undefined {
  return draft.projectId ?? draft.projectBinding?.projectId;
}

function definitionsFromRegistry(registry: OntologyRegistryResponse): PlatformOntologyDefinitions {
  return {
    objectTypes: [...registry.objectTypes],
    links: [...registry.links],
    dataSources: [...registry.dataSources],
    sourceMappings: [...(registry.sourceMappings ?? [])],
    queryPatterns: [...registry.queryPatterns],
    sharedProperties: [...(registry.sharedProperties ?? [])],
    groups: [...(registry.groups ?? [])],
    interfaces: [...(registry.interfaces ?? [])],
    valueTypes: [...(registry.valueTypes ?? [])],
    ontologyCodeRepositories: [...(registry.ontologyCodeRepositories ?? [])]
  };
}

function cloneDefinitions(definitions: PlatformOntologyDefinitions): PlatformOntologyDefinitions {
  return {
    objectTypes: [...definitions.objectTypes],
    links: [...definitions.links],
    dataSources: [...definitions.dataSources],
    sourceMappings: [...(definitions.sourceMappings ?? [])],
    queryPatterns: [...definitions.queryPatterns],
    sharedProperties: [...definitions.sharedProperties],
    groups: [...definitions.groups],
    interfaces: [...definitions.interfaces],
    valueTypes: [...definitions.valueTypes],
    ontologyCodeRepositories: [...definitions.ontologyCodeRepositories]
  };
}

function candidateDrafts(
  drafts: FoundryConfigDraftRecord[],
  projectId: string
): FoundryConfigDraftRecord[] {
  return drafts
    .filter((draft) =>
      projectIdForDraft(draft) === projectId
      && WORKSHOP_CANDIDATE_DRAFT_KINDS.has(draft.kind)
      && WORKSHOP_CANDIDATE_DRAFT_STATUSES.has(draft.status)
      && draft.validation?.ok === true
    )
    .sort((left, right) =>
      left.updatedAt.localeCompare(right.updatedAt)
      || left.draftId.localeCompare(right.draftId)
    );
}

export async function projectScopedWorkshopCandidateObjectTypes({
  ontology,
  foundryConfig,
  projectId,
  access
}: {
  ontology?: PlatformOntologyService;
  foundryConfig?: PlatformFoundryConfigService;
  projectId: string;
  access?: PlatformObjectSetAccessRequest;
}): Promise<OntologyObjectTypeDefinition[]> {
  if (!ontology || !foundryConfig || !projectId) return [];

  const registry = ontology.registry();
  const tenant = {
    ...(access?.organizationId ? { organizationId: access.organizationId } : {}),
    ...(access?.spaceId ? { spaceId: access.spaceId } : {})
  };

  let drafts: FoundryConfigDraftRecord[];
  try {
    drafts = await foundryConfig.forTenant(tenant).listDrafts({
      limit: WORKSHOP_CANDIDATE_DRAFT_LIMIT,
      projectId,
      ...tenant
    });
  } catch {
    return [];
  }

  let definitions = definitionsFromRegistry(registry);
  const existingObjectTypeIds = new Set(registry.objectTypes.map((objectType) => objectType.id));

  for (const draft of candidateDrafts(drafts, projectId)) {
    const next = cloneDefinitions(definitions);
    const issues: PlatformOntologyPromotionValidationIssue[] = [];
    applyPlatformOntologyPromotionDraft(
      next,
      {
        draftId: draft.draftId,
        kind: draft.kind,
        payload: draft.payload
      },
      createPlatformOntologyPromotionPromoted(),
      issues,
      {
        existingObjectTypeIds,
        warnOnExistingObjectTypes: false
      }
    );
    if (issues.some((issue) => issue.severity === "error")) continue;
    definitions = next;
  }

  return definitions.objectTypes;
}
