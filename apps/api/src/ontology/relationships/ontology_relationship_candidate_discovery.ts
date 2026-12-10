import type { DataConnectionMirroredDatasetRowRecord } from "#shared/data-connection";
import type {
  OntologyRelationshipCandidate,
  OntologyRelationshipCandidateConfidence,
  OntologyRelationshipDimensionPlan,
  OntologyRelationshipCandidatesResponse
} from "#shared/ontology";
import type {
  DataConnectionMirroredDatasetRowCursor,
  DataConnectionMirroredDatasetRowPageReader,
  DataConnectionMirrorDatasetPersistence
} from "../../data_connection/storage/data_connection_mirror_dataset_persistence.js";
import { requireDataConnectionTenantScope, type DataConnectionTenantScope } from "../../data_connection/scope/project_scope.js";
import { dataConnectionSourceAccessAllowed } from "../../data_connection/scope/scope.js";

const DEFAULT_PAGE_LIMIT = 1_000;
const MAX_PAGE_LIMIT = 5_000;
const DEFAULT_MAX_DISTINCT_VALUES = 20_000;
const MAX_DISTINCT_VALUES = 100_000;
const GENERIC_RELATIONSHIP_KEYS = new Set([
  "category", "class", "date", "district", "gender", "grade", "language",
  "level", "name", "number", "sector", "status", "type", "year"
]);
const TECHNICAL_RELATIONSHIP_KEYS = new Set([
  "object id", "objectid", "record id", "recordid", "row", "row id", "row number",
  "source record id", "source recordid"
]);
const CONTACT_KEY_TOKENS = new Set(["fax", "mobile", "phone", "telephone"]);
const NON_RELATIONSHIP_KEY_TOKENS = new Set([
  "address", "desc", "description", "easting", "email", "latitude", "longitude", "measure",
  "metric", "name", "northing", "remarks", "title", "url", "website"
]);
const SHARED_DIMENSION_KEYS = new Set([
  "academic year", "category", "class", "date", "discipline", "district", "gender", "grade",
  "industry", "institution", "language", "level", "school year", "sector", "status", "type", "year"
]);
const SHARED_DIMENSION_TOKENS = new Set([
  "category", "class", "date", "discipline", "district", "gender", "grade", "industry",
  "institution", "language", "level", "sector", "status", "type", "year"
]);
const IDENTIFIER_TOKENS = new Set([
  "account", "code", "id", "key", "number", "reference", "registration", "serial", "uuid"
]);

export interface OntologyRelationshipCandidateObjectTypeDeclaration {
  id: string;
  properties: Array<{ id: string; sourceField?: string }>;
}

export interface OntologyRelationshipCandidateDiscoveryOptions extends DataConnectionTenantScope {
  projectId: string;
  actor?: string;
  actorGroups?: string[];
  objectTypes: readonly OntologyRelationshipCandidateObjectTypeDeclaration[];
  existingLinkEndpointPairs?: ReadonlySet<string>;
  existingLinkObjectTypePairs?: ReadonlySet<string>;
  pageLimit?: number;
  maxDistinctValuesPerProperty?: number;
  minimumIntersectingValues?: number;
}

interface PropertyAccumulator {
  objectTypeId: string;
  propertyId: string;
  sourceField: string;
  semanticKeys: string[];
  populatedRows: number;
  values: Map<string, number>;
  valuesTruncated: boolean;
}

