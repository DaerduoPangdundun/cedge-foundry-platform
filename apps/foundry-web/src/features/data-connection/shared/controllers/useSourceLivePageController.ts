import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useDataConnectionScope } from "./useDataConnectionScope";
import type {
  DataConnectionConnectorObjectRef,
  DataConnectionSourcePreviewResponse,
  DataConnectionSourceSchemaResponse,
  DataConnectionSourceCredentialRecord
} from "#shared/data-connection";
import type { I18nApi } from "../../../../i18n";
import { mapWithConcurrency } from "../../../../shared/mapWithConcurrency";
import {
  matchesConnectionQuery,
  sourceExploreResources,
  sourceExploreRootLabel,
  type Source,
  type SourceDetailTab,
  type SourceExploreResource,
  type SourceExploreSyncContract,
  type Sync
} from "../../domain/dataConnectionModel";
import type { ActiveSourceDetailPanelData } from "../../domain/dataConnectionPreviewModel";
import { previewRequestModel } from "../../domain/dataConnectionPreviewModel";
import { dataConnectionText } from "../../i18n/dataConnectionI18n";
import {
  DATA_CONNECTION_SOURCE_RESOURCE_TYPE,
  discoverDataConnectionSourceObjects,
  loadDataConnectionProjectResources,
  loadDataConnectionSourceCredentials,
  loadDataConnectionConnectorObjectPreview,
  loadDataConnectionConnectorObjectSchema,
  rotateDataConnectionSourceCredential,
  saveDiscoveredDataConnectionSource
} from "../services/dataConnectionClient";

export const SOURCE_LIVE_BULK_SAVE_CONCURRENCY = 4;
export const SOURCE_LIVE_BULK_SYNC_CONCURRENCY = 4;

