import { createHash } from "node:crypto";
import type {
  PlatformOperationalApplicationSituationResponse,
  PlatformOperationalApplicationSituationScope,
  PlatformOperationalApplicationSituationScopeAnchor,
  PlatformOperationalApplicationSituationScopeEdge,
  PlatformOperationalApplicationSituationScopeObject,
  PlatformOperationalApplicationSituationScopePath,
  PlatformOperationalApplicationSituationScopePathStep,
  PlatformOperationalApplicationSituationScopePreviewResponse,
  PlatformOperationalApplicationSituationScopeRejectedAnchor,
  PlatformOperationalApplicationSituationScopeRejectionReason
} from "#shared/applications";
import type {
  PlatformApplicationRegistryService,
  PlatformFoundryConfigService,
  PlatformObjectService,
  PlatformObjectSetAccessRequest,
  PlatformOntologyService
} from "../../../core/runtime/platform_runtime_services.js";
import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import type { PlatformProjectContextFilters } from "../../projects/access/project_context_filtering.js";
import {
  buildOperationalApplicationSituation,
  type PlatformOperationalApplicationSituationOptions
} from "./platform_operational_application_situation.js";
import { operationalApplicationProjectObjectAccess } from "./platform_operational_application_access.js";

const MAX_SCOPE_ANCHORS = 50;
const MAX_SCOPE_OBJECTS = 200;
const MAX_SCOPE_VALUE_LENGTH = 1_000;
const SCOPE_TRAVERSAL_LIMIT = 100;
const MAX_EXECUTION_PROPERTIES_PER_OBJECT = 20;
const MAX_EXECUTION_PROPERTY_STRING_CHARS = 2_000;

export class OperationalApplicationSituationScopeError extends Error {
  readonly statusCode = 400;
}

export function parseOperationalApplicationSituationScope(
  value: unknown
): PlatformOperationalApplicationSituationScope {
  const input = strictRecord(value, "scope", ["schemaVersion", "anchors", "expansion"]);
  if (input.schemaVersion !== "platform.situation-scope/v2") {
    throw new OperationalApplicationSituationScopeError(
      "scope.schemaVersion must be 'platform.situation-scope/v2'."
    );
  }
  if (!Array.isArray(input.anchors) || input.anchors.length < 1 || input.anchors.length > MAX_SCOPE_ANCHORS) {
    throw new OperationalApplicationSituationScopeError(
      `scope.anchors must contain between 1 and ${MAX_SCOPE_ANCHORS} anchors.`
    );
  }
  const anchors = input.anchors.map((candidate, index) => parseAnchor(candidate, index));
  const seen = new Set<string>();
  for (const anchor of anchors) {
    const key = anchorKey(anchor);
    if (seen.has(key)) {
      throw new OperationalApplicationSituationScopeError(
        "scope.anchors must not contain duplicate object and provenance references."
      );
    }
    seen.add(key);
  }
  const expansion = strictRecord(input.expansion, "scope.expansion", ["mode", "maxDepth", "maxObjects"]);
  if (expansion.mode !== "application_declared_relationships") {
    throw new OperationalApplicationSituationScopeError(
      "scope.expansion.mode must be 'application_declared_relationships'."
    );
  }
  if (expansion.maxDepth !== 2) {
    throw new OperationalApplicationSituationScopeError("scope.expansion.maxDepth must be 2 in SituationScope v2.");
  }
  const maxObjects = finiteInteger(expansion.maxObjects);
  if (maxObjects < anchors.length || maxObjects > MAX_SCOPE_OBJECTS) {
    throw new OperationalApplicationSituationScopeError(
      `scope.expansion.maxObjects must be an integer between the anchor count and ${MAX_SCOPE_OBJECTS}.`
    );
  }
  return {
    schemaVersion: "platform.situation-scope/v2",
    anchors,
    expansion: {
      mode: "application_declared_relationships",
      maxDepth: 2,
      maxObjects
    }
  };
}

export function parseOperationalApplicationSituationScopePreviewRequest(
  value: unknown
): { scope: PlatformOperationalApplicationSituationScope } {
  const request = strictRecord(value, "request", ["scope", "focus"]);
  if (request.focus !== undefined && request.scope !== undefined) {
    throw new OperationalApplicationSituationScopeError("focus and scope are mutually exclusive.");
  }
  if (request.focus !== undefined) {
    throw new OperationalApplicationSituationScopeError(
      "The situation scope preview endpoint accepts scope only; use the legacy situation endpoint for focus."
    );
  }
  return { scope: parseOperationalApplicationSituationScope(request.scope) };
}