export async function discoverOntologyRelationshipCandidates(
  persistence: DataConnectionMirrorDatasetPersistence,
  namespace: string,
  options: OntologyRelationshipCandidateDiscoveryOptions
): Promise<OntologyRelationshipCandidatesResponse> {
  const projectId = options.projectId.trim();
  if (!projectId) throw new Error("Relationship candidate discovery requires projectId.");
  const tenant = requireDataConnectionTenantScope(options);
  const sourceScope = { ...tenant, projectId, actor: options.actor, actorGroups: options.actorGroups, sourceAccessMode: "read" as const };
  const pageLimit = boundedInteger(options.pageLimit, DEFAULT_PAGE_LIMIT, 1, MAX_PAGE_LIMIT);
  const maxDistinctValues = boundedInteger(
    options.maxDistinctValuesPerProperty,
    DEFAULT_MAX_DISTINCT_VALUES,
    100,
    MAX_DISTINCT_VALUES
  );
  const minimumIntersectingValues = boundedInteger(options.minimumIntersectingValues, 2, 1, 1_000);
  const declarations = relationshipPropertyDeclarations(options.objectTypes);
  const accumulators = new Map<string, PropertyAccumulator>();
  const declarationsByObjectType = new Map<string, ReturnType<typeof relationshipPropertyDeclarations>>();
  for (const declaration of declarations) {
    const scoped = declarationsByObjectType.get(declaration.objectTypeId) ?? [];
    scoped.push(declaration);
    declarationsByObjectType.set(declaration.objectTypeId, scoped);
  }

  let scannedRows = 0;
  const scan = async (readPage: DataConnectionMirroredDatasetRowPageReader) => {
    let cursor: DataConnectionMirroredDatasetRowCursor | undefined;
    const seenCursors = new Set<string>();
    do {
      const page = await readPage({ activeOnly: true, limit: pageLimit, filters: { ...tenant, projectId }, cursor });
      for (const row of page.rows) {
        const objectDeclarations = declarationsByObjectType.get(row.targetObjectTypeId?.trim() ?? "");
        if (!objectDeclarations?.length || !dataConnectionSourceAccessAllowed(row.security, sourceScope)) continue;
        scannedRows += 1;
        accumulateRelationshipPropertyValues(row, objectDeclarations, accumulators, maxDistinctValues);
      }
      const nextCursor = page.nextCursor;
      if (nextCursor) {
        const cursorKey = JSON.stringify([nextCursor.updatedAt, nextCursor.rowId, nextCursor.mirrorId]);
        if (seenCursors.has(cursorKey)) throw new Error("Relationship candidate discovery cursor did not advance.");
        seenCursors.add(cursorKey);
      }
      cursor = nextCursor;
    } while (cursor);
  };
  if (declarationsByObjectType.size) {
    if (persistence.withRowsSnapshot) await persistence.withRowsSnapshot(namespace, tenant, scan);
    else await scan(page => persistence.listRowsPage(namespace, page));
  }

  const candidates = relationshipCandidatesFromAccumulators(
    [...accumulators.values()],
    options.existingLinkEndpointPairs ?? new Set(),
    options.existingLinkObjectTypePairs ?? new Set(),
    minimumIntersectingValues
  );
  return {
    kind: "ontology_relationship_candidates",
    projectId,
    generatedAt: new Date().toISOString(),
    scannedRows,
    scannedObjectTypes: new Set([...accumulators.values()].map((item) => item.objectTypeId)).size,
    candidateCount: candidates.length,
    candidates,
    dimensionPlans: relationshipDimensionPlans(candidates),
    diagnostics: [
      `Candidates are advisory and require a governed link draft before publication.`,
      `Distinct values are capped at ${maxDistinctValues.toLocaleString("en-US")} per property.`
    ]
  };
}

