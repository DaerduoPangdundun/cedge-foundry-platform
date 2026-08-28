import { useEffect, useRef } from "react";
import type { PipelineDataConnectionInputBinding } from "#shared/pipeline";
import type { I18nApi } from "../../../i18n";
import type { DataConnectionRegistryResponse } from "../../../shared/types";
import { dataConnectionText } from "../../data-connection/i18n/dataConnectionI18n";
import type { PipelineSyncReadMode, PipelineWelcomeActionId, Sync } from "../core/pipelineTypes";
import { pipelineSourceSyncsForHandoff } from "../integrations/pipelineSourceHandoffModel";

export type PipelineSourceHandoffState = {
  initialSyncReadModes: Record<string, PipelineSyncReadMode>;
  sourceName: string;
  sourceNodeId: string;
  syncIds: string[];
};

export function pipelineSourceIdFromLocationHref(href?: string | null): string | null {
  const sourceHref = href ?? (typeof window === "undefined" ? null : window.location.href);
  if (!sourceHref) return null;
  try {
    const sourceId = new URL(sourceHref).searchParams.get("sourceId")?.trim();
    return sourceId || null;
  } catch {
    return null;
  }
}

export function pipelineSyncIdFromLocationHref(href?: string | null): string | null {
  const sourceHref = href ?? (typeof window === "undefined" ? null : window.location.href);
  if (!sourceHref) return null;
  try {
    const syncId = new URL(sourceHref).searchParams.get("syncId")?.trim();
    return syncId || null;
  } catch {
    return null;
  }
}

export function pipelineSourceHandoffState(
  dataConnection: DataConnectionRegistryResponse | null,
  routeSourceId: string | null,
  routeSyncId: string | null = null
): PipelineSourceHandoffState | null {
  if (!dataConnection || !routeSourceId) return null;
  const source = dataConnection.sources.find((candidate) => candidate.id === routeSourceId);
  if (!source) return null;
  const sourceSyncs = pipelineSourceSyncsForHandoff(dataConnection, source.id);
  const routedSync = routeSyncId
    ? sourceSyncs.find((sync) => sync.id === routeSyncId)
    : undefined;
  const handoffSyncs = routedSync ? [routedSync] : sourceSyncs;
  return {
    initialSyncReadModes: pipelineSourceHandoffInitialSyncReadModes(handoffSyncs),
    sourceName: source.name,
    sourceNodeId: `source:${source.id}`,
    syncIds: handoffSyncs.map((sync) => sync.id)
  };
}

function pipelineSourceHandoffInitialSyncReadModes(syncs: Sync[]): Record<string, PipelineSyncReadMode> {
  const readModes: Record<string, PipelineSyncReadMode> = {};
  for (const sync of syncs) {
    if (sync.mode === "incremental" || sync.transactionType === "append") {
      readModes[sync.id] = "incremental";
    }
  }
  return readModes;
}

export function usePipelineSourceHandoffRuntime({
  dataConnection,
  i18n,
  routeSourceId,
  routeSyncId,
  requestPipelineLayout,
  setActiveNodeId,
  setDataConnectionInputs,
  setLocalQuery,
  setNotice,
  setPreviewCollapsed,
  setSelectedSyncIds,
  setSyncReadMode,
  startPipelineFromWelcome
}: {
  dataConnection: DataConnectionRegistryResponse | null;
  i18n: I18nApi;
  routeSourceId: string | null;
  routeSyncId?: string | null;
  requestPipelineLayout: () => void;
  setActiveNodeId: (nodeId: string | null) => void;
  setDataConnectionInputs: (inputs: PipelineDataConnectionInputBinding[]) => void;
  setLocalQuery: (query: string) => void;
  setNotice: (notice: string | null) => void;
  setPreviewCollapsed: (collapsed: boolean) => void;
  setSelectedSyncIds: (syncIds: string[]) => void;
  setSyncReadMode: (syncId: string, mode: PipelineSyncReadMode) => void;
  startPipelineFromWelcome: (actionId: PipelineWelcomeActionId) => void;
}) {
  const appliedRouteSourceRef = useRef<string | null>(null);

  useEffect(() => {
    const routeKey = [routeSourceId, routeSyncId ?? ""].join(":");
    if (!routeSourceId || appliedRouteSourceRef.current === routeKey) return;
    const handoff = pipelineSourceHandoffState(dataConnection, routeSourceId, routeSyncId ?? null);
    if (!handoff) return;
    appliedRouteSourceRef.current = routeKey;
    startPipelineFromWelcome("importToFoundry");
    setDataConnectionInputs([{
      sourceId: routeSourceId,
      syncIds: handoff.syncIds
    }]);
    setSelectedSyncIds(handoff.syncIds);
    for (const [syncId, readMode] of Object.entries(handoff.initialSyncReadModes)) {
      setSyncReadMode(syncId, readMode);
    }
    setActiveNodeId(handoff.sourceNodeId);
    setLocalQuery("");
    setPreviewCollapsed(false);
    requestPipelineLayout();
    setNotice(i18n.t("pipeline.handoff.dataConnectionStarted", {
      count: i18n.number(handoff.syncIds.length),
      source: dataConnectionText(i18n, handoff.sourceName)
    }));
  }, [
    dataConnection,
    i18n,
    requestPipelineLayout,
    routeSourceId,
    routeSyncId,
    setActiveNodeId,
    setDataConnectionInputs,
    setLocalQuery,
    setNotice,
    setPreviewCollapsed,
    setSelectedSyncIds,
    setSyncReadMode,
    startPipelineFromWelcome
  ]);
}