function parseAnchor(value: unknown, index: number): PlatformOperationalApplicationSituationScopeAnchor {
  const name = `scope.anchors[${index}]`;
  const anchor = strictRecord(value, name, ["objectTypeId", "objectId", "provenance"]);
  const provenance = strictRecord(
    anchor.provenance,
    `${name}.provenance`,
    ["kind", "objectSetId", "membershipVersion"]
  );
  if (provenance.kind !== "saved_object_set_member") {
    throw new OperationalApplicationSituationScopeError(
      `${name}.provenance.kind must be 'saved_object_set_member'.`
    );
  }
  return {
    objectTypeId: boundedString(anchor.objectTypeId, `${name}.objectTypeId`),
    objectId: boundedString(anchor.objectId, `${name}.objectId`),
    provenance: {
      kind: "saved_object_set_member",
      objectSetId: boundedString(provenance.objectSetId, `${name}.provenance.objectSetId`),
      membershipVersion: boundedString(
        provenance.membershipVersion,
        `${name}.provenance.membershipVersion`
      )
    }
  };
}

function strictRecord(value: unknown, name: string, allowedKeys: readonly string[]): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new OperationalApplicationSituationScopeError(`${name} must be an object.`);
  }
  const record = value as Record<string, unknown>;
  const unexpected = Object.keys(record).filter((key) => !allowedKeys.includes(key));
  if (unexpected.length) {
    throw new OperationalApplicationSituationScopeError(
      `${name} contains unsupported fields: ${unexpected.sort().join(", ")}.`
    );
  }
  return record;
}

function boundedString(value: unknown, name: string): string {
  const normalized = typeof value === "string" ? value.trim() : "";
  if (!normalized || normalized.length > MAX_SCOPE_VALUE_LENGTH) {
    throw new OperationalApplicationSituationScopeError(
      `${name} must be a non-empty string no longer than ${MAX_SCOPE_VALUE_LENGTH} characters.`
    );
  }
  return normalized;
}

function finiteInteger(value: unknown): number {
  return typeof value === "number" && Number.isInteger(value) ? value : Number.NaN;
}

export interface OperationalApplicationSituationScopePreviewOptions {
  ontology?: PlatformOntologyService;
  objects?: PlatformObjectService;
  foundryConfig?: PlatformFoundryConfigService;
  persistence?: PlatformPersistenceService;
  objectSetAccess?: PlatformObjectSetAccessRequest;
  loadSituation?: (
    focus?: PlatformOperationalApplicationSituationOptions["focus"]
  ) => Promise<PlatformOperationalApplicationSituationResponse>;
}

