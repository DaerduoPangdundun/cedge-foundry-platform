import type { FoundryConfigDraftRecord } from "#shared/foundry-config";
import type {
  OntologyLinkDefinition,
  OntologyObjectTypeDefinition,
  OntologyRegistryResponse
} from "#shared/ontology";
import { applyOntologyDraftOverlays } from "../storage/platform_ontology_overlays.js";
import { scopedDefinitionKey } from "../promotion/platform_ontology_promotion_validation_payload.js";

const PREVIEWABLE_DRAFT_STATUSES = new Set(["draft", "validated", "in_review"]);

/**
 * Builds a read-only project draft projection for authoring surfaces such as
 * Map. The active registry is not mutated and no draft is promoted.
 */
export function ontologyDraftObjectTypesForCatalog(
  registry: OntologyRegistryResponse,
  drafts: readonly FoundryConfigDraftRecord[],
  projectId: string
): OntologyObjectTypeDefinition[] {
  return ontologyDraftResourcesForCatalog(registry, drafts, projectId).objectTypes;
}

export function ontologyDraftResourcesForCatalog(
  registry: OntologyRegistryResponse,
  drafts: readonly FoundryConfigDraftRecord[],
  projectId: string
): {
  registry: OntologyRegistryResponse;
  objectTypes: OntologyObjectTypeDefinition[];
  links: OntologyLinkDefinition[];
} {
  const eligible = previewableOntologyDrafts(drafts, projectId);
  if (!eligible.length) return { registry, objectTypes: [], links: [] };
  const changedObjectTypeKeys = new Set<string>();
  const changedLinkKeys = new Set<string>();
  const projected = applyOntologyDraftOverlays(
    registry,
    eligible,
    `foundry-config://project-preview/${encodeURIComponent(projectId)}`,
    {
      ok: true,
      generatedAt: new Date().toISOString(),
      overlays: eligible.length,
      errors: [],
      warnings: []
    },
    undefined,
    { changedObjectTypeKeys, changedLinkKeys }
  );
  return {
    registry: projected,
    objectTypes: projected.objectTypes.filter((objectType) =>
      changedObjectTypeKeys.has(scopedDefinitionKey(objectType)) && definitionProjectMatches(objectType, projectId)
    ).sort(compareDefinitions),
    links: projected.links.filter((link) =>
      changedLinkKeys.has(scopedDefinitionKey(link)) && definitionProjectMatches(link, projectId)
    ).sort(compareDefinitions)
  };
}

function compareDefinitions(left: { id: string }, right: { id: string }): number {
  return scopedDefinitionKey(left).localeCompare(scopedDefinitionKey(right));
}

function previewableOntologyDrafts(
  drafts: readonly FoundryConfigDraftRecord[],
  projectId: string
): FoundryConfigDraftRecord[] {
  return drafts
    .filter((draft) =>
      (draft.kind === "ontology" || draft.kind === "ontology_object_type")
      && PREVIEWABLE_DRAFT_STATUSES.has(draft.status)
      && draft.validation?.ok === true
      && draftProjectId(draft) === projectId
    )
    .sort((left, right) => left.updatedAt.localeCompare(right.updatedAt) || left.draftId.localeCompare(right.draftId));
}

function definitionProjectMatches(
  definition: {
    projectId?: string;
    projectBinding?: { projectId: string };
  },
  projectId: string
): boolean {
  const boundProjectId = definition.projectBinding?.projectId || definition.projectId;
  return !boundProjectId || boundProjectId === projectId;
}

function draftProjectId(draft: FoundryConfigDraftRecord): string {
  return draft.projectBinding?.projectId
    || draft.projectId
    || stringValue(draft.payload.projectId)
    || (isRecord(draft.payload.projectBinding) ? stringValue(draft.payload.projectBinding.projectId) : "");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}