export function relationshipDimensionPlans(
  candidates: readonly OntologyRelationshipCandidate[]
): OntologyRelationshipDimensionPlan[] {
  const grouped = new Map<string, OntologyRelationshipCandidate[]>();
  for (const candidate of candidates) {
    if (candidate.recommendation !== "shared_dimension") continue;
    const rows = grouped.get(candidate.semanticKey) ?? [];
    rows.push(candidate);
    grouped.set(candidate.semanticKey, rows);
  }
  return [...grouped.entries()].map(([semanticKey, rows]) => {
    const endpoints = new Map<string, {
      endpoint: OntologyRelationshipCandidate["from"];
      connected: Set<string>;
      matchedRows: number;
    }>();
    for (const candidate of rows) {
      const fromKey = relationshipCandidateEndpointKey(candidate.from);
      const toKey = relationshipCandidateEndpointKey(candidate.to);
      const from = endpoints.get(fromKey) ?? {
        endpoint: candidate.from,
        connected: new Set<string>(),
        matchedRows: 0
      };
      from.connected.add(toKey);
      from.matchedRows += candidate.evidence.toMatchedRows;
      endpoints.set(fromKey, from);
      const to = endpoints.get(toKey) ?? {
        endpoint: candidate.to,
        connected: new Set<string>(),
        matchedRows: 0
      };
      to.connected.add(fromKey);
      to.matchedRows += candidate.evidence.fromMatchedRows;
      endpoints.set(toKey, to);
    }
    const hubCandidates = [...endpoints.values()]
      .filter(({ endpoint }) =>
        endpoint.distinctValues >= 2
        && endpoint.distinctValues <= 1_000
        && endpoint.uniquenessRatio >= 0.98
      )
      .sort((left, right) =>
        right.connected.size - left.connected.size
        || right.matchedRows - left.matchedRows
        || left.endpoint.populatedRows - right.endpoint.populatedRows
        || relationshipCandidateEndpointKey(left.endpoint).localeCompare(relationshipCandidateEndpointKey(right.endpoint))
      )
      .slice(0, 5)
      .map(({ endpoint, connected, matchedRows }) => ({
        ...endpoint,
        connectedEndpoints: connected.size,
        matchedRowsAcrossEndpoints: matchedRows
      }));
    return {
      semanticKey,
      candidateCount: rows.length,
      endpointCount: endpoints.size,
      memberObjectTypeIds: [...new Set([...endpoints.values()].map(({ endpoint }) => endpoint.objectTypeId))].sort(),
      hubCandidates,
      diagnostics: hubCandidates.length
        ? ["Hub candidates are structural recommendations and still require a governed dimension draft."]
        : ["No unique bounded endpoint is available; create a governed derived dimension before adding links."]
    };
  }).sort((left, right) =>
    right.endpointCount - left.endpointCount || left.semanticKey.localeCompare(right.semanticKey)
  );
}

function relationshipCandidateEndpointKey(endpoint: OntologyRelationshipCandidate["from"]): string {
  return `${endpoint.objectTypeId}\u0000${endpoint.propertyId}`;
}

function relationshipPropertyDeclarations(
  objectTypes: readonly OntologyRelationshipCandidateObjectTypeDeclaration[]
) {
  return objectTypes.flatMap((objectType) => objectType.properties.flatMap((property) => {
    const sourceField = property.sourceField?.trim() || property.id.trim();
    const normalizedKeys = [
      normalizeRelationshipSemanticKey(sourceField),
      normalizeRelationshipSemanticKey(property.id)
    ].filter(Boolean);
    const semanticKeys = [...new Set([
      ...normalizedKeys,
      ...normalizedKeys.map(relationshipDimensionSemanticKey).filter(Boolean)
    ])];
    if (!sourceField || !semanticKeys.length) return [];
    return [{
      objectTypeId: objectType.id,
      propertyId: property.id,
      sourceField,
      semanticKeys
    }];
  }));
}