export async function previewOperationalApplicationSituationScope(
  applications: PlatformApplicationRegistryService,
  applicationId: string,
  filters: PlatformProjectContextFilters & { projectId: string },
  scope: PlatformOperationalApplicationSituationScope,
  options: OperationalApplicationSituationScopePreviewOptions = {}
): Promise<PlatformOperationalApplicationSituationScopePreviewResponse> {
  const loadSituation = options.loadSituation ?? ((focus) => buildOperationalApplicationSituation(
    applications,
    applicationId,
    filters,
    {
      ontology: options.ontology,
      objects: options.objects,
      foundryConfig: options.foundryConfig,
      persistence: options.persistence,
      objectSetAccess: options.objectSetAccess,
      limitPerSource: 25,
      ...(focus ? { focus } : {})
    }
  ));
  const base = await loadSituation();
  const diagnostics = [...base.diagnostics];
  const rejectedAnchors: PlatformOperationalApplicationSituationScopeRejectedAnchor[] = [];
  const acceptedAnchors: PlatformOperationalApplicationSituationScopePreviewResponse["resolvedScope"]["acceptedAnchors"] = [];
  const objects = new Map<string, PlatformOperationalApplicationSituationScopeObject>();
  const edges = new Map<string, PlatformOperationalApplicationSituationScopeEdge>();
  const declaredObjectTypes = new Set(
    base.ontology.definitions
      .filter((definition) => definition.status === "available")
      .map((definition) => definition.objectTypeId)
  );
  const declaredSources = new Map(base.sources.map((source) => [source.objectSetId, source]));
  const declaredSourcesByType = new Map<string, PlatformOperationalApplicationSituationResponse["sources"]>();
  for (const source of base.sources) {
    if (!source.objectTypeId) continue;
    const sources = declaredSourcesByType.get(source.objectTypeId) ?? [];
    sources.push(source);
    declaredSourcesByType.set(source.objectTypeId, sources);
  }
  const declaredLinks = new Map(base.ontology.links
    .map(({ definition }) => definition)
    .filter((definition) => declaredObjectTypes.has(definition.from) && declaredObjectTypes.has(definition.to))
    .map((definition) => [definition.id, definition]));
  let ignoredRelationships = 0;
  let traversalCalls = 0;
  let saturatedCalls = 0;
  let missingRecords = 0;
  let membershipUnproven = 0;
  let truncated = false;
  let traversalUnavailable = false;
  const frontier: TraversalNode[] = [];
  const visitedDepth = new Map<string, number>();

  if (
    base.applicationId !== applicationId
    || base.applicationVersion === null
    || base.state === "blocked"
    || base.ontology.source === "unavailable"
    || !base.ontology.version
  ) {
    for (const anchor of scope.anchors) {
      rejectedAnchors.push(rejected(anchor, "application_unavailable", "Published application or Ontology coverage is unavailable."));
    }
  } else {
    for (const anchor of scope.anchors) {
      if (!declaredObjectTypes.has(anchor.objectTypeId)) {
        rejectedAnchors.push(rejected(anchor, "object_type_not_declared", "Anchor object type is not declared by the published application."));
        continue;
      }
      const declaredSource = declaredSources.get(anchor.provenance.objectSetId);
      if (!declaredSource || declaredSource.objectTypeId !== anchor.objectTypeId) {
        rejectedAnchors.push(rejected(anchor, "object_set_not_declared", "Anchor provenance is not a matching Saved ObjectSet source declared by the published application."));
        continue;
      }
      if (declaredSource.status !== "available" || !declaredSource.membershipVersion) {
        rejectedAnchors.push(rejected(anchor, "source_unavailable", "Anchor Saved ObjectSet source is unavailable."));
        continue;
      }
      if (declaredSource.membershipVersion !== anchor.provenance.membershipVersion) {
        rejectedAnchors.push(rejected(anchor, "membership_drift", "Anchor membership version does not match the current governed source."));
        continue;
      }
      const focused = await loadSituation({
        objectTypeId: anchor.objectTypeId,
        objectId: anchor.objectId,
        objectSetId: anchor.provenance.objectSetId
      });
      if (
        focused.applicationId !== base.applicationId
        || focused.applicationVersion !== base.applicationVersion
      ) {
        rejectedAnchors.push(rejected(anchor, "application_drift", "Published application version changed while the scope was being resolved."));
        continue;
      }
      if (focused.ontology.version !== base.ontology.version) {
        rejectedAnchors.push(rejected(anchor, "ontology_drift", "Published Ontology version changed while the scope was being resolved."));
        continue;
      }
      const focusedSource = focused.sources.find((source) => (
        source.objectSetId === anchor.provenance.objectSetId
        && source.objectTypeId === anchor.objectTypeId
      ));
      if (
        !focusedSource
        || focusedSource.status !== "available"
        || focusedSource.membershipVersion !== declaredSource.membershipVersion
      ) {
        rejectedAnchors.push(rejected(anchor, "membership_drift", "Anchor source changed while the scope was being resolved."));
        continue;
      }
      const focusedItem = focusedSource.items.find((item) => (
        item.record.objectTypeId === anchor.objectTypeId
        && item.record.objectId === anchor.objectId
      ));
      if (!focusedItem) {
        rejectedAnchors.push(rejected(anchor, "membership_unproven", "Anchor membership could not be proven in the declared Saved ObjectSet."));
        continue;
      }
      acceptedAnchors.push({
        objectTypeId: anchor.objectTypeId,
        objectId: anchor.objectId,
        objectSetId: anchor.provenance.objectSetId,
        membershipVersion: focusedSource.membershipVersion
      });
      const path = rootPath(anchor);
      addScopeObject(objects, focusedItem.record, focusedSource, true, path);
      const visitedKey = traversalVisitKey(anchor, focusedItem.record.objectTypeId, focusedItem.record.objectId);
      if (!visitedDepth.has(visitedKey)) {
        visitedDepth.set(visitedKey, 0);
        frontier.push({ anchor, record: focusedItem.record, path });
      }
    }

    const objectAccess = operationalApplicationProjectObjectAccess(options.objectSetAccess, filters.projectId);
    if (frontier.length && (!options.objects || !objectAccess)) {
      traversalUnavailable = true;
    } else if (options.objects && objectAccess) {
      for (let cursor = 0; cursor < frontier.length; cursor += 1) {
        const current = frontier[cursor]!;
        if (current.path.depth >= scope.expansion.maxDepth) continue;
        const traversals = declaredTraversals(current.record.objectTypeId, declaredLinks.values());
        for (const traversal of traversals) {
          const remainingBudget = scope.expansion.maxObjects - objects.size;
          if (remainingBudget <= 0) {
            truncated = true;
            continue;
          }
          const requestLimit = Math.min(SCOPE_TRAVERSAL_LIMIT, remainingBudget + 1);
          const response = await options.objects.traverse({
            objectTypeId: current.record.objectTypeId,
            objectId: current.record.objectId,
            linkTypeId: traversal.link.id,
            direction: traversal.direction,
            limit: requestLimit,
            projectId: filters.projectId
          }, objectAccess);
          traversalCalls += 1;
          if (
            !response.source
            || response.source.objectTypeId !== current.record.objectTypeId
            || response.source.objectId !== current.record.objectId
          ) {
            ignoredRelationships += 1;
            continue;
          }
          const returnedCount = Math.max(response.records.length, response.objectIds.length);
          if (response.total > response.records.length || returnedCount >= requestLimit) {
            saturatedCalls += 1;
          }
          const responseRecordIds = new Set(response.records.map((record) => record.objectId));
          const missingInResponse = new Set([
            ...response.missingObjectIds,
            ...response.objectIds.filter((objectId) => !responseRecordIds.has(objectId))
          ]);
          missingRecords += missingInResponse.size;
          const expectedTypeId = traversal.direction === "outgoing" ? traversal.link.to : traversal.link.from;
          const candidates = [...response.records]
            .filter((record) => record.objectTypeId === expectedTypeId)
            .sort(compareRecords);
          ignoredRelationships += response.records.length - candidates.length;
          for (const candidate of candidates) {
            const candidateKey = objectKey(candidate.objectTypeId, candidate.objectId);
            if (!objects.has(candidateKey) && objects.size >= scope.expansion.maxObjects) {
              truncated = true;
              continue;
            }
            const proof = await proveTraversalRecordMembership({
              record: candidate,
              sources: declaredSourcesByType.get(candidate.objectTypeId) ?? [],
              base,
              loadSituation
            });
            if (!proof) {
              membershipUnproven += 1;
              continue;
            }
            const nextPath = appendPath(current.path, traversal, proof.record);
            addScopeObject(objects, proof.record, proof.source, false, nextPath);
            addScopeEdge(edges, traversal, current.record, proof.record, nextPath);
            const nextVisitedKey = traversalVisitKey(current.anchor, proof.record.objectTypeId, proof.record.objectId);
            const previousDepth = visitedDepth.get(nextVisitedKey);
            if (previousDepth === undefined || nextPath.depth < previousDepth) {
              visitedDepth.set(nextVisitedKey, nextPath.depth);
              frontier.push({ anchor: current.anchor, record: proof.record, path: nextPath });
            }
          }
        }
      }
    }
  }

  for (const rejection of rejectedAnchors) diagnostics.push(rejection.diagnostic);
  if (ignoredRelationships) diagnostics.push(`${ignoredRelationships} relationship target(s) were outside the published application scope or unavailable.`);
  if (traversalUnavailable) diagnostics.push("Governed object traversal is unavailable for this request.");
  if (saturatedCalls) diagnostics.push(`${saturatedCalls} relationship traversal read(s) reached their governed per-call limit; coverage may be incomplete.`);
  if (missingRecords) diagnostics.push(`${missingRecords} relationship target record(s) were unavailable to the current principal.`);
  if (membershipUnproven) diagnostics.push(`${membershipUnproven} relationship target record(s) lacked current membership in a declared Saved ObjectSet.`);
  if (truncated) diagnostics.push("Resolved objects were truncated by the governed scope limit.");
  const traversalComplete = !traversalUnavailable
    && saturatedCalls === 0
    && missingRecords === 0
    && membershipUnproven === 0
    && ignoredRelationships === 0
    && !truncated;
  const coverageState = !acceptedAnchors.length
    ? "blocked" as const
    : rejectedAnchors.length
      || ignoredRelationships
      || !traversalComplete
      || base.state !== "ready"
      ? "partial" as const
      : "ready" as const;
  const membershipVersions = base.sources.map((source) => ({
    objectSetId: source.objectSetId,
    ...(source.bindingId ? { bindingId: source.bindingId } : {}),
    ...(source.membershipVersion ? { membershipVersion: source.membershipVersion } : {}),
    status: source.status
  })).sort((left, right) => (
    left.objectSetId.localeCompare(right.objectSetId)
    || (left.bindingId ?? "").localeCompare(right.bindingId ?? "")
  ));
  const resolvedObjects = [...objects.values()].sort(compareScopeObjects);
  const resolvedEdges = [...edges.values()].sort(compareScopeEdges);
  const normalizedAccepted = [...acceptedAnchors].sort((left, right) => (
    objectKey(left.objectTypeId, left.objectId).localeCompare(objectKey(right.objectTypeId, right.objectId))
  ));
  const normalizedRejected = [...rejectedAnchors].sort((left, right) => (
    anchorKey(left.anchor).localeCompare(anchorKey(right.anchor))
  ));
  const ontologyVersion = base.ontology.version ?? "unavailable";
  const canonicalScope = {
    schemaVersion: scope.schemaVersion,
    anchors: [...scope.anchors].sort((left, right) => anchorKey(left).localeCompare(anchorKey(right))),
    expansion: {
      mode: scope.expansion.mode,
      maxDepth: scope.expansion.maxDepth,
      maxObjects: scope.expansion.maxObjects
    }
  };
  const scopeHash = deterministicHash({
    applicationId,
    applicationVersion: base.applicationVersion,
    ontologyVersion,
    scope: canonicalScope,
    acceptedAnchors: normalizedAccepted,
    rejectedAnchors: normalizedRejected,
      objects: resolvedObjects.map((object) => ({
        objectTypeId: object.objectTypeId,
        objectId: object.objectId,
        anchor: object.anchor,
        minimumDepth: object.minimumDepth,
        paths: object.paths,
        objectSetIds: object.objectSetIds,
      operationalRoles: object.operationalRoles
    })),
    edges: resolvedEdges,
    membershipVersions
  });
  const coverage = {
    state: coverageState,
    requestedAnchors: scope.anchors.length,
    acceptedAnchors: normalizedAccepted.length,
    rejectedAnchors: normalizedRejected.length,
    objects: resolvedObjects.length,
    edges: resolvedEdges.length,
    ignoredRelationships,
    unsupportedIncomingLinkTypes: 0,
    truncated,
    objectBudget: {
      limit: scope.expansion.maxObjects,
      distinctObjects: resolvedObjects.length,
      exhausted: truncated || resolvedObjects.length >= scope.expansion.maxObjects
    },
    traversal: {
      complete: traversalComplete,
      calls: traversalCalls,
      perCallLimit: SCOPE_TRAVERSAL_LIMIT,
      saturatedCalls,
      missingRecords,
      membershipUnproven
    }
  };
  const resolvedScopeBase: SituationScopeExecutionEvidenceSource["resolvedScope"] = {
    acceptedAnchors: normalizedAccepted,
    rejectedAnchors: normalizedRejected,
    objects: resolvedObjects,
    edges: resolvedEdges,
    membershipVersions,
    coverage,
    diagnostics: [...new Set(diagnostics)].sort(),
    scopeHash
  };
  const executionEvidenceDigest = buildOperationalSituationScopeExecutionEvidence({
    projectId: filters.projectId,
    applicationId,
    applicationVersion: base.applicationVersion,
    ontologyVersion,
    scope,
    resolvedScope: resolvedScopeBase
  }).evidenceDigest;
  return {
    ok: true,
    kind: "platform_operational_application_situation_scope_preview",
    generatedAt: new Date().toISOString(),
    applicationId,
    applicationVersion: base.applicationVersion,
    ontologyVersion,
    scope,
    resolvedScope: {
      ...resolvedScopeBase,
      executionEvidenceDigest
    },
    applicableActionTypeIds: []
  };
}

