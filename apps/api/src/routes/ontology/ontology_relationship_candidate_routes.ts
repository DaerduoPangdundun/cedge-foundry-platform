import type { FoundryConfigDraftRecord } from "#shared/foundry-config";
import type { OntologyRegistryResponse } from "#shared/ontology";
import { sendJson } from "../../http/http.js";
import { HttpRouteError, sendRouteError } from "../../http/route_helpers.js";
import { applyOntologyDraftOverlays } from "../../ontology/storage/platform_ontology_overlays.js";
import {
  discoverOntologyRelationshipCandidates,
  relationshipEndpointPair,
  relationshipObjectTypePair,
  type OntologyRelationshipCandidateObjectTypeDeclaration
} from "../../ontology/relationships/ontology_relationship_candidate_discovery.js";
import type { OntologyRouteRequestContext } from "./ontology_route_context.js";
import { resolveOntologyDraftBranchId } from "./ontology_branch_registry.js";
import { ontologyRegistryWithProjectAccess } from "./ontology_registry_read_model.js";
import { ontologyScopeFromUrl } from "./ontology_route_scope.js";

const ACTIVE_DRAFT_STATUSES = new Set(["draft", "validated", "in_review"]);
const CONFIDENCE_RANK = { review: 1, medium: 2, high: 3 } as const;

export async function handleOntologyRelationshipCandidateRoutes({
  request,
  response,
  url,
  context,
  user,
  tenant,
  foundryConfig,
  namespace
}: OntologyRouteRequestContext): Promise<boolean> {
  if (request.method !== "GET" || url.pathname !== "/api/ontology/relationship-candidates") return false;
  try {
    const scope = ontologyScopeFromUrl(url);
    if (!scope.projectId) throw new HttpRouteError("projectId is required", 400);
    const persistence = context.persistence?.dataConnectionMirrorDataset;
    if (!persistence) throw new HttpRouteError("mirrored dataset persistence is unavailable", 503);
    if (!foundryConfig) throw new HttpRouteError("Foundry Config draft service is unavailable", 503);
    const registryScope = { ...tenant, projectId: scope.projectId, scope: "project" as const };
    const published = await (context.ontology.readRegistry?.(registryScope) ?? context.ontology.registry(registryScope));
    const branchId = await resolveOntologyDraftBranchId(context, { ...scope, projectId: scope.projectId }, tenant, published.version);
    const drafts = (await foundryConfig.listPendingOntologyDrafts({ ...tenant, projectId: scope.projectId, branchId: branchId ?? "main" }))
      .filter(draft => draft.validation?.ok)
      .sort((left, right) => left.updatedAt.localeCompare(right.updatedAt) || left.draftId.localeCompare(right.draftId));
    const candidate = applyOntologyDraftOverlays(published, drafts, "ontology-relationship-drafts", {
      ok: true, generatedAt: new Date().toISOString(), overlays: drafts.length, errors: [], warnings: []
    }, registryScope);
    const visible = await ontologyRegistryWithProjectAccess(candidate, url, user, context.persistence, tenant, context.projects);
    const declarations = ontologyRelationshipCandidateObjectTypes(visible, [], scope.projectId);
    const minimumIntersectingValues = optionalBoundedInteger(url.searchParams.get("minimumIntersectingValues"), 1, 1_000);
    const maxDistinctValuesPerProperty = optionalBoundedInteger(url.searchParams.get("maxDistinctValuesPerProperty"), 100, 100_000);
    const pageLimit = optionalBoundedInteger(url.searchParams.get("pageLimit"), 1, 5_000);
    const discovered = await discoverOntologyRelationshipCandidates(persistence, namespace, {
      ...tenant,
      projectId: scope.projectId,
      actor: user.userId,
      actorGroups: user.groups,
      objectTypes: declarations,
      existingLinkEndpointPairs: ontologyRelationshipExistingEndpointPairs(visible, [], scope.projectId),
      existingLinkObjectTypePairs: ontologyRelationshipExistingObjectTypePairs(visible, [], scope.projectId),
      ...(minimumIntersectingValues !== undefined ? { minimumIntersectingValues } : {}),
      ...(maxDistinctValuesPerProperty !== undefined ? { maxDistinctValuesPerProperty } : {}),
      ...(pageLimit !== undefined ? { pageLimit } : {})
    });
    const minimumConfidence = relationshipMinimumConfidence(url.searchParams.get("minimumConfidence"));
    const recommendation = relationshipRecommendation(url.searchParams.get("recommendation"));
    const limit = optionalBoundedInteger(url.searchParams.get("limit"), 1, 500) ?? 100;
    const matching = discovered.candidates.filter((candidate) =>
      CONFIDENCE_RANK[candidate.confidence] >= CONFIDENCE_RANK[minimumConfidence]
      && (recommendation === "all" || candidate.recommendation === recommendation)
    );
    const candidates = matching.slice(0, limit);
    sendJson(response, {
      ...discovered,
      candidateCount: candidates.length,
      candidates,
      dimensionPlans: recommendation === "shared_dimension" || recommendation === "all"
        ? discovered.dimensionPlans
        : [],
      diagnostics: [
        ...discovered.diagnostics,
        `${matching.length} candidates matched minimum confidence ${minimumConfidence}.`,
        `Recommendation filter: ${recommendation}.`,
        ...(matching.length > candidates.length ? [`${matching.length - candidates.length} candidates were omitted by the response limit.`] : [])
      ]
    });
  } catch (error) {
    sendRouteError(response, error);
  }
  return true;
}