function accumulateRelationshipPropertyValues(
  row: DataConnectionMirroredDatasetRowRecord,
  declarations: ReturnType<typeof relationshipPropertyDeclarations>,
  accumulators: Map<string, PropertyAccumulator>,
  maxDistinctValues: number
): void {
  const payloadKeys = new Map(Object.keys(row.payload).map((key) => [normalizeSourceFieldLookup(key), key]));
  for (const declaration of declarations) {
    const sourceKey = payloadKeys.get(normalizeSourceFieldLookup(declaration.sourceField))
      ?? payloadKeys.get(normalizeSourceFieldLookup(declaration.propertyId));
    if (!sourceKey) continue;
    const normalizedValue = normalizeRelationshipValue(row.payload[sourceKey]);
    if (normalizedValue === undefined) continue;
    const key = `${declaration.objectTypeId}\u0000${declaration.propertyId}`;
    const accumulator = accumulators.get(key) ?? {
      ...declaration,
      populatedRows: 0,
      values: new Map<string, number>(),
      valuesTruncated: false
    };
    accumulator.populatedRows += 1;
    const current = accumulator.values.get(normalizedValue);
    if (current !== undefined) {
      accumulator.values.set(normalizedValue, current + 1);
    } else if (accumulator.values.size < maxDistinctValues) {
      accumulator.values.set(normalizedValue, 1);
    } else {
      accumulator.valuesTruncated = true;
    }
    accumulators.set(key, accumulator);
  }
}

function relationshipCandidatesFromAccumulators(
  accumulators: PropertyAccumulator[],
  existingLinkEndpointPairs: ReadonlySet<string>,
  existingLinkObjectTypePairs: ReadonlySet<string>,
  minimumIntersectingValues: number
): OntologyRelationshipCandidate[] {
  const bySemanticKey = new Map<string, PropertyAccumulator[]>();
  for (const accumulator of accumulators) {
    for (const semanticKey of accumulator.semanticKeys) {
      const scoped = bySemanticKey.get(semanticKey) ?? [];
      scoped.push(accumulator);
      bySemanticKey.set(semanticKey, scoped);
    }
  }
  const candidates = new Map<string, OntologyRelationshipCandidate>();
  for (const [semanticKey, properties] of bySemanticKey) {
    for (let leftIndex = 0; leftIndex < properties.length; leftIndex += 1) {
      for (let rightIndex = leftIndex + 1; rightIndex < properties.length; rightIndex += 1) {
        const left = properties[leftIndex];
        const right = properties[rightIndex];
        if (!left || !right || left.objectTypeId === right.objectTypeId) continue;
        const ordered = orderRelationshipEndpoints(left, right);
        const endpointPair = relationshipEndpointPair(
          ordered.from.objectTypeId,
          ordered.from.propertyId,
          ordered.to.objectTypeId,
          ordered.to.propertyId
        );
        const reversePair = relationshipEndpointPair(
          ordered.to.objectTypeId,
          ordered.to.propertyId,
          ordered.from.objectTypeId,
          ordered.from.propertyId
        );
        if (existingLinkEndpointPairs.has(endpointPair) || existingLinkEndpointPairs.has(reversePair)) continue;
        const transitivePath = relationshipPathExistsWithinTwoHops(
          ordered.from.objectTypeId,
          ordered.to.objectTypeId,
          existingLinkObjectTypePairs
        );
        const candidate = buildRelationshipCandidate(
          semanticKey,
          ordered.from,
          ordered.to,
          minimumIntersectingValues,
          transitivePath
        );
        if (!candidate) continue;
        const key = `${candidate.from.objectTypeId}\u0000${candidate.from.propertyId}\u0000${candidate.to.objectTypeId}\u0000${candidate.to.propertyId}`;
        const current = candidates.get(key);
        if (!current || relationshipCandidateRank(candidate) > relationshipCandidateRank(current)) candidates.set(key, candidate);
      }
    }
  }
  return [...candidates.values()].sort((left, right) =>
    relationshipCandidateRank(right) - relationshipCandidateRank(left)
    || right.evidence.intersectingDistinctValues - left.evidence.intersectingDistinctValues
    || left.candidateId.localeCompare(right.candidateId)
  );
}

