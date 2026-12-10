import type {
  PlatformApplicationAssetReference,
  PlatformApplicationDetail,
  PlatformApplicationOperationalRole,
  PlatformApplicationResponse,
  PlatformOperationalApplicationOntologyDefinition,
  PlatformOperationalApplicationOntologyProjection,
  PlatformOperationalApplicationSituationItem,
  PlatformOperationalApplicationSituationResponse,
  PlatformOperationalApplicationSituationSource
} from "#shared/applications";
import type {
  PlatformObjectRecord,
  PlatformObjectSetHistoryFrameResponse,
  PlatformSavedObjectSetResponse
} from "#shared/objects";
import type { OntologyRegistryResponse } from "#shared/ontology";
import { mapWithConcurrency } from "../../../core/limits/platform_concurrency.js";
import { buildOperationalSituationAwareness } from "#shared/applications";
import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import type {
  PlatformApplicationRegistryService,
  PlatformFoundryConfigService,
  PlatformObjectService,
  PlatformObjectSetAccessRequest,
  PlatformOntologyService
} from "../../../core/runtime/platform_runtime_services.js";
import {
  findOntologyObjectType,
  scopeOntologyRegistryForProject
} from "../../../ontology/registry/registry_route_model.js";
import {
  historicalOntologySourceForDefinition,
  historicalOntologySourceForObjectType,
  ontologyRegistryForScopeAt
} from "../../../ontology/storage/platform_ontology_history.js";
import type { PlatformProjectContextFilters } from "../../projects/access/project_context_filtering.js";
import { operationalApplicationProjectObjectAccess } from "./platform_operational_application_access.js";

export interface PlatformOperationalApplicationSituationOptions {
  currentApplicationResponse?: PlatformApplicationResponse;
  objects?: PlatformObjectService;
  ontology?: PlatformOntologyService;
  foundryConfig?: PlatformFoundryConfigService;
  persistence?: PlatformPersistenceService;
  objectSetAccess?: PlatformObjectSetAccessRequest;
  limitPerSource?: number;
  /** Internal readers can poll one declared binding without querying unrelated sources. */
  sourceBinding?: { objectSetId: string; bindingId?: string };
  objectIdsCursor?: string;
  focus?: PlatformOperationalApplicationSituationFocus;
  at?: string;
}

export interface PlatformOperationalApplicationSituationFocus {
  objectSetId?: string;
  objectTypeId: string;
  objectId: string;
}

function ontologyReferences(application: PlatformApplicationDetail): PlatformApplicationAssetReference[] {
  const seen = new Set<string>();
  const references = application.assetReferences.filter((reference) => {
    if (reference.kind !== "ontology_object_type" || seen.has(reference.id)) return false;
    seen.add(reference.id);
    return true;
  });
  for (const objectTypeId of application.references.ontologyObjectTypes) {
    if (seen.has(objectTypeId)) continue;
    references.push({
      kind: "ontology_object_type",
      id: objectTypeId,
      source: application.assetReferences[0]?.source ?? "workbench.published",
      sourceId: application.producerAppId
    });
    seen.add(objectTypeId);
  }
  return references;
}

function ontologyDefinitionRequired(application: PlatformApplicationDetail, objectTypeId: string): boolean {
  return application.dependencies.find((dependency) =>
    dependency.kind === "ontology_object_type" && dependency.id === objectTypeId
  )?.required !== false;
}

type HistoricalFrameCache = Map<string, Promise<PlatformObjectSetHistoryFrameResponse | null>>;
type CurrentSourceCache = Map<string, Promise<PlatformSavedObjectSetResponse | null>>;

const MAX_CONCURRENT_SOURCE_READS = 8;
const MAX_FOCUS_MEMBERSHIP_PAGES = 100;
const MAX_FOCUS_RELATIONSHIP_TARGETS = 20;

class SituationQueryError extends Error {
  readonly status = 400;
}

function nowIso(): string {
  return new Date().toISOString();
}

function localizedLabel(value: unknown, fallback: string): string {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const localized = (value as { default?: unknown }).default;
    if (typeof localized === "string" && localized.trim()) return localized.trim();
  }
  return fallback;
}