type SituationScopeExecutionEvidenceSource = {
  projectId: string;
  applicationId: string;
  applicationVersion: number | null;
  ontologyVersion: string;
  scope: PlatformOperationalApplicationSituationScope;
  resolvedScope: Omit<
    PlatformOperationalApplicationSituationScopePreviewResponse["resolvedScope"],
    "executionEvidenceDigest"
  >;
};

export function operationalSituationScopeExecutionEvidence(
  preview: PlatformOperationalApplicationSituationScopePreviewResponse,
  projectId: string
) {
  const { executionEvidenceDigest: _digest, ...resolvedScope } = preview.resolvedScope;
  return buildOperationalSituationScopeExecutionEvidence({
    projectId,
    applicationId: preview.applicationId,
    applicationVersion: preview.applicationVersion,
    ontologyVersion: preview.ontologyVersion,
    scope: preview.scope,
    resolvedScope
  });
}

function buildOperationalSituationScopeExecutionEvidence(source: SituationScopeExecutionEvidenceSource) {
  let propertiesIncluded = 0;
  let propertiesOmitted = 0;
  let propertyValuesTruncated = 0;
  const objects = [...source.resolvedScope.objects].sort(compareScopeObjects).map((object) => {
    const properties: Record<string, string | number | boolean | null> = {};
    const scalarEntries = Object.entries(object.record.properties)
      .sort(([left], [right]) => left.localeCompare(right))
      .filter(([, value]) => (
        value === null
        || typeof value === "string"
        || typeof value === "number"
        || typeof value === "boolean"
      ));
    propertiesOmitted += Object.keys(object.record.properties).length
      - Math.min(scalarEntries.length, MAX_EXECUTION_PROPERTIES_PER_OBJECT);
    for (const [key, value] of scalarEntries.slice(0, MAX_EXECUTION_PROPERTIES_PER_OBJECT)) {
      if (value === null || typeof value === "number" || typeof value === "boolean") {
        properties[key] = value;
        propertiesIncluded += 1;
      } else if (typeof value === "string") {
        const characters = Array.from(value);
        if (characters.length > MAX_EXECUTION_PROPERTY_STRING_CHARS) propertyValuesTruncated += 1;
        properties[key] = characters.slice(0, MAX_EXECUTION_PROPERTY_STRING_CHARS).join("");
        propertiesIncluded += 1;
      }
    }
    return {
      objectTypeId: object.objectTypeId,
      objectId: object.objectId,
      anchor: object.anchor,
      minimumDepth: object.minimumDepth,
      paths: object.paths,
      objectSetIds: object.objectSetIds,
      operationalRoles: object.operationalRoles,
      record: {
        objectTypeId: object.record.objectTypeId,
        objectId: object.record.objectId,
        displayName: object.record.displayName,
        updatedAt: object.record.updatedAt,
        properties
      }
    };
  });
  const projection = {
    objects: objects.length,
    edges: source.resolvedScope.edges.length,
    propertiesIncluded,
    propertiesOmitted,
    propertyValuesTruncated,
    truncated: propertiesOmitted > 0 || propertyValuesTruncated > 0
  };
  const evidence = {
    locks: {
      projectId: source.projectId,
      applicationId: source.applicationId,
      applicationVersion: source.applicationVersion,
      ontologyVersion: source.ontologyVersion,
      scopeHash: source.resolvedScope.scopeHash
    },
    scopeHash: source.resolvedScope.scopeHash,
    scope: {
      ...source.scope,
      anchors: [...source.scope.anchors].sort((left, right) => anchorKey(left).localeCompare(anchorKey(right)))
    },
    acceptedAnchors: [...source.resolvedScope.acceptedAnchors].sort((left, right) => (
      objectKey(left.objectTypeId, left.objectId).localeCompare(objectKey(right.objectTypeId, right.objectId))
      || left.objectSetId.localeCompare(right.objectSetId)
    )),
    objects,
    edges: [...source.resolvedScope.edges].sort(compareScopeEdges),
    membershipVersions: [...source.resolvedScope.membershipVersions].sort((left, right) => (
      left.objectSetId.localeCompare(right.objectSetId)
      || (left.bindingId ?? "").localeCompare(right.bindingId ?? "")
    )),
    coverage: source.resolvedScope.coverage,
    projection
  };
  return {
    evidence,
    evidenceDigest: deterministicHash(evidence),
    projection
  };
}