export function useSourceLivePageController({
  i18n,
  preview,
  projectId,
  source,
  sourceDetail,
  sourceDetailTab,
  onRunSync,
  onSavedSource
}: {
  i18n: I18nApi;
  preview: DataConnectionSourcePreviewResponse | null;
  projectId: string | null;
  source: Source;
  sourceDetail: ActiveSourceDetailPanelData;
  sourceDetailTab: SourceDetailTab;
  onRunSync?: (sync: Sync, options: { objectRefs: string[] }) => Promise<boolean>;
  onSavedSource?: () => void;
}) {
  const sourceTypeId = connectorSourceTypeIdForSource(source);
  const isCurrentSource = useDataConnectionScope(projectId, source.id, sourceTypeId);
  const activeSyncBatch = useRef<typeof isCurrentSource | null>(null);
  const sourceExploreBlocker = source.status === "blocked"
    ? dataConnectionText(i18n, source.health.summary ?? source.health.diagnostics[0] ?? i18n.t("dataConnection.sourceExplorerUnavailable"))
    : source.runtime === "postgres_client" && source.status !== "ready"
      ? dataConnectionText(i18n, source.health.summary ?? source.health.diagnostics[0] ?? i18n.t("dataConnection.sourceExplorerUnavailable"))
      : null;
  const [resourceFilter, setResourceFilter] = useState("");
  const [discoveredSources, setDiscoveredSources] = useState<DataConnectionConnectorObjectRef[]>([]);
  const [previewResourceId, setPreviewResourceId] = useState<string | null>(null);
  const [resourcePreviewSchema, setResourcePreviewSchema] = useState<DataConnectionSourceSchemaResponse | null>(null);
  const [resourcePreview, setResourcePreview] = useState<DataConnectionSourcePreviewResponse | null>(null);
  const [resourcePreviewLoading, setResourcePreviewLoading] = useState(false);
  const [resourcePreviewFailed, setResourcePreviewFailed] = useState(false);
  const [resourceDiscoveryLoading, setResourceDiscoveryLoading] = useState(Boolean(projectId && sourceTypeId && !sourceExploreBlocker));
  const [resourceDiscoveryFailed, setResourceDiscoveryFailed] = useState(false);
  const [selectedResourceIds, setSelectedResourceIds] = useState<Set<string>>(new Set());
  const [savingResourceIds, setSavingResourceIds] = useState<Set<string>>(new Set());
  const [savedResourceIds, setSavedResourceIds] = useState<Set<string>>(() => new Set(sourceTypeObjectRefs(sourceTypeId, source.objectRefs)));
  const [saveResourceFailedIds, setSaveResourceFailedIds] = useState<Set<string>>(new Set());
  const [lastSyncScopeResources, setLastSyncScopeResources] = useState<SourceExploreResource[]>([]);
  const [syncCreationRunning, setSyncCreationRunning] = useState(false);
  const [selectedSyncRunSummary, setSelectedSyncRunSummary] = useState<{
    blocked: number;
    completed: number;
  } | null>(null);
  const [selectedSyncRunFailed, setSelectedSyncRunFailed] = useState(false);
  const [syncPaneOpen, setSyncPaneOpen] = useState(false);
  const [sourceCredential, setSourceCredential] = useState<DataConnectionSourceCredentialRecord | null>(null);
  const [sourceCredentialLoading, setSourceCredentialLoading] = useState(false);
  const [sourceCredentialFailed, setSourceCredentialFailed] = useState(false);
  const [sourceCredentialValue, setSourceCredentialValue] = useState("");
  const [sourceCredentialValues, setSourceCredentialValues] = useState<Record<string, string>>({});
  const [sourceCredentialRotating, setSourceCredentialRotating] = useState(false);
  const [sourceCredentialRotateFailed, setSourceCredentialRotateFailed] = useState(false);
  const resources = useMemo(
    () => resourceDiscoveryLoading || resourceDiscoveryFailed
      ? []
      : sourceExploreResources(source, sourceDetail.syncs, preview, discoveredSources, i18n.locale, (count) => i18n.t("dataConnection.rowsCount", { count })),
    [discoveredSources, i18n, preview, resourceDiscoveryFailed, resourceDiscoveryLoading, source, sourceDetail.syncs]
  );
  const visibleResources = useMemo(
    () => resources.filter((resource) => matchesConnectionQuery(resourceFilter, resource.name, resource.path, resource.size, resource.lastUpdated)),
    [resourceFilter, resources]
  );
  const selectedResources = resources.filter((resource) => selectedResourceIds.has(resource.id));
  const previewResource = resources.find((resource) => resource.id === previewResourceId) ?? null;
  const syncPaneResources = selectedResources.length
    ? selectedResources
    : lastSyncScopeResources;
  const sourceRoot = sourceExploreRootLabel(source);
  const selectedSyncContracts = useMemo<SourceExploreSyncContract[]>(() => {
    const syncIds = uniqueSyncIds(syncPaneResources);
    return syncIds.map((syncId) => {
      const sync = sourceDetail.syncs.find((candidate) => candidate.id === syncId || candidate.connectorSyncId === syncId);
      return {
        id: syncId,
        name: dataConnectionText(i18n, sync?.name ?? syncId),
        target: dataConnectionText(i18n, sync?.target ?? "")
      };
    });
  }, [i18n, sourceDetail.syncs, syncPaneResources]);

  const reloadSourceCredential = useCallback(async () => {
    if (!projectId) {
      setSourceCredentialLoading(false);
      setSourceCredentialFailed(false);
      setSourceCredential(null);
      return;
    }
    setSourceCredentialLoading(true);
    setSourceCredentialFailed(false);
    try {
      const response = await loadDataConnectionSourceCredentials(projectId);
      if (!isCurrentSource()) return;
      setSourceCredential(response.credentials.find((credential) => credential.sourceId === source.id) ?? null);
    } catch {
      if (!isCurrentSource()) return;
      setSourceCredential(null);
      setSourceCredentialFailed(true);
    } finally {
      if (isCurrentSource()) setSourceCredentialLoading(false);
    }
  }, [projectId, source.id, isCurrentSource]);

  const previewExploreResource = useCallback((resource: SourceExploreResource) => {
    if (resource.objectRef) setPreviewResourceId(resource.id);
  }, []);

  const toggleResource = useCallback((resource: SourceExploreResource) => {
    if (resource.objectRef) setPreviewResourceId(resource.id);
    setSelectedResourceIds((current) => {
      const next = new Set(current);
      if (next.has(resource.id)) {
        next.delete(resource.id);
      } else {
        next.add(resource.id);
        setLastSyncScopeResources([]);
        setSyncCreationRunning(false);
        setSelectedSyncRunFailed(false);
        setSelectedSyncRunSummary(null);
        setSyncPaneOpen(true);
      }
      return next;
    });
  }, []);

  const runSelectedResourceSyncs = useCallback(() => {
    if (!syncPaneResources.length || !isCurrentSource() || activeSyncBatch.current === isCurrentSource) return;
    const sourceTypeId = connectorSourceTypeIdForSource(source);
    const syncIds = uniqueSyncIds(syncPaneResources);
    const scopedSyncs = syncIds.map((syncId) => ({
      objectRefs: syncPaneResources
        .filter((resource) => resource.syncId === syncId)
        .map((resource) => resource.objectRef)
        .filter((objectRef): objectRef is string => Boolean(objectRef)),
      sync: sourceDetail.syncs.find((candidate) => candidate.connectorSyncId === syncId || candidate.id === syncId)
        ?? discoveredSyncExecutionRef(syncId, source)
    }));
    const resourcesToSave = syncPaneResources.filter((resource) => !savedResourceIds.has(resource.id));
    if (!projectId || !syncIds.length || !sourceTypeId || !onRunSync) {
      setSelectedSyncRunFailed(true);
      return;
    }
    activeSyncBatch.current = isCurrentSource;
    setLastSyncScopeResources(syncPaneResources);
    setSelectedResourceIds(new Set());
    setSyncCreationRunning(true);
    setSelectedSyncRunFailed(false);
    setSelectedSyncRunSummary(null);
    void mapWithConcurrency(
      resourcesToSave,
      SOURCE_LIVE_BULK_SAVE_CONCURRENCY,
      async (resource) => {
        if (!isCurrentSource()) return false;
        try {
          const result = await saveDiscoveredDataConnectionSource({
            projectId,
            source: discoveredSourceForResource(resource, discoveredSources),
            sourceId: source.id,
            sourceTypeId
          });
          return result.ok;
        } catch {
          return false;
        }
      }
    )
      .then((saved) => {
        if (!isCurrentSource()) return null;
        // Preserve successes from a partial batch. Retry only the objects the
        // server did not accept and never start a sync with an incomplete set.
        setSavedResourceIds((current) => {
          const next = new Set(current);
          resourcesToSave.forEach(({ id }, index) => { if (saved[index]) next.add(id); });
          return next;
        });
        setSaveResourceFailedIds((current) => {
          const next = new Set(current);
          resourcesToSave.forEach(({ id }, index) => { if (saved[index]) next.delete(id); else next.add(id); });
          return next;
        });
        if (saved.some(accepted => !accepted)) {
          setSelectedSyncRunFailed(true);
          return null;
        }
        return mapWithConcurrency(
          scopedSyncs,
          SOURCE_LIVE_BULK_SYNC_CONCURRENCY,
          (item) => isCurrentSource() ? onRunSync(item.sync, { objectRefs: item.objectRefs }) : Promise.resolve(false)
        );
      })
      .then((results) => {
        if (!results || !isCurrentSource()) return;
        setSelectedSyncRunSummary({
          blocked: results.filter((completed) => !completed).length,
          completed: results.filter(Boolean).length
        });
      })
      .catch(() => {
        if (isCurrentSource()) setSelectedSyncRunFailed(true);
      })
      .finally(() => {
        if (activeSyncBatch.current === isCurrentSource) activeSyncBatch.current = null;
        if (!isCurrentSource()) return;
        setSyncCreationRunning(false);
      });
  }, [discoveredSources, isCurrentSource, onRunSync, projectId, savedResourceIds, source, sourceDetail.syncs, syncPaneResources]);

  const saveDiscoveredSource = useCallback((resource: SourceExploreResource) => {
    if (!isCurrentSource() || !projectId || !resource.objectRef) return;
    const sourceTypeId = connectorSourceTypeIdForSource(source);
    const discovered = discoveredSourceForResource(resource, discoveredSources);
    if (!sourceTypeId) return;
    setSavingResourceIds((current) => new Set(current).add(resource.id));
    setSaveResourceFailedIds((current) => {
      const next = new Set(current);
      next.delete(resource.id);
      return next;
    });
    void saveDiscoveredDataConnectionSource({
      projectId,
      source: discovered,
      sourceId: source.id,
      sourceTypeId
    })
      .then((result) => {
        if (!isCurrentSource()) return;
        if (!result.ok) {
          setSaveResourceFailedIds((current) => new Set(current).add(resource.id));
          return;
        }
        setSavedResourceIds((current) => new Set(current).add(resource.id));
        onSavedSource?.();
      })
      .catch(() => {
        if (!isCurrentSource()) return;
        setSaveResourceFailedIds((current) => new Set(current).add(resource.id));
      })
      .finally(() => {
        if (!isCurrentSource()) return;
        setSavingResourceIds((current) => {
          const next = new Set(current);
          next.delete(resource.id);
          return next;
        });
      });
  }, [discoveredSources, isCurrentSource, onSavedSource, projectId, source]);

  const closeSyncNotification = useCallback(() => {
    setSyncCreationRunning(false);
  }, []);

  const rotateSourceCredential = useCallback((values?: Record<string, string>) => {
    const value = sourceCredentialValue.trim();
    const structuredValues = values
      ? Object.fromEntries(Object.entries(values).map(([key, entry]) => [key, entry.trim()]))
      : undefined;
    if (!isCurrentSource() || !projectId || (!value && !Object.values(structuredValues ?? {}).some(Boolean)) || sourceCredentialRotating) return;
    setSourceCredentialRotating(true);
    setSourceCredentialRotateFailed(false);
    void rotateDataConnectionSourceCredential({
      projectId,
      sourceId: source.id,
      ...(structuredValues ? { values: structuredValues } : { value }),
      label: `${dataConnectionText(i18n, source.name)} credential`,
      rotationIntervalDays: sourceCredential?.rotation?.policy.intervalDays
    })
      .then((response) => {
        if (!isCurrentSource()) return;
        setSourceCredential(response.credential);
        setSourceCredentialValue("");
        setSourceCredentialValues({});
      })
      .catch(() => {
        if (isCurrentSource()) setSourceCredentialRotateFailed(true);
      })
      .finally(() => {
        if (isCurrentSource()) setSourceCredentialRotating(false);
      });
  }, [i18n, isCurrentSource, projectId, source.id, source.name, sourceCredential?.rotation?.policy.intervalDays, sourceCredentialRotating, sourceCredentialValue]);


  useEffect(() => {
    if (!projectId || !sourceTypeId || sourceExploreBlocker) {
      setDiscoveredSources([]);
      setResourceDiscoveryLoading(false);
      setResourceDiscoveryFailed(false);
      return undefined;
    }
    let cancelled = false;
    setDiscoveredSources([]);
    setResourceDiscoveryLoading(true);
    setResourceDiscoveryFailed(false);
    discoverDataConnectionSourceObjects({ projectId, sourceId: source.id, sourceTypeId, limit: 50 })
      .then((response) => {
        if (cancelled) return;
        const sourceObjectRefs = new Set(sourceTypeObjectRefs(sourceTypeId, source.objectRefs));
        const nextSources = response.ok ? response.sources : [];
        setDiscoveredSources(sourceTypeId === "codebeamer-rest" || !sourceObjectRefs.size
          ? nextSources
          : nextSources.filter((item) => sourceObjectRefs.has(item.objectRef)));
      })
      .catch(() => {
        if (!cancelled) {
          setDiscoveredSources([]);
          setResourceDiscoveryFailed(true);
        }
      })
      .finally(() => {
        if (!cancelled) setResourceDiscoveryLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, source.id, source.kind, source.objectRefs, sourceExploreBlocker, sourceTypeId]);

  useEffect(() => {
    if (!projectId || !sourceTypeId) return undefined;
    const controller = new AbortController();
    loadDataConnectionProjectResources(projectId, {
      resourceTypes: [DATA_CONNECTION_SOURCE_RESOURCE_TYPE],
      signal: controller.signal
    })
      .then((response) => {
        if (controller.signal.aborted) return;
        const savedObjectRefs = savedDataConnectionObjectRefsForSourceType(response.items ?? [], sourceTypeId);
        setSavedResourceIds((current) => new Set([
          ...sourceTypeObjectRefs(sourceTypeId, source.objectRefs),
          ...current,
          ...savedObjectRefs
        ]));
      })
      .catch(() => {
        if (!controller.signal.aborted) setSavedResourceIds((current) => new Set([
          ...sourceTypeObjectRefs(sourceTypeId, source.objectRefs),
          ...current
        ]));
      });
    return () => {
      controller.abort();
    };
  }, [projectId, source.objectRefs, sourceTypeId]);

  useEffect(() => {
    const firstPreviewableResource = resources.find((resource) => resource.objectRef);
    setPreviewResourceId((current) => {
      if (current && resources.some((resource) => resource.id === current && resource.objectRef)) return current;
      return firstPreviewableResource?.id ?? null;
    });
  }, [resources]);

  useEffect(() => {
    if (!projectId) {
      setSourceCredentialLoading(false);
      setSourceCredentialFailed(false);
      setSourceCredential(null);
      return undefined;
    }
    let cancelled = false;
    setSourceCredentialLoading(true);
    setSourceCredentialFailed(false);
    setSourceCredential(null);
    loadDataConnectionSourceCredentials(projectId)
      .then((response) => {
        if (cancelled) return;
        setSourceCredential(response.credentials.find((credential) => credential.sourceId === source.id) ?? null);
      })
      .catch(() => {
        if (!cancelled) {
          setSourceCredential(null);
          setSourceCredentialFailed(true);
        }
      })
      .finally(() => {
        if (!cancelled) setSourceCredentialLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, source.id]);

  useEffect(() => {
    const sourceTypeId = connectorSourceTypeIdForSource(source);
    const objectRef = previewResource?.objectRef;
    if (!sourceTypeId || !objectRef || sourceExploreBlocker) {
      setResourcePreviewSchema(null);
      setResourcePreview(null);
      setResourcePreviewLoading(false);
      setResourcePreviewFailed(false);
      return undefined;
    }

    const previewObjectRef = objectRef;
    const previewSourceTypeId = sourceTypeId;
    let cancelled = false;
    setResourcePreviewLoading(true);
    setResourcePreviewFailed(false);
    setResourcePreviewSchema(null);
    setResourcePreview(null);

    async function loadObjectPreview() {
      const schema = await loadDataConnectionConnectorObjectSchema({
        objectRef: previewObjectRef,
        projectId,
        sourceId: source.id,
        sourceTypeId: previewSourceTypeId
      });
      if (cancelled) return;
      setResourcePreviewSchema(schema);

      const previewRequest = previewRequestModel(schema.fields, 7);
      if (!previewRequest.fieldNames.length) {
        throw new Error(`Connector object schema for ${previewObjectRef} did not expose previewable fields.`);
      }
      const nextPreview = await loadDataConnectionConnectorObjectPreview({
        fieldNames: previewRequest.fieldNames,
        limit: previewRequest.limit,
        objectRef: previewObjectRef,
        projectId,
        sourceId: source.id,
        sourceTypeId: previewSourceTypeId
      });
      if (!cancelled) setResourcePreview(nextPreview);
    }

    loadObjectPreview()
      .catch(() => {
        if (!cancelled) {
          setResourcePreview(null);
          setResourcePreviewFailed(true);
        }
      })
      .finally(() => {
        if (!cancelled) setResourcePreviewLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [previewResource?.objectRef, projectId, source.id, source.kind, sourceExploreBlocker]);

  useEffect(() => {
    setSelectedResourceIds(new Set());
    setSavingResourceIds(new Set());
    setSavedResourceIds(new Set(sourceTypeObjectRefs(sourceTypeId, source.objectRefs)));
    setSaveResourceFailedIds(new Set());
    setPreviewResourceId(null);
    setResourcePreviewSchema(null);
    setResourcePreview(null);
    setResourcePreviewLoading(false);
    setResourcePreviewFailed(false);
    setLastSyncScopeResources([]);
    setSyncCreationRunning(false);
    setSelectedSyncRunFailed(false);
    setSelectedSyncRunSummary(null);
    setResourceFilter("");
    setSyncPaneOpen(false);
    setSourceCredential(null);
    setSourceCredentialValue("");
    setSourceCredentialValues({});
    setSourceCredentialRotateFailed(false);
    setSourceCredentialRotating(false);
  }, [projectId, source.id, sourceTypeId]);

  useEffect(() => {
    setSavedResourceIds((current) => new Set([
      ...current,
      ...sourceTypeObjectRefs(sourceTypeId, source.objectRefs)
    ]));
  }, [source.objectRefs, sourceTypeId]);

  useEffect(() => {
    setSyncPaneOpen(sourceDetailTab === "virtualTables" || sourceDetailTab === "exploreSource");
  }, [sourceDetailTab]);

  return {
    sourceExploreBlocker,
    resourceFilter,
    resourcePreview,
    resourceDiscoveryFailed,
    resourceDiscoveryLoading,
    resourcePreviewFailed,
    resourcePreviewLoading,
    resourcePreviewSchema,
    resources,
    reloadSourceCredential,
    rotateSourceCredential,
    saveDiscoveredSource,
    saveResourceFailedIds,
    savedResourceIds,
    savingResourceIds,
    previewExploreResource,
    previewResource,
    previewResourceId,
    selectedResourceIds,
    selectedResources,
    selectedSyncContracts,
    selectedSyncRunFailed,
    selectedSyncRunSummary,
    sourceRoot,
    sourceCredential,
    sourceCredentialFailed,
    sourceCredentialLoading,
    sourceCredentialRotateFailed,
    sourceCredentialRotating,
    sourceCredentialValue,
    sourceCredentialValues,
    syncCreationRunning,
    syncPaneOpen,
    syncPaneResources,
    visibleResources,
    closeSyncNotification,
    runSelectedResourceSyncs,
    toggleResource,
    setResourceFilter,
    setSelectedResourceIds,
    setSourceCredentialValue,
    setSourceCredentialValues,
    setSyncCreationRunning,
    setSyncPaneOpen
  };
}

export type SourceLivePageController = ReturnType<typeof useSourceLivePageController>;

function connectorSourceTypeIdForSource(source: Source): string | null {
  if (source.kind === "postgresql") return "postgresql";
  if (source.kind === "codebeamer_rest" || source.kind === "codebeamer-rest") return "codebeamer-rest";
  if (source.kind === "windchill_wrs" || source.kind === "windchill-wrs") return "windchill-wrs";
  if (source.kind === "cad-drawing-open-source") return "cad-drawing-open-source";
  if (source.kind === "rest-api" || source.kind === "rest_api") return "rest-api";
  const sourceHints = [
    source.id,
    source.kind,
    source.runtime,
    source.system,
    ...source.syncIds,
    ...(source.objectRefs ?? [])
  ].map((value) => String(value).toLowerCase()).join(" ");
  if (sourceHints.includes("codebeamer")) return "codebeamer-rest";
  if (sourceHints.includes("windchill")) return "windchill-wrs";
  if (sourceHints.includes("cad-takeoff") || sourceHints.includes("cad-drawing-open-source")) return "cad-drawing-open-source";
  if (sourceHints.includes("rest-api") || sourceHints.includes("rest_api") || source.objectRefs?.some((objectRef) => objectRef.startsWith("rest:"))) {
    return "rest-api";
  }
  return null;
}

function discoveredSyncExecutionRef(connectorSyncId: string, source: Source): Sync {
  return {
    id: connectorSyncId,
    connectorSyncId,
    sourceId: source.id,
    name: connectorSyncId,
    description: connectorSyncId,
    status: "ready",
    mode: "batch",
    target: connectorSyncId,
    schedule: "manual",
    blockers: [],
    tools: []
  };
}

function sourceTypeObjectRefs(sourceTypeId: string | null, objectRefs: string[] | undefined): string[] {
  if (!sourceTypeId) return [];
  const refs: string[] = [];
  const seen = new Set<string>();
  for (const objectRef of objectRefs ?? []) {
    const normalized = objectRef.trim();
    if (!normalized || seen.has(normalized) || !objectRefMatchesSourceType(sourceTypeId, normalized)) continue;
    seen.add(normalized);
    refs.push(normalized);
  }
  return refs;
}

function objectRefMatchesSourceType(sourceTypeId: string, objectRef: string): boolean {
  if (sourceTypeId === "codebeamer-rest") return /^(project|tracker):/i.test(objectRef);
  if (sourceTypeId === "windchill-wrs") return /^(domain|entityset):/i.test(objectRef);
  if (sourceTypeId === "cad-drawing-open-source") return /^drawing:/i.test(objectRef);
  return false;
}

function savedDataConnectionObjectRefsForSourceType(
  resources: Array<{ metadata?: Record<string, unknown> }>,
  sourceTypeId: string
): string[] {
  const objectRefs: string[] = [];
  for (const resource of resources) {
    const metadata = isRecord(resource.metadata?.dataConnection) ? resource.metadata.dataConnection : null;
    if (metadata?.sourceTypeId !== sourceTypeId || typeof metadata.objectRef !== "string") continue;
    objectRefs.push(metadata.objectRef);
  }
  return objectRefs;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function uniqueSyncIds(resources: SourceExploreResource[]): string[] {
  return Array.from(new Set(resources.map((resource) => resource.syncId).filter((syncId): syncId is string => Boolean(syncId))));
}

function discoveredSourceForResource(
  resource: SourceExploreResource,
  discoveredSources: DataConnectionConnectorObjectRef[]
): DataConnectionConnectorObjectRef {
  return discoveredSources.find((item) => item.objectRef === resource.objectRef) ?? {
    objectRef: resource.objectRef ?? resource.id,
    name: resource.name,
    type: resource.kind,
    path: resource.path
  };
}
