import type {
  PlatformObjectProviderLineage,
  PlatformObjectProviderMetadata,
  PlatformObjectProviderMode,
  PlatformObjectProviderRegistryResponse,
  PlatformObjectRecord,
  PlatformObjectSpatialProjection,
  PlatformObjectTimeSeriesProjection,
  PlatformObjectSourceReference
} from "#shared/objects";

export type {
  PlatformObjectProviderLineage,
  PlatformObjectProviderMetadata,
  PlatformObjectProviderMode,
  PlatformObjectProviderRegistryResponse
} from "#shared/objects";

type RelationshipKeyMatching = "exact" | "case_insensitive";

export interface PlatformObjectProviderLinkContext {
  recordsByObjectType: ReadonlyMap<string, PlatformObjectRecord[]>;
  rowsByProvider<TRow extends object = object>(providerId: string): TRow[];
  recordIdByField(objectTypeId: string, field: string, value: unknown, relationshipScope?: string): string | undefined;
  recordIdsByField(objectTypeId: string, field: string, value: unknown, relationshipScope?: string, matching?: RelationshipKeyMatching): string[];
}

export interface PlatformObjectProviderLinkResolver<TRow extends object = object> {
  linkTypeId: string;
  targetObjectTypeId?: string;
  resolve(row: TRow, context: PlatformObjectProviderLinkContext): string[];
}

export interface PlatformObjectProviderDefinition<TRow extends object = object> {
  id: string;
  objectTypeId: string;
  dataSourceId: string;
  mode: PlatformObjectProviderMode;
  primaryKey: string;
  displayField: string;
  fallbackIdPrefix?: string;
  lineage?: PlatformObjectProviderLineage;
  objectId?: (row: TRow, index: number) => string;
  displayName?: (row: TRow, index: number) => string | undefined;
  spatial?: PlatformObjectSpatialProjection;
  timeSeries?: (row: TRow, index: number) => PlatformObjectTimeSeriesProjection | undefined;
  sourceRecordId?: (row: TRow, index: number) => string;
  /**
   * Isolates semantic link resolution without coupling the generic provider
   * runtime to a particular tenancy model. Dataset-backed providers use a
   * project-scoped value so equal business keys in different projects never
   * produce cross-project links.
   */
  relationshipScope?: string;
  links?: PlatformObjectProviderLinkResolver<TRow>[];
}

export interface PlatformObjectProviderInput<TRow extends object = object> {
  provider: PlatformObjectProviderDefinition<TRow>;
  rows: TRow[];
}

export interface PlatformObjectMaterializationRequest {
  generatedAt: string;
  sourceSystem?: string;
  providers: Array<PlatformObjectProviderInput<any>>;
}

interface MaterializedProviderRecord<TRow extends object = object> {
  provider: PlatformObjectProviderDefinition<TRow>;
  row: TRow;
  record: PlatformObjectRecord;
}

export function materializePlatformObjectRecords(request: PlatformObjectMaterializationRequest): PlatformObjectRecord[] {
  const entries = request.providers.flatMap((input) =>
    input.rows.map((row, index) => materializeBaseRecord(input.provider, row, index, request.generatedAt, request.sourceSystem)));
  const linkContext = buildLinkContext(entries);

  for (const entry of entries) {
    const links = objectLinks(Object.fromEntries(
      (entry.provider.links ?? []).map((resolver) => [
        resolver.linkTypeId,
        resolver.resolve(entry.row, linkContext)
      ])
    ));
    if (links.links) {
      entry.record.links = links.links;
    }
  }

  return entries.map((entry) => entry.record);
}

export function platformObjectProviderMetadata(
  provider: PlatformObjectProviderDefinition<any>
): PlatformObjectProviderMetadata {
  return {
    id: provider.id,
    objectTypeId: provider.objectTypeId,
    dataSourceId: provider.dataSourceId,
    mode: provider.mode,
    primaryKey: provider.primaryKey,
    displayField: provider.displayField,
    ...(provider.fallbackIdPrefix ? { fallbackIdPrefix: provider.fallbackIdPrefix } : {}),
    ...(provider.lineage ? { lineage: normalizedProviderLineage(provider.lineage) } : {}),
    ...(hasSpatialProjection(provider.spatial) ? { spatial: provider.spatial } : {}),
    links: uniqueStrings((provider.links ?? []).map((link) => link.linkTypeId))
      .sort((left, right) => left.localeCompare(right))
      .map((linkTypeId) => {
        const targets = uniqueStrings((provider.links ?? []).filter(link => link.linkTypeId === linkTypeId)
          .flatMap(link => link.targetObjectTypeId ? [link.targetObjectTypeId] : []));
        if (targets.length > 1) throw new Error(`Provider ${provider.id} has conflicting target types for ${linkTypeId}`);
        return { linkTypeId, ...(targets[0] ? { targetObjectTypeId: targets[0] } : {}) };
      })
  };
}