function rejected(
  anchor: PlatformOperationalApplicationSituationScopeAnchor,
  reason: PlatformOperationalApplicationSituationScopeRejectionReason,
  diagnostic: string
): PlatformOperationalApplicationSituationScopeRejectedAnchor {
  return { anchor, reason, diagnostic };
}

function addScopeObject(
  objects: Map<string, PlatformOperationalApplicationSituationScopeObject>,
  record: PlatformOperationalApplicationSituationScopeObject["record"],
  source: PlatformOperationalApplicationSituationResponse["sources"][number],
  anchor: boolean,
  path: PlatformOperationalApplicationSituationScopePath
) {
  const key = objectKey(record.objectTypeId, record.objectId);
  const current = objects.get(key);
  objects.set(key, {
    objectTypeId: record.objectTypeId,
    objectId: record.objectId,
    anchor: anchor || current?.anchor === true,
    minimumDepth: Math.min(current?.minimumDepth ?? path.depth, path.depth) as 0 | 1 | 2,
    paths: uniquePaths([...(current?.paths ?? []), path]),
    objectSetIds: [...new Set([...(current?.objectSetIds ?? []), source.objectSetId])].sort(),
    operationalRoles: [...new Set([...(current?.operationalRoles ?? []), source.operationalRole])].sort(),
    record: current?.record ?? record
  });
}

