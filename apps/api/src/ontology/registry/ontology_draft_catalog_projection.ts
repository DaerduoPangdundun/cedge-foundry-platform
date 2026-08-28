import type { FoundryConfigDraftRecord } from "#shared/foundry-config";
import type {
  OntologyLinkDefinition,
  OntologyObjectTypeDefinition,
  OntologyRegistryResponse
} from "#shared/ontology";
import { applyOntologyDraftOverlays } from "../storage/platform_ontology_overlays.js";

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
  objectTypes: OntologyObjectTypeDefinition[];
  links: OntologyLinkDefinition[];
} {
  const eligible = previewableOntologyDrafts(drafts, projectId);
  if (!eligible.length) return { objectTypes: [], links: [] };
  const requestedObjectTypeIds = new Set(eligible.flatMap(draftObjectTypeIds));
  const requestedLinkIds = new Set(eligible.flatMap(draftLinkIds));
  if (!requestedObjectTypeIds.size && !requestedLinkIds.size) {
    return { objectTypes: [], links: [] };
  }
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
    }
  );
  const latestById = new Map<string, OntologyObjectTypeDefinition>();
  for (const objectType of projected.objectTypes) {
    if (requestedObjectTypeIds.has(objectType.id) && definitionProjectMatches(objectType, projectId)) {
      latestById.set(objectType.id, objectType);
    }
  }
  const latestLinksById = new Map<string, OntologyLinkDefinition>();
  for (const link of projected.links) {
    if (requestedLinkIds.has(link.id) && definitionProjectMatches(link, projectId)) {
      latestLinksById.set(link.id, link);
    }
  }
  return {
    objectTypes: [...latestById.values()].sort((left, right) => left.id.localeCompare(right.id)),
    links: [...latestLinksById.values()].sort((left, right) => left.id.localeCompare(right.id))
  };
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

function draftObjectTypeIds(draft: FoundryConfigDraftRecord): string[] {
  if (draft.kind === "ontology_object_type") {
    const id = stringValue(draft.payload.id) || stringValue(draft.payload.apiName);
    return id ? [id] : [];
  }
  return recordArray(draft.payload.objectTypes).flatMap((objectType) => {
    const id = stringValue(objectType.id) || stringValue(objectType.apiName);
    return id ? [id] : [];
  });
}

function draftLinkIds(draft: FoundryConfigDraftRecord): string[] {
  if (draft.kind !== "ontology") return [];
  return [
    ...recordArray(draft.payload.links),
    ...recordArray(draft.payload.linkTypes)
  ].flatMap((link) => {
    const id = stringValue(link.id) || stringValue(link.apiName);
    return id ? [id] : [];
  });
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

function recordArray(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}