export function platformObjectProviderRegistry(
  providers: Array<PlatformObjectProviderDefinition<any>>,
  generatedAt = new Date().toISOString()
): PlatformObjectProviderRegistryResponse {
  const metadata = providers
    .map((provider) => platformObjectProviderMetadata(provider))
    .sort((left, right) => left.id.localeCompare(right.id));
  return {
    ok: true,
    kind: "object_provider_registry",
    generatedAt,
    summary: {
      providers: metadata.length,
      objectTypes: new Set(metadata.map((provider) => provider.objectTypeId)).size,
      dataSources: new Set(metadata.map((provider) => provider.dataSourceId)).size,
      links: new Set(metadata.flatMap((provider) => provider.links.map((link) => link.linkTypeId))).size,
      modes: providerModeCounts(metadata)
    },
    providers: metadata
  };
}

export function emptyPlatformObjectProviderRegistry(
  generatedAt = new Date().toISOString()
): PlatformObjectProviderRegistryResponse {
  return platformObjectProviderRegistry([], generatedAt);
}

export function platformObjectRecordId(...values: Array<unknown>): string {
  const value = values.find((candidate) => String(candidate ?? "").trim());
  return String(value ?? "unknown");
}

function materializeBaseRecord<TRow extends object>(
  provider: PlatformObjectProviderDefinition<TRow>,
  row: TRow,
  index: number,
  updatedAt: string,
  sourceSystem?: string
): MaterializedProviderRecord<TRow> {
  const fallback = provider.fallbackIdPrefix ? `${provider.fallbackIdPrefix}-${index + 1}` : undefined;
  const objectId = provider.objectId?.(row, index) ??
    platformObjectRecordId(valueAtPath(row, provider.primaryKey), valueAtPath(row, provider.displayField), fallback);
  const displayName = provider.displayName?.(row, index) ?? stringValue(valueAtPath(row, provider.displayField));
  const timeSeries = provider.timeSeries?.(row, index);
  return {
    provider,
    row,
    record: {
      objectTypeId: provider.objectTypeId,
      objectId,
      displayName,
      properties: objectProperties(row),
      ...(hasSpatialProjection(provider.spatial) ? { spatial: provider.spatial } : {}),
      ...(timeSeries ? { timeSeries } : {}),
      source: platformObjectSource(
        sourceSystem,
        provider.id,
        provider.dataSourceId,
        provider.sourceRecordId?.(row, index) ?? objectId,
        provider.lineage
      ),
      updatedAt
    }
  };
}

function hasSpatialProjection(
  spatial: PlatformObjectSpatialProjection | undefined
): spatial is PlatformObjectSpatialProjection {
  return Boolean(
    spatial?.pointBindings.length
    || spatial?.trackBindings?.length
    || spatial?.shapeBindings?.length
    || spatial?.h3Bindings?.length
  );
}

function normalizedProviderLineage(lineage: PlatformObjectProviderLineage): PlatformObjectProviderLineage {
  return {
    ...(lineage.dataConnectionSourceId ? { dataConnectionSourceId: lineage.dataConnectionSourceId } : {}),
    ...(lineage.sourceInstanceId ? { sourceInstanceId: lineage.sourceInstanceId } : {}),
    ...(lineage.syncIds?.length ? { syncIds: uniqueStrings(lineage.syncIds).sort((left, right) => left.localeCompare(right)) } : {}),
    ...(lineage.latestSyncSnapshotId ? { latestSyncSnapshotId: lineage.latestSyncSnapshotId } : {}),
    ...(lineage.providerVersion ? { providerVersion: lineage.providerVersion } : {}),
    ...(lineage.pluginId ? { pluginId: lineage.pluginId } : {})
  };
}