type DeclaredLink = {
  id: string;
  from: string;
  to: string;
};

type DeclaredTraversal = {
  link: DeclaredLink;
  direction: "outgoing" | "incoming";
};

type TraversalNode = {
  anchor: PlatformOperationalApplicationSituationScopeAnchor;
  record: PlatformOperationalApplicationSituationScopeObject["record"];
  path: PlatformOperationalApplicationSituationScopePath;
};

function declaredTraversals(objectTypeId: string, links: Iterable<DeclaredLink>): DeclaredTraversal[] {
  const traversals: DeclaredTraversal[] = [];
  for (const link of links) {
    if (link.from === objectTypeId) traversals.push({ link, direction: "outgoing" });
    if (link.to === objectTypeId) traversals.push({ link, direction: "incoming" });
  }
  return traversals.sort((left, right) => (
    left.link.id.localeCompare(right.link.id)
    || left.direction.localeCompare(right.direction)
  ));
}

async function proveTraversalRecordMembership(options: {
  record: PlatformOperationalApplicationSituationScopeObject["record"];
  sources: PlatformOperationalApplicationSituationResponse["sources"];
  base: PlatformOperationalApplicationSituationResponse;
  loadSituation: (
    focus?: PlatformOperationalApplicationSituationOptions["focus"]
  ) => Promise<PlatformOperationalApplicationSituationResponse>;
}): Promise<{
  source: PlatformOperationalApplicationSituationResponse["sources"][number];
  record: PlatformOperationalApplicationSituationScopeObject["record"];
} | undefined> {
  for (const source of [...options.sources].sort((left, right) => left.objectSetId.localeCompare(right.objectSetId))) {
    if (source.status !== "available" || !source.membershipVersion) continue;
    const focused = await options.loadSituation({
      objectTypeId: options.record.objectTypeId,
      objectId: options.record.objectId,
      objectSetId: source.objectSetId
    });
    if (
      focused.applicationId !== options.base.applicationId
      || focused.applicationVersion !== options.base.applicationVersion
      || focused.ontology.version !== options.base.ontology.version
    ) continue;
    const focusedSource = focused.sources.find((candidate) => (
      candidate.objectSetId === source.objectSetId
      && candidate.objectTypeId === options.record.objectTypeId
      && candidate.status === "available"
      && candidate.membershipVersion === source.membershipVersion
      && candidate.items.some((item) => (
        item.record.objectTypeId === options.record.objectTypeId
        && item.record.objectId === options.record.objectId
      ))
    ));
    const focusedItem = focusedSource?.items.find((item) => (
      item.record.objectTypeId === options.record.objectTypeId
      && item.record.objectId === options.record.objectId
    ));
    if (focusedSource && focusedItem) return { source: focusedSource, record: focusedItem.record };
  }
  return undefined;
}