function buildRelationshipCandidate(
  semanticKey: string,
  from: PropertyAccumulator,
  to: PropertyAccumulator,
  minimumIntersectingValues: number,
  transitivePath: boolean
): OntologyRelationshipCandidate | undefined {
  const intersectingValues = [...from.values.keys()].filter((value) => to.values.has(value));
  if (intersectingValues.length < minimumIntersectingValues) return undefined;
  const fromDistinctCoverage = ratio(intersectingValues.length, from.values.size);
  const toDistinctCoverage = ratio(intersectingValues.length, to.values.size);
  const fromUniqueness = ratio(from.values.size, from.populatedRows);
  const toUniqueness = ratio(to.values.size, to.populatedRows);
  const fromMatchedRows = intersectingValues.reduce((count, value) => count + (from.values.get(value) ?? 0), 0);
  const toMatchedRows = intersectingValues.reduce((count, value) => count + (to.values.get(value) ?? 0), 0);
  const fromUnique = fromUniqueness >= 0.98;
  const toUnique = toUniqueness >= 0.98;
  const suggestedCardinality = fromUnique && toUnique
    ? "one-to-one"
    : fromUnique
      ? "one-to-many"
      : toUnique
        ? "many-to-one"
        : "many-to-many";
  const recommendation = relationshipCandidateRecommendation(semanticKey, from, to, transitivePath);
  const confidence = relationshipCandidateConfidence(
    semanticKey,
    recommendation,
    suggestedCardinality,
    intersectingValues.length,
    Math.max(fromDistinctCoverage, toDistinctCoverage),
    Math.max(fromUniqueness, toUniqueness),
    from.valuesTruncated || to.valuesTruncated
  );
  const reasons = [
    `${intersectingValues.length} distinct values overlap.`,
    `${formatPercent(Math.max(fromDistinctCoverage, toDistinctCoverage))} containment coverage.`,
    `${formatPercent(Math.max(fromUniqueness, toUniqueness))} maximum endpoint uniqueness.`
  ];
  if (GENERIC_RELATIONSHIP_KEYS.has(semanticKey)) reasons.push("The shared key is generic and requires domain review.");
  if (recommendation === "shared_dimension") reasons.push("The shared value is a reusable dimension; prefer a dimension object over pairwise mesh links.");
  if (recommendation === "review_only") reasons.push("The matched field is technical, descriptive, spatial, measure-like, or already connected by a short ontology path.");
  if (transitivePath) reasons.push("The endpoint object types are already connected within two ontology hops.");
  if (from.valuesTruncated || to.valuesTruncated) reasons.push("At least one distinct-value set reached the configured cap.");
  return {
    candidateId: `candidate:${from.objectTypeId}.${from.propertyId}->${to.objectTypeId}.${to.propertyId}`,
    semanticKey,
    from: relationshipCandidateEndpoint(from, fromUniqueness),
    to: relationshipCandidateEndpoint(to, toUniqueness),
    suggestedCardinality,
    recommendation,
    confidence,
    evidence: {
      intersectingDistinctValues: intersectingValues.length,
      fromDistinctCoverage,
      toDistinctCoverage,
      fromMatchedRows,
      toMatchedRows,
      valuesTruncated: from.valuesTruncated || to.valuesTruncated,
      reasons
    }
  };
}

function relationshipCandidateEndpoint(accumulator: PropertyAccumulator, uniquenessRatio: number) {
  return {
    objectTypeId: accumulator.objectTypeId,
    propertyId: accumulator.propertyId,
    sourceField: accumulator.sourceField,
    populatedRows: accumulator.populatedRows,
    distinctValues: accumulator.values.size,
    uniquenessRatio
  };
}

function orderRelationshipEndpoints(left: PropertyAccumulator, right: PropertyAccumulator) {
  const leftUniqueness = ratio(left.values.size, left.populatedRows);
  const rightUniqueness = ratio(right.values.size, right.populatedRows);
  if (leftUniqueness >= 0.98 && rightUniqueness < 0.98) return { from: left, to: right };
  if (rightUniqueness >= 0.98 && leftUniqueness < 0.98) return { from: right, to: left };
  return `${left.objectTypeId}.${left.propertyId}`.localeCompare(`${right.objectTypeId}.${right.propertyId}`) <= 0
    ? { from: left, to: right }
    : { from: right, to: left };
}