export function ontologyRelationshipCandidateObjectTypes(
  registry: Pick<OntologyRegistryResponse, "objectTypes">,
  drafts: readonly FoundryConfigDraftRecord[],
  projectId: string
): OntologyRelationshipCandidateObjectTypeDeclaration[] {
  const declarations = new Map<string, OntologyRelationshipCandidateObjectTypeDeclaration>();
  for (const objectType of registry.objectTypes) {
    if (objectType.projectId && objectType.projectId !== projectId) continue;
    declarations.set(objectType.id, {
      id: objectType.id,
      properties: objectType.properties.map((property) => ({
        id: property.id,
        ...(property.sourceField?.trim() ? { sourceField: property.sourceField.trim() } : {})
      }))
    });
  }
  for (const draft of activeOntologyDrafts(drafts, projectId)) {
    for (const rawObjectType of draftObjectTypes(draft)) {
      const id = stringValue(rawObjectType.id) || stringValue(rawObjectType.apiName);
      if (!id || !Array.isArray(rawObjectType.properties)) continue;
      const properties = rawObjectType.properties.flatMap((rawProperty) => {
        if (!isRecord(rawProperty)) return [];
        const propertyId = stringValue(rawProperty.id);
        if (!propertyId) return [];
        const sourceField = stringValue(rawProperty.sourceField);
        return [{ id: propertyId, ...(sourceField ? { sourceField } : {}) }];
      });
      if (properties.length) declarations.set(id, { id, properties });
    }
  }
  return [...declarations.values()].sort((left, right) => left.id.localeCompare(right.id));
}

export function ontologyRelationshipExistingEndpointPairs(
  registry: Pick<OntologyRegistryResponse, "links">,
  drafts: readonly FoundryConfigDraftRecord[],
  projectId: string
): Set<string> {
  const pairs = new Set<string>();
  for (const link of registry.links) {
    if (link.projectId && link.projectId !== projectId) continue;
    if (link.sourceProperty && link.targetProperty) {
      pairs.add(relationshipEndpointPair(link.from, link.sourceProperty, link.to, link.targetProperty));
    }
  }
  for (const draft of activeOntologyDrafts(drafts, projectId)) {
    for (const rawLink of recordArray(draft.payload.links)) {
      const from = stringValue(rawLink.from) || stringValue(rawLink.sourceObject);
      const to = stringValue(rawLink.to) || stringValue(rawLink.targetObject);
      const sourceProperty = stringValue(rawLink.sourceProperty);
      const targetProperty = stringValue(rawLink.targetProperty);
      if (from && to && sourceProperty && targetProperty) {
        pairs.add(relationshipEndpointPair(from, sourceProperty, to, targetProperty));
      }
    }
  }
  return pairs;
}

export function ontologyRelationshipExistingObjectTypePairs(
  registry: Pick<OntologyRegistryResponse, "links">,
  drafts: readonly FoundryConfigDraftRecord[],
  projectId: string
): Set<string> {
  const pairs = new Set<string>();
  for (const link of registry.links) {
    if (link.projectId && link.projectId !== projectId) continue;
    pairs.add(relationshipObjectTypePair(link.from, link.to));
  }
  for (const draft of activeOntologyDrafts(drafts, projectId)) {
    for (const rawLink of recordArray(draft.payload.links)) {
      const from = stringValue(rawLink.from) || stringValue(rawLink.sourceObject);
      const to = stringValue(rawLink.to) || stringValue(rawLink.targetObject);
      if (from && to) pairs.add(relationshipObjectTypePair(from, to));
    }
  }
  return pairs;
}

function activeOntologyDrafts(
  drafts: readonly FoundryConfigDraftRecord[],
  projectId: string
): FoundryConfigDraftRecord[] {
  return drafts
    .filter((draft) =>
      (draft.kind === "ontology" || draft.kind === "ontology_object_type")
      && ACTIVE_DRAFT_STATUSES.has(draft.status)
      && draft.validation?.ok === true
      && (draft.projectBinding?.projectId || draft.projectId || stringValue(draft.payload.projectId)) === projectId
    )
    .sort((left, right) => left.updatedAt.localeCompare(right.updatedAt) || left.draftId.localeCompare(right.draftId));
}

function draftObjectTypes(draft: FoundryConfigDraftRecord): Record<string, unknown>[] {
  if (draft.kind === "ontology_object_type") return [draft.payload];
  return recordArray(draft.payload.objectTypes);
}

function relationshipMinimumConfidence(value: string | null): keyof typeof CONFIDENCE_RANK {
  if (!value || value === "review" || value === "all") return "review";
  if (value === "medium" || value === "high") return value;
  throw new HttpRouteError("minimumConfidence must be high, medium, review, or all", 400);
}

function relationshipRecommendation(value: string | null): "direct_link" | "shared_dimension" | "review_only" | "all" {
  if (!value || value === "direct_link") return "direct_link";
  if (value === "shared_dimension" || value === "review_only" || value === "all") return value;
  throw new HttpRouteError("recommendation must be direct_link, shared_dimension, review_only, or all", 400);
}

function optionalBoundedInteger(value: string | null, minimum: number, maximum: number): number | undefined {
  if (value === null || value === "") return undefined;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < minimum || parsed > maximum) {
    throw new HttpRouteError(`expected an integer between ${minimum} and ${maximum}`, 400);
  }
  return parsed;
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