function rootPath(
  anchor: PlatformOperationalApplicationSituationScopeAnchor
): PlatformOperationalApplicationSituationScopePath {
  return {
    anchorObjectTypeId: anchor.objectTypeId,
    anchorObjectId: anchor.objectId,
    depth: 0,
    steps: []
  };
}

function appendPath(
  path: PlatformOperationalApplicationSituationScopePath,
  traversal: DeclaredTraversal,
  target: PlatformOperationalApplicationSituationScopeObject["record"]
): PlatformOperationalApplicationSituationScopePath {
  const previous = path.steps.at(-1);
  const fromObjectTypeId = previous?.toObjectTypeId ?? path.anchorObjectTypeId;
  const fromObjectId = previous?.toObjectId ?? path.anchorObjectId;
  const step: PlatformOperationalApplicationSituationScopePathStep = {
    linkTypeId: traversal.link.id,
    direction: traversal.direction,
    fromObjectTypeId,
    fromObjectId,
    toObjectTypeId: target.objectTypeId,
    toObjectId: target.objectId
  };
  return {
    anchorObjectTypeId: path.anchorObjectTypeId,
    anchorObjectId: path.anchorObjectId,
    depth: (path.depth + 1) as 1 | 2,
    steps: [...path.steps, step]
  };
}