function relationshipCandidateConfidence(
  semanticKey: string,
  recommendation: OntologyRelationshipCandidate["recommendation"],
  cardinality: OntologyRelationshipCandidate["suggestedCardinality"],
  intersectingValues: number,
  containmentCoverage: number,
  maximumUniqueness: number,
  truncated: boolean
): OntologyRelationshipCandidateConfidence {
  const tokens = semanticKey.split(" ");
  const identifierLike = tokens.some((token) => IDENTIFIER_TOKENS.has(token));
  const technicalOrContact = TECHNICAL_RELATIONSHIP_KEYS.has(semanticKey)
    || tokens.some((token) => CONTACT_KEY_TOKENS.has(token));
  if (recommendation !== "direct_link" || technicalOrContact || cardinality === "many-to-many") return "review";
  if (!truncated && !GENERIC_RELATIONSHIP_KEYS.has(semanticKey)
    && identifierLike && intersectingValues >= 2 && containmentCoverage >= 0.8 && maximumUniqueness >= 0.98) return "high";
  if (!truncated && !GENERIC_RELATIONSHIP_KEYS.has(semanticKey) && !TECHNICAL_RELATIONSHIP_KEYS.has(semanticKey)
    && intersectingValues >= 2 && containmentCoverage >= 0.5 && maximumUniqueness >= 0.5) return "medium";
  return "review";
}

export function normalizeRelationshipSemanticKey(value: string): string {
  return value
    .replace(/([a-z\d])([A-Z])/g, "$1 $2")
    .normalize("NFKC")
    .toLocaleLowerCase("en-US")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .split(/\s+/u)
    .filter((token) => token && token !== "the" && token !== "of")
    .map((token) => token === "no" || token === "num" || token === "nbr" ? "number" : token)
    .join(" ");
}

function relationshipDimensionSemanticKey(value: string): string {
  if (/^(?:year\s*)?\d{4}$/u.test(value)) return "";
  const tokens = value.split(" ");
  if (tokens.includes("academic") && tokens.includes("year")) return "academic year";
  if (tokens.includes("school") && tokens.includes("year")) return "school year";
  return tokens.find((token) => SHARED_DIMENSION_TOKENS.has(token)) ?? "";
}

function normalizeSourceFieldLookup(value: string): string {
  return value.normalize("NFKC").trim().toLocaleLowerCase("en-US");
}

function normalizeRelationshipValue(value: unknown): string | undefined {
  if (value === null || value === undefined || typeof value === "object") return undefined;
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : undefined;
  if (typeof value === "boolean") return value ? "true" : "false";
  const normalized = String(value).normalize("NFKC").trim().toLocaleLowerCase("en-US");
  if (!normalized) return undefined;
  const numeric = Number(normalized.replace(/,/g, ""));
  return Number.isFinite(numeric) ? String(numeric) : normalized.replace(/\s+/gu, " ");
}

function ratio(numerator: number, denominator: number): number {
  return denominator > 0 ? numerator / denominator : 0;
}