function buildLinkContext(entries: MaterializedProviderRecord[]): PlatformObjectProviderLinkContext {
  const recordsByObjectType = new Map<string, PlatformObjectRecord[]>();
  const rowsByProviderId = new Map<string, object[]>();
  const entriesByObjectType = new Map<string, MaterializedProviderRecord[]>();
  const fieldIndexes = new Map<string, Map<string, string[]>>();

  for (const entry of entries) {
    const records = recordsByObjectType.get(entry.record.objectTypeId) ?? [];
    records.push(entry.record);
    recordsByObjectType.set(entry.record.objectTypeId, records);

    const rows = rowsByProviderId.get(entry.provider.id) ?? [];
    rows.push(entry.row);
    rowsByProviderId.set(entry.provider.id, rows);

    const typeEntries = entriesByObjectType.get(entry.record.objectTypeId) ?? [];
    typeEntries.push(entry);
    entriesByObjectType.set(entry.record.objectTypeId, typeEntries);
  }

  // Only build fields actually requested by relationship resolvers. Eagerly
  // indexing every property doubles scoped/unscoped indexes and degenerates to
  // quadratic deduplication for constant fields on million-row datasets.
  const lookup = (
    objectTypeId: string,
    field: string,
    value: unknown,
    relationshipScope?: string,
    matching: RelationshipKeyMatching = "case_insensitive"
  ): string[] => {
    const normalize = matching === "exact" ? objectRelationshipKey : caseInsensitiveRelationshipKey;
    const indexKey = `${relationshipScope ?? "*"}\u0000${objectTypeId}\u0000${field}\u0000${matching}`;
    let index = fieldIndexes.get(indexKey);
    if (!index) {
      const sets = new Map<string, Set<string>>();
      for (const entry of entriesByObjectType.get(objectTypeId) ?? []) {
        if (relationshipScope !== undefined && (!entry.provider.relationshipScope || entry.provider.relationshipScope !== relationshipScope)) continue;
        if (!Object.prototype.hasOwnProperty.call(entry.row, field)) continue;
        const key = normalize((entry.row as Record<string, unknown>)[field]);
        const ids = sets.get(key) ?? new Set<string>();
        ids.add(entry.record.objectId);
        sets.set(key, ids);
      }
      index = new Map([...sets].map(([key, ids]) => [key, [...ids]]));
      fieldIndexes.set(indexKey, index);
    }
    return index.get(normalize(value)) ?? [];
  };

  return {
    recordsByObjectType,
    rowsByProvider: <TRow extends object = object>(providerId: string) =>
      (rowsByProviderId.get(providerId) ?? []) as TRow[],
    recordIdByField: (objectTypeId, field, value, relationshipScope) =>
      lookup(objectTypeId, field, value, relationshipScope)[0],
    recordIdsByField: lookup
  };
}

function objectProperties(row: object): Record<string, unknown> {
  return { ...(row as Record<string, unknown>) };
}

function platformObjectSource(
  sourceSystem: string | undefined,
  providerId: string,
  dataSourceId: string,
  recordId: string,
  lineage?: PlatformObjectProviderLineage
): PlatformObjectSourceReference {
  const normalized = lineage ? normalizedProviderLineage(lineage) : {};
  return {
    sourceSystem,
    dataSourceId,
    recordId,
    providerId,
    ...normalized
  };
}

function objectLinks(links: Record<string, string[]>): { links?: Record<string, string[]> } {
  const filtered = Object.fromEntries(
    Object.entries(links)
      .map(([linkId, targets]) => [linkId, uniqueStrings(targets)] as const)
      .filter(([, targets]) => targets.length > 0)
  );
  return Object.keys(filtered).length ? { links: filtered } : {};
}

function uniqueStrings(values: string[]): string[] {
  return Array.from(new Set(values.filter(Boolean)));
}

function providerModeCounts(providers: PlatformObjectProviderMetadata[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const provider of providers) {
    counts[provider.mode] = (counts[provider.mode] ?? 0) + 1;
  }
  return counts;
}

function valueAtPath(row: object, path: string): unknown {
  return path.split(".").reduce<unknown>((current, segment) => {
    if (!current || typeof current !== "object") return undefined;
    return (current as Record<string, unknown>)[segment];
  }, row);
}

function stringValue(value: unknown): string | undefined {
  const text = String(value ?? "").trim();
  return text || undefined;
}

export function objectRelationshipKey(value: unknown): string {
  return String(value ?? "").trim();
}

function caseInsensitiveRelationshipKey(value: unknown): string {
  return objectRelationshipKey(value).toLowerCase();
}