function addScopeEdge(
  edges: Map<string, PlatformOperationalApplicationSituationScopeEdge>,
  traversal: DeclaredTraversal,
  current: PlatformOperationalApplicationSituationScopeObject["record"],
  target: PlatformOperationalApplicationSituationScopeObject["record"],
  path: PlatformOperationalApplicationSituationScopePath
): void {
  const outgoing = traversal.direction === "outgoing";
  const edge: PlatformOperationalApplicationSituationScopeEdge = {
    linkTypeId: traversal.link.id,
    sourceObjectTypeId: outgoing ? current.objectTypeId : target.objectTypeId,
    sourceObjectId: outgoing ? current.objectId : target.objectId,
    targetObjectTypeId: outgoing ? target.objectTypeId : current.objectTypeId,
    targetObjectId: outgoing ? target.objectId : current.objectId,
    minimumDepth: path.depth as 1 | 2,
    traversalDirections: [traversal.direction],
    paths: [path]
  };
  const key = edgeKey(edge);
  const existing = edges.get(key);
  edges.set(key, existing
    ? {
        ...existing,
        minimumDepth: Math.min(existing.minimumDepth, edge.minimumDepth) as 1 | 2,
        traversalDirections: [...new Set([...existing.traversalDirections, traversal.direction])].sort(),
        paths: uniquePaths([...existing.paths, path])
      }
    : edge);
}

function uniquePaths(
  paths: PlatformOperationalApplicationSituationScopePath[]
): PlatformOperationalApplicationSituationScopePath[] {
  return [...new Map(paths.map((path) => [pathKey(path), path])).values()]
    .sort((left, right) => pathKey(left).localeCompare(pathKey(right)));
}

function pathKey(path: PlatformOperationalApplicationSituationScopePath): string {
  return JSON.stringify(path);
}

function traversalVisitKey(
  anchor: PlatformOperationalApplicationSituationScopeAnchor,
  objectTypeId: string,
  objectId: string
): string {
  return JSON.stringify([anchorKey(anchor), objectTypeId, objectId]);
}

function compareRecords(
  left: PlatformOperationalApplicationSituationScopeObject["record"],
  right: PlatformOperationalApplicationSituationScopeObject["record"]
): number {
  return objectKey(left.objectTypeId, left.objectId).localeCompare(objectKey(right.objectTypeId, right.objectId));
}

function anchorKey(anchor: PlatformOperationalApplicationSituationScopeAnchor): string {
  return JSON.stringify([
    anchor.objectTypeId,
    anchor.objectId,
    anchor.provenance.objectSetId,
    anchor.provenance.membershipVersion
  ]);
}

function objectKey(objectTypeId: string, objectId: string): string {
  return JSON.stringify([objectTypeId, objectId]);
}

function edgeKey(edge: PlatformOperationalApplicationSituationScopeEdge): string {
  return JSON.stringify([
    edge.linkTypeId,
    edge.sourceObjectTypeId,
    edge.sourceObjectId,
    edge.targetObjectTypeId,
    edge.targetObjectId
  ]);
}

function compareScopeObjects(
  left: PlatformOperationalApplicationSituationScopeObject,
  right: PlatformOperationalApplicationSituationScopeObject
): number {
  return objectKey(left.objectTypeId, left.objectId).localeCompare(objectKey(right.objectTypeId, right.objectId));
}

function compareScopeEdges(
  left: PlatformOperationalApplicationSituationScopeEdge,
  right: PlatformOperationalApplicationSituationScopeEdge
): number {
  return edgeKey(left).localeCompare(edgeKey(right));
}

function deterministicHash(value: unknown): string {
  return createHash("sha256").update(stableJson(value)).digest("hex");
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>)
      .filter(([, entry]) => entry !== undefined)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, entry]) => `${JSON.stringify(key)}:${stableJson(entry)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}