function formatPercent(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

function relationshipCandidateRank(candidate: OntologyRelationshipCandidate): number {
  const confidence = candidate.confidence === "high" ? 3 : candidate.confidence === "medium" ? 2 : 1;
  const recommendation = candidate.recommendation === "direct_link"
    ? 3
    : candidate.recommendation === "shared_dimension"
      ? 2
      : 1;
  return recommendation * 10_000_000 + confidence * 1_000_000
    + Math.round(Math.max(candidate.evidence.fromDistinctCoverage, candidate.evidence.toDistinctCoverage) * 10_000)
    + Math.min(candidate.evidence.intersectingDistinctValues, 9_999);
}

function boundedInteger(value: number | undefined, fallback: number, minimum: number, maximum: number): number {
  if (value === undefined) return fallback;
  if (!Number.isInteger(value) || value < minimum || value > maximum) {
    throw new Error(`Expected an integer between ${minimum} and ${maximum}.`);
  }
  return value;
}

export function relationshipEndpointPair(
  fromObjectTypeId: string,
  fromPropertyId: string,
  toObjectTypeId: string,
  toPropertyId: string
): string {
  return `${fromObjectTypeId}\u0000${fromPropertyId}\u0000${toObjectTypeId}\u0000${toPropertyId}`;
}

export function relationshipObjectTypePair(fromObjectTypeId: string, toObjectTypeId: string): string {
  return `${fromObjectTypeId}\u0000${toObjectTypeId}`;
}

function relationshipCandidateRecommendation(
  semanticKey: string,
  from: PropertyAccumulator,
  to: PropertyAccumulator,
  transitivePath: boolean
): OntologyRelationshipCandidate["recommendation"] {
  if (transitivePath) return "review_only";
  const semanticKeys = new Set([semanticKey, ...from.semanticKeys, ...to.semanticKeys]);
  if ([...semanticKeys].some(isSharedDimensionSemanticKey)) return "shared_dimension";
  if ([...semanticKeys].some(isNonRelationshipSemanticKey)) return "review_only";
  if (isAmbiguousNumberRelationship(semanticKey, from.objectTypeId, to.objectTypeId)) return "review_only";
  return "direct_link";
}

function isSharedDimensionSemanticKey(value: string): boolean {
  return SHARED_DIMENSION_KEYS.has(value)
    || value.split(" ").some((token) => SHARED_DIMENSION_TOKENS.has(token));
}

function isAmbiguousNumberRelationship(
  semanticKey: string,
  fromObjectTypeId: string,
  toObjectTypeId: string
): boolean {
  const tokens = semanticKey.split(" ");
  if (tokens.at(-1) !== "number") return false;
  const domainTokens = tokens.slice(0, -1).filter((token) => token.length > 2);
  if (!domainTokens.length) return true;
  const fromTokens = new Set(normalizeRelationshipSemanticKey(fromObjectTypeId).split(" "));
  const toTokens = new Set(normalizeRelationshipSemanticKey(toObjectTypeId).split(" "));
  return !domainTokens.some((token) => fromTokens.has(token) && toTokens.has(token));
}

function isNonRelationshipSemanticKey(value: string): boolean {
  if (TECHNICAL_RELATIONSHIP_KEYS.has(value) || /^\d{4}$/u.test(value) || /^year\s?\d{4}$/u.test(value)) return true;
  const tokens = value.split(" ");
  return tokens.some((token) => CONTACT_KEY_TOKENS.has(token) || NON_RELATIONSHIP_KEY_TOKENS.has(token));
}

function relationshipPathExistsWithinTwoHops(
  fromObjectTypeId: string,
  toObjectTypeId: string,
  pairs: ReadonlySet<string>
): boolean {
  if (pairs.has(relationshipObjectTypePair(fromObjectTypeId, toObjectTypeId))
    || pairs.has(relationshipObjectTypePair(toObjectTypeId, fromObjectTypeId))) return true;
  const neighbors = new Map<string, Set<string>>();
  for (const pair of pairs) {
    const [from, to] = pair.split("\u0000");
    if (!from || !to) continue;
    const fromNeighbors = neighbors.get(from) ?? new Set<string>();
    fromNeighbors.add(to);
    neighbors.set(from, fromNeighbors);
    const toNeighbors = neighbors.get(to) ?? new Set<string>();
    toNeighbors.add(from);
    neighbors.set(to, toNeighbors);
  }
  return [...(neighbors.get(fromObjectTypeId) ?? [])].some((intermediate) =>
    neighbors.get(intermediate)?.has(toObjectTypeId) === true
  );
}