function boundedLimit(value: unknown): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Math.max(1, Math.min(Number.isFinite(parsed) ? Math.floor(parsed) : 25, 100));
}

function normalizedIso(value: string | undefined, name: string): string | undefined {
  if (!value) return undefined;
  const timestamp = new Date(value);
  if (Number.isNaN(timestamp.getTime())) throw new SituationQueryError(`${name} must be an ISO-8601 timestamp`);
  return timestamp.toISOString();
}

function sourceReferences(application: PlatformApplicationDetail): PlatformApplicationAssetReference[] {
  const seen = new Set<string>();
  return application.assetReferences.filter((reference) => {
    if (reference.kind !== "saved_object_set") return false;
    const key = `${reference.id}:${reference.bindingId ?? ""}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function sourceRequired(application: PlatformApplicationDetail, reference: PlatformApplicationAssetReference): boolean {
  return application.dependencies.find((dependency) =>
    dependency.kind === "saved_object_set" && dependency.id === reference.id
  )?.required !== false;
}

function sourceRole(reference: PlatformApplicationAssetReference): PlatformApplicationOperationalRole {
  return reference.operationalRole ?? "context";
}

function unavailableSource(
  application: PlatformApplicationDetail,
  reference: PlatformApplicationAssetReference,
  diagnostic: string
): PlatformOperationalApplicationSituationSource {
  return {
    objectSetId: reference.id,
    ...(reference.bindingId ? { bindingId: reference.bindingId } : {}),
    label: reference.label ?? reference.id,
    operationalRole: sourceRole(reference),
    required: sourceRequired(application, reference),
    status: "unavailable",
    total: 0,
    returned: 0,
    diagnostic,
    items: []
  };
}

function recordTitle(
  record: PlatformObjectRecord,
  ontology: OntologyRegistryResponse | undefined,
  projectId: string
): string {
  const objectType = ontology
    ? findOntologyObjectType(ontology, record.objectTypeId, { projectId })
    : undefined;
  const displayValue = objectType?.displayField ? record.properties[objectType.displayField] : undefined;
  if (typeof displayValue === "string" && displayValue.trim()) return displayValue.trim();
  if (typeof displayValue === "number" || typeof displayValue === "boolean" || typeof displayValue === "bigint") {
    return String(displayValue);
  }
  return record.displayName?.trim() || record.objectId;
}

function loadedSource(
  application: PlatformApplicationDetail,
  reference: PlatformApplicationAssetReference,
  response: PlatformSavedObjectSetResponse,
  ontology: OntologyRegistryResponse | undefined,
  projectId: string
): PlatformOperationalApplicationSituationSource {
  const operationalRole = sourceRole(reference);
  const objectTypeId = response.objectSet.objectTypeId ?? response.records[0]?.objectTypeId;
  const items: PlatformOperationalApplicationSituationItem[] = response.records.map((record) => ({
    objectSetId: reference.id,
    ...(reference.bindingId ? { bindingId: reference.bindingId } : {}),
    operationalRole,
    title: recordTitle(record, ontology, projectId),
    record
  }));
  return {
    objectSetId: reference.id,
    ...(reference.bindingId ? { bindingId: reference.bindingId } : {}),
    label: reference.label ?? response.objectSet.name ?? reference.id,
    operationalRole,
    ...(objectTypeId ? { objectTypeId } : {}),
    required: sourceRequired(application, reference),
    status: "available",
    total: response.objectSet.total,
    ...(response.objectSet.objectIdsTotalMode ? { totalMode: response.objectSet.objectIdsTotalMode } : {}),
    returned: items.length,
    membershipVersion: response.objectSet.membershipVersion,
    page: { limit: boundedLimit(response.objectSet.objectIdsLimit ?? items.length), nextCursor: response.objectSet.nextObjectIdsCursor ?? null },
    pagingStatus: !response.objectSet.nextObjectIdsCursor && (response.objectSet.objectIdsHasMore
      ?? (response.objectSet.objectIdsTotalMode === "lower_bound" || response.objectSet.total > items.length)) ? "unavailable" : "available",
    items
  };
}

function loadedHistoricalSource(
  application: PlatformApplicationDetail,
  reference: PlatformApplicationAssetReference,
  response: PlatformObjectSetHistoryFrameResponse,
  ontology: OntologyRegistryResponse | undefined,
  projectId: string
): PlatformOperationalApplicationSituationSource {
  const operationalRole = sourceRole(reference);
  const presentMembers = response.items.filter((member) => member.state === "present" && member.record);
  const items: PlatformOperationalApplicationSituationItem[] = presentMembers.map((member) => {
    const record = member.record!;
    return {
      objectSetId: reference.id,
      ...(reference.bindingId ? { bindingId: reference.bindingId } : {}),
      operationalRole,
      title: recordTitle(record, ontology, projectId),
      record
    };
  });
  const absent = response.items.filter((member) => member.state === "absent").length;
  const unknown = response.items.filter((member) => member.state === "unknown").length;
  const diagnostic = response.coverage === "available" && !response.diagnostics.length
    ? undefined
    : response.diagnostics.join(" ") || `Historical coverage is ${response.coverage}.`;
  return {
    objectSetId: reference.id,
    ...(reference.bindingId ? { bindingId: reference.bindingId } : {}),
    label: reference.label ?? reference.id,
    operationalRole,
    ...(response.objectTypeId ? { objectTypeId: response.objectTypeId } : {}),
    required: sourceRequired(application, reference),
    status: "available",
    total: response.membership.total,
    returned: items.length,
    membershipVersion: response.membership.version,
    history: {
      requestedAt: response.query.at,
      coverage: response.coverage,
      ...(response.snapshot ? { snapshot: response.snapshot } : {}),
      membershipVersion: response.membership.version,
      loadedMembers: response.items.length,
      totalMembers: response.membership.total,
      present: presentMembers.length,
      absent,
      unknown,
      page: response.page
    },
    ...(diagnostic ? { diagnostic } : {}),
    items
  };
}

async function projectOntology(
  ontology: PlatformOntologyService | undefined,
  filters: PlatformProjectContextFilters & { projectId: string }
): Promise<OntologyRegistryResponse | undefined> {
  if (!ontology) return undefined;
  const registry = scopeOntologyRegistryForProject(
    ontology.registry({ projectId: filters.projectId, scope: "project" }),
    filters.projectId
  );
  return registry.ok ? registry : undefined;
}

async function ontologyForProjectAccess(
  ontology: OntologyRegistryResponse | undefined,
  _filters: PlatformProjectContextFilters & { projectId: string },
  _options: PlatformOperationalApplicationSituationOptions
): Promise<OntologyRegistryResponse | undefined> {
  return ontology;
}

async function applicationOntologyProjection(
  application: PlatformApplicationDetail,
  filters: PlatformProjectContextFilters & { projectId: string },
  options: PlatformOperationalApplicationSituationOptions,
  requestedAt: string | undefined
): Promise<{ registry?: OntologyRegistryResponse; projection: PlatformOperationalApplicationOntologyProjection }> {
  const references = ontologyReferences(application);
  if (requestedAt && !references.length) {
    return {
      registry: undefined,
      projection: {
        mode: "historical",
        coverage: "available",
        requestedAt,
        source: "unavailable",
        definitions: [],
        links: [],
        queryPatterns: [],
        diagnostics: []
      }
    };
  }
  if (!requestedAt) {
    const registry = await ontologyForProjectAccess(
      await projectOntology(options.ontology, filters).catch(() => undefined),
      filters,
      options
    ).catch(() => undefined);
    const definitions = references.map((reference): PlatformOperationalApplicationOntologyDefinition => {
      const definition = registry
        ? findOntologyObjectType(registry, reference.id, { projectId: filters.projectId })
        : undefined;
      return definition
        ? {
            objectTypeId: reference.id,
            label: reference.label ?? localizedLabel(definition.label, definition.id),
            required: ontologyDefinitionRequired(application, reference.id),
            status: "available",
            definition
          }
        : {
            objectTypeId: reference.id,
            label: reference.label ?? reference.id,
            required: ontologyDefinitionRequired(application, reference.id),
            status: "unavailable",
            diagnostic: `Ontology object type '${reference.id}' is not available to the current principal in project '${filters.projectId}'.`
          };
    });
    const unavailable = definitions.filter((definition) => definition.status === "unavailable");
    const declaredIds = new Set(references.map((reference) => reference.id));
    const links = canonicalApplicationOntologyDefinitions(
      (registry?.links ?? []).filter((link) => declaredIds.has(link.from) && declaredIds.has(link.to))
    )
      .map((definition) => ({ definition }));
    const linkIds = new Set(links.map((link) => link.definition.id));
    const queryPatterns = canonicalApplicationOntologyDefinitions(
      (registry?.queryPatterns ?? []).filter((pattern) => pattern.startTypes.every((id) => declaredIds.has(id)) && pattern.traverses.every((id) => linkIds.has(id)))
    )
      .map((definition) => ({ definition }));
    return {
      registry,
      projection: {
        mode: "current",
        coverage: !references.length ? "available" : !registry ? "unavailable" : unavailable.length ? "partial" : "available",
        source: registry ? "current_registry" : "unavailable",
        ...(registry?.version ? { version: registry.version } : {}),
        definitions,
        links,
        queryPatterns,
        diagnostics: unavailable.map((definition) => definition.diagnostic!).filter(Boolean)
      }
    };
  }
  const access = operationalApplicationProjectObjectAccess(options.objectSetAccess, filters.projectId);
  const historical = await ontologyRegistryForScopeAt(
    options.foundryConfig,
    { projectId: filters.projectId, organizationId: access?.organizationId, spaceId: access?.spaceId },
    requestedAt
  );
  const registry = await ontologyForProjectAccess(historical.registry, filters, options).catch(() => undefined);
  const definitions = references.map((reference): PlatformOperationalApplicationOntologyDefinition => {
    const definition = registry
      ? findOntologyObjectType(registry, reference.id, { projectId: filters.projectId })
      : undefined;
    const source = definition ? historicalOntologySourceForObjectType(historical, definition) : undefined;
    if (!definition || !source) {
      return {
        objectTypeId: reference.id,
        label: reference.label ?? reference.id,
        required: ontologyDefinitionRequired(application, reference.id),
        status: "unavailable",
        temporal: {
          mode: "historical",
          requestedAt,
          coverage: "unavailable",
          source: "unavailable"
        },
        diagnostic: `No visible immutable publication snapshot for Ontology object type '${reference.id}' exists at or before ${requestedAt}; current definitions were not used.`
      };
    }
    return {
      objectTypeId: reference.id,
      label: reference.label ?? localizedLabel(definition.label, definition.id),
      required: ontologyDefinitionRequired(application, reference.id),
      status: "available",
      definition,
      temporal: {
        mode: "historical",
        requestedAt,
        coverage: "available",
        source: "foundry_config_published_draft",
        draftId: source.draftId,
        ...(source.recordId ? { recordId: source.recordId } : {}),
        publishedAt: source.publishedAt,
        ...(source.publishedVersion ? { publishedVersion: source.publishedVersion } : {})
      }
    };
  });
  const unavailable = definitions.filter((definition) => definition.status === "unavailable");
  const declaredIds = new Set(references.map((reference) => reference.id));
  const links = canonicalApplicationOntologyDefinitions(
    (registry?.links ?? []).filter((link) => declaredIds.has(link.from) && declaredIds.has(link.to))
  )
    .flatMap((definition) => {
      const source = historicalOntologySourceForDefinition(historical, "link", definition);
      return source ? [{
        definition,
        temporal: {
          mode: "historical" as const,
          requestedAt,
          coverage: "available" as const,
          source: "foundry_config_published_draft" as const,
          draftId: source.draftId,
          ...(source.recordId ? { recordId: source.recordId } : {}),
          publishedAt: source.publishedAt,
          ...(source.publishedVersion ? { publishedVersion: source.publishedVersion } : {})
        }
      }] : [];
    });
  const linkIds = new Set(links.map((link) => link.definition.id));
  const queryPatterns = canonicalApplicationOntologyDefinitions(
    (registry?.queryPatterns ?? []).filter((pattern) => pattern.startTypes.every((id) => declaredIds.has(id)) && pattern.traverses.every((id) => linkIds.has(id)))
  )
    .flatMap((definition) => {
      const source = historicalOntologySourceForDefinition(historical, "query_pattern", definition);
      return source ? [{
        definition,
        temporal: {
          mode: "historical" as const,
          requestedAt,
          coverage: "available" as const,
          source: "foundry_config_published_draft" as const,
          draftId: source.draftId,
          ...(source.recordId ? { recordId: source.recordId } : {}),
          publishedAt: source.publishedAt,
          ...(source.publishedVersion ? { publishedVersion: source.publishedVersion } : {})
        }
      }] : [];
    });
  const diagnostics = [
    ...historical.diagnostics,
    ...unavailable.map((definition) => definition.diagnostic!).filter(Boolean)
  ];
  const coverage = historical.coverage === "unavailable"
    ? "unavailable"
    : historical.coverage === "partial" || unavailable.length
      ? "partial"
      : "available";
  return {
    registry,
    projection: {
      mode: "historical",
      coverage,
      requestedAt,
      source: historical.coverage === "unavailable" ? "unavailable" : "foundry_config_published_draft",
      ...(registry?.version ? { version: registry.version } : {}),
      definitions,
      links,
      queryPatterns,
      diagnostics
    }
  };
}

/**
 * Application bindings address Ontology links and query patterns by stable id.
 * Published overlays can retain the same id through more than one resource
 * projection, so collapse those candidates before exposing the application
 * contract. The last candidate is the authoritative overlay result.
 */
function canonicalApplicationOntologyDefinitions<T extends { id: string }>(definitions: readonly T[]): T[] {
  return [...new Map(definitions.map((definition) => [definition.id, definition])).values()];
}

async function loadSource(
  application: PlatformApplicationDetail,
  reference: PlatformApplicationAssetReference,
  filters: PlatformProjectContextFilters & { projectId: string },
  options: PlatformOperationalApplicationSituationOptions,
  ontology: OntologyRegistryResponse | undefined,
  requestedAt: string | undefined,
  frameCache: HistoricalFrameCache,
  currentCache: CurrentSourceCache
): Promise<PlatformOperationalApplicationSituationSource> {
  if (requestedAt) {
    if (!options.objects?.historyFrame) {
      return unavailableSource(application, reference, "core.objects historical ObjectSet frame lookup is not installed.");
    }
    try {
      let pending = frameCache.get(reference.id);
      if (!pending) {
        pending = options.objects.historyFrame(
          reference.id,
          { at: requestedAt, limit: boundedLimit(options.limitPerSource) },
          operationalApplicationProjectObjectAccess(
            options.objectSetAccess,
            filters.projectId
          )
        );
        frameCache.set(reference.id, pending);
      }
      const frame = await pending;
      if (!frame || frame.objectSetId !== reference.id) {
        return unavailableSource(
          application,
          reference,
          `Saved ObjectSet '${reference.id}' has no readable historical frame in project '${filters.projectId}'.`
        );
      }
      return loadedHistoricalSource(application, reference, frame, ontology, filters.projectId);
    } catch (error) {
      return unavailableSource(
        application,
        reference,
        `Saved ObjectSet '${reference.id}' historical frame failed to load: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }
  if (!options.objects?.getSavedObjectSet) {
    return unavailableSource(application, reference, "core.objects saved ObjectSet lookup is not installed.");
  }
  try {
    let pending = currentCache.get(reference.id);
    if (!pending) {
      pending = options.objects.getSavedObjectSet(
        reference.id,
        operationalApplicationProjectObjectAccess(
          options.objectSetAccess,
          filters.projectId
        ),
        { objectIdsLimit: boundedLimit(options.limitPerSource), ...(options.sourceBinding && options.objectIdsCursor ? { objectIdsCursor: options.objectIdsCursor } : {}) }
      );
      currentCache.set(reference.id, pending);
    }
    const cachedResponse = await pending;
    const response = cachedResponse && options.focus && !requestedAt
      ? await includeCurrentSituationFocus(
          cachedResponse,
          reference.id,
          options.focus,
          options.objects,
          operationalApplicationProjectObjectAccess(
            options.objectSetAccess,
            filters.projectId
          )
        )
      : cachedResponse;
    if (!response) {
      return unavailableSource(
        application,
        reference,
        `Saved ObjectSet '${reference.id}' was not found in project '${filters.projectId}'.`
      );
    }
    if (response.access && !response.access.ok) {
      return unavailableSource(
        application,
        reference,
        response.access.reason ?? `Saved ObjectSet '${reference.id}' access was denied.`
      );
    }
    const recordProjectId = response.objectSet.projectId ?? response.objectSet.query.projectId;
    if (recordProjectId !== filters.projectId) {
      return unavailableSource(
        application,
        reference,
        `Saved ObjectSet '${reference.id}' is outside project '${filters.projectId}'.`
      );
    }
    return loadedSource(application, reference, response, ontology, filters.projectId);
  } catch (error) {
    return unavailableSource(
      application,
      reference,
      `Saved ObjectSet '${reference.id}' failed to load: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

export async function includeCurrentSituationFocus(
  initial: PlatformSavedObjectSetResponse,
  referenceObjectSetId: string,
  focus: PlatformOperationalApplicationSituationFocus,
  objects: PlatformObjectService,
  access?: PlatformObjectSetAccessRequest
): Promise<PlatformSavedObjectSetResponse> {
  if (focus.objectSetId && focus.objectSetId !== referenceObjectSetId) return initial;
  if (initial.objectSet.objectTypeId && initial.objectSet.objectTypeId !== focus.objectTypeId) return initial;
  if (initial.records.some((record) => record.objectTypeId === focus.objectTypeId && record.objectId === focus.objectId)) {
    return initial;
  }
  if (!objects.getSavedObjectSet) return initial;
  const membershipVersion = initial.objectSet.membershipVersion;
  const seenCursors = new Set<string>();
  let page = initial;
  for (let pageIndex = 0; pageIndex < MAX_FOCUS_MEMBERSHIP_PAGES; pageIndex += 1) {
    if (page.objectSet.membershipVersion !== membershipVersion) return initial;
    const memberPresent = page.objectSet.objectIds.includes(focus.objectId)
      || page.records.some((record) => record.objectTypeId === focus.objectTypeId && record.objectId === focus.objectId);
    if (memberPresent) {
      const record = page.records.find((candidate) => (
        candidate.objectTypeId === focus.objectTypeId
        && candidate.objectId === focus.objectId
      )) ?? await objects.get(focus.objectTypeId, focus.objectId, access, { scope: "project" });
      if (!record || record.objectTypeId !== focus.objectTypeId || record.objectId !== focus.objectId) return initial;
      return { ...initial, records: [...initial.records, record] };
    }
    const cursor = page.objectSet.nextObjectIdsCursor;
    if (!cursor || seenCursors.has(cursor)) return initial;
    seenCursors.add(cursor);
    const next = await objects.getSavedObjectSet(
      referenceObjectSetId,
      access,
      { objectIdsLimit: 100, objectIdsCursor: cursor }
    );
    if (!next) return initial;
    page = next;
  }
  return initial;
}

export function focusedCurrentSituationRelationshipTargets(
  sources: readonly PlatformOperationalApplicationSituationSource[],
  focus: PlatformOperationalApplicationSituationFocus,
  links: readonly { id: string; from: string; to: string }[]
): Array<PlatformOperationalApplicationSituationFocus & { sourceIndex: number }> {
  const focusedRecord = sources
    .flatMap((source) => source.items)
    .find((item) => item.record.objectTypeId === focus.objectTypeId && item.record.objectId === focus.objectId)
    ?.record;
  if (!focusedRecord) return [];
  const definitions = new Map(links.map((link) => [link.id, link]));
  const targets = new Map<string, PlatformOperationalApplicationSituationFocus & { sourceIndex: number }>();
  for (const [linkId, objectIds] of Object.entries(focusedRecord.links ?? {})) {
    const link = definitions.get(linkId);
    if (!link || link.from !== focusedRecord.objectTypeId) continue;
    for (const objectId of objectIds) {
      for (let sourceIndex = 0; sourceIndex < sources.length; sourceIndex += 1) {
        const source = sources[sourceIndex];
        if (!source || source.objectTypeId !== link.to) continue;
        const key = `${sourceIndex}\0${link.to}\0${objectId}`;
        targets.set(key, {
          sourceIndex,
          objectSetId: source.objectSetId,
          objectTypeId: link.to,
          objectId
        });
        if (targets.size >= MAX_FOCUS_RELATIONSHIP_TARGETS) return [...targets.values()];
      }
    }
  }
  return [...targets.values()];
}

export async function buildOperationalApplicationSituation(
  applications: PlatformApplicationRegistryService,
  applicationId: string,
  filters: PlatformProjectContextFilters & { projectId: string },
  options: PlatformOperationalApplicationSituationOptions = {}
): Promise<PlatformOperationalApplicationSituationResponse> {
  const startedAt = Date.now();
  const requestedAt = normalizedIso(options.at, "at");
  const applicationLookupStartedAt = Date.now();
  const preloadedResponse = !requestedAt
    && options.currentApplicationResponse?.app?.applicationId === applicationId
    ? options.currentApplicationResponse
    : undefined;
  const response = preloadedResponse
    ?? (requestedAt
      ? await applications.getAt(applicationId, requestedAt, filters)
      : await applications.get(applicationId, filters));
  const applicationLookupMs = Date.now() - applicationLookupStartedAt;
  const application = response.app;
  const references = application ? sourceReferences(application).filter(reference => !options.sourceBinding
    || reference.id === options.sourceBinding.objectSetId && reference.bindingId === options.sourceBinding.bindingId) : [];
  const ontologyProjectionStartedAt = Date.now();
  const ontologyResult = application
    ? await applicationOntologyProjection(application, filters, options, requestedAt)
    : {
        registry: undefined,
        projection: {
          mode: requestedAt ? "historical" as const : "current" as const,
          coverage: "unavailable" as const,
          ...(requestedAt ? { requestedAt } : {}),
          source: "unavailable" as const,
          definitions: [],
          links: [],
          queryPatterns: [],
          diagnostics: [`Operational application '${applicationId}' is unavailable; Ontology definitions cannot be resolved.`]
        }
      };
  const ontologyProjectionMs = Date.now() - ontologyProjectionStartedAt;
  const ontology = ontologyResult.registry;
  const frameCache: HistoricalFrameCache = new Map();
  const currentCache: CurrentSourceCache = new Map();
  const sourceLoadStartedAt = Date.now();
  let sources = application
    ? await mapWithConcurrency(references, MAX_CONCURRENT_SOURCE_READS, (reference) =>
        loadSource(application, reference, filters, options, ontology, requestedAt, frameCache, currentCache)
      )
    : [];
  if (application && options.focus && options.objects && !requestedAt) {
    const relationshipTargets = focusedCurrentSituationRelationshipTargets(
      sources,
      options.focus,
      (ontology?.links ?? []).map((link) => ({ id: link.id, from: link.from, to: link.to }))
    );
    if (relationshipTargets.length) {
      const responses = new Map<number, PlatformSavedObjectSetResponse>();
      for (const target of relationshipTargets) {
        const reference = references[target.sourceIndex];
        if (!reference) continue;
        const initial = responses.get(target.sourceIndex) ?? await currentCache.get(reference.id);
        if (!initial) continue;
        responses.set(target.sourceIndex, await includeCurrentSituationFocus(
          initial,
          reference.id,
          target,
          options.objects,
          operationalApplicationProjectObjectAccess(
            options.objectSetAccess,
            filters.projectId
          )
        ));
      }
      sources = sources.map((source, sourceIndex) => {
        const response = responses.get(sourceIndex);
        const reference = references[sourceIndex];
        return response && reference
          ? loadedSource(application, reference, response, ontology, filters.projectId)
          : source;
      });
    }
  }
  const sourceLoadMs = Date.now() - sourceLoadStartedAt;
  const unavailable = sources.filter((source) => source.status === "unavailable");
  const requiredUnavailable = unavailable.filter((source) => source.required);
  const diagnostics = [...response.provenance.diagnostics];
  if (!application) diagnostics.push(`Operational application '${applicationId}' was not found in project '${filters.projectId}'.`);
  for (const source of unavailable) {
    diagnostics.push(`${source.label}: ${source.diagnostic ?? "source unavailable"}`);
  }
  const objectProjectionCoverage = !application
    ? "unavailable" as const
    : !requestedAt || !sources.length || sources.every((source) => source.status === "available" && source.history?.coverage === "available")
      ? "available" as const
      : sources.every((source) => source.status === "unavailable" || source.history?.coverage === "unavailable")
        ? "unavailable" as const
        : "partial" as const;
  const projectionCoverage = objectProjectionCoverage === "unavailable" || ontologyResult.projection.coverage === "unavailable"
    ? "unavailable" as const
    : objectProjectionCoverage === "partial" || ontologyResult.projection.coverage === "partial"
      ? "partial" as const
      : "available" as const;
  const projectionDiagnostics = requestedAt
    ? Array.from(new Set([
        ...(response.temporal?.diagnostics ?? []),
        ...sources.flatMap((source) => source.diagnostic ? [`${source.label}: ${source.diagnostic}`] : []),
        ...ontologyResult.projection.diagnostics
      ]))
    : [];
  for (const diagnostic of projectionDiagnostics) {
    if (!diagnostics.includes(diagnostic)) diagnostics.push(diagnostic);
  }
  const state = !application || application.status !== "published" || requiredUnavailable.length > 0
    ? "blocked"
    : unavailable.length > 0 || projectionCoverage !== "available"
      ? "degraded"
      : "ready";
  return {
    ok: true,
    kind: "platform_operational_application_situation",
    awareness: buildOperationalSituationAwareness({ projectId: filters.projectId, applicationId, historical: !!requestedAt, projectionCoverage }, sources),
    generatedAt: nowIso(),
    applicationId,
    applicationVersion: application?.version ?? null,
    scope: {
      projectId: filters.projectId,
      ...(filters.resourceId ? { resourceId: filters.resourceId } : {}),
      ...(filters.resourceType ? { resourceType: filters.resourceType } : {})
    },
    projection: {
      mode: requestedAt ? "historical" : "current",
      source: requestedAt ? "object_index_snapshots" : "saved_object_set_current",
      coverage: projectionCoverage,
      ...(requestedAt ? { requestedAt } : {}),
      ontology: requestedAt
        ? ontologyResult.projection.source === "unavailable" ? "unavailable" : "historical"
        : ontologyResult.projection.source === "unavailable" ? "unavailable" : "current",
      diagnostics: projectionDiagnostics
    },
    ontology: ontologyResult.projection,
    state,
    summary: {
      sources: sources.length,
      available: sources.length - unavailable.length,
      unavailable: unavailable.length,
      total: sources.reduce((sum, source) => sum + source.total, 0),
      returned: sources.reduce((sum, source) => sum + source.returned, 0)
    },
    performance: {
      totalMs: Date.now() - startedAt,
      applicationLookupMs,
      ontologyProjectionMs,
      sourceLoadMs,
      sourceReferences: references.length,
      uniqueSourceReads: requestedAt ? frameCache.size : currentCache.size,
      sourceCacheHits: Math.max(0, references.length - (requestedAt ? frameCache.size : currentCache.size)),
      maxConcurrentSourceReads: Math.min(MAX_CONCURRENT_SOURCE_READS, references.length),
      limitPerSource: boundedLimit(options.limitPerSource)
    },
    sources,
    diagnostics
  };
}
