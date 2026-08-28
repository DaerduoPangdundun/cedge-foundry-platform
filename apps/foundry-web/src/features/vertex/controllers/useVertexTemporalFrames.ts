import type { PlatformObjectRecord, PlatformObjectSetHistoryFrameResponse } from "#shared/objects";
import type { VertexGraphState } from "#shared/vertex";
import { useEffect, useState } from "react";
import type { PlatformProjectResourceRecord } from "../../../shared/types";
import { loadVertexHistoryFrame } from "../client/vertexClient";
import { useI18n } from "../../../i18n/context";

export interface VertexTemporalFrameState {
  loading: boolean;
  activeAt: string | null;
  coverageByLayer: Map<string, PlatformObjectSetHistoryFrameResponse["coverage"]>;
}

export function useVertexTemporalFrames(input: {
  activeResource: PlatformProjectResourceRecord | null;
  graph: VertexGraphState | null;
  liveRecordsByLayer: Map<string, PlatformObjectRecord[]>;
  setRecordsByLayer: (records: Map<string, PlatformObjectRecord[]>) => void;
  setNotice: (notice: string) => void;
}): VertexTemporalFrameState {
  const i18n = useI18n();
  const { activeResource, graph, liveRecordsByLayer, setNotice, setRecordsByLayer } = input;
  const [loading, setLoading] = useState(false);
  const [activeAt, setActiveAt] = useState<string | null>(null);
  const [coverageByLayer, setCoverageByLayer] = useState<Map<string, PlatformObjectSetHistoryFrameResponse["coverage"]>>(new Map());

  useEffect(() => {
    const cursor = graph?.timeSelection.enabled ? graph.timeSelection.cursor : undefined;
    if (!activeResource || !graph || !cursor) {
      setRecordsByLayer(new Map(liveRecordsByLayer));
      setCoverageByLayer(new Map());
      setActiveAt(null);
      setLoading(false);
      return;
    }
    let disposed = false;
    const timer = window.setTimeout(() => {
      setLoading(true);
      void Promise.all(graph.layers.map(async (layer) => {
        const frame = await loadVertexHistoryFrame({
          projectId: activeResource.projectId,
          resourceId: activeResource.resourceId,
          objectSetId: layer.savedObjectSetId,
          objectTypeId: layer.objectTypeId,
          at: cursor
        });
        const records = frame.items
          .filter((member) => member.state === "present" && member.record)
          .map((member) => member.record!);
        return { layerId: layer.id, coverage: frame.coverage, records };
      })).then((frames) => {
        if (disposed) return;
        setRecordsByLayer(new Map(frames.map((frame) => [frame.layerId, frame.records])));
        setCoverageByLayer(new Map(frames.map((frame) => [frame.layerId, frame.coverage])));
        setActiveAt(cursor);
        const unavailable = frames.filter((frame) => frame.coverage === "unavailable").length;
        setNotice(unavailable
          ? i18n.t("vertex.historyUnavailable", { count: unavailable })
          : i18n.t("vertex.historyLoaded", { time: new Date(cursor).toLocaleString(i18n.locale) }));
      }).catch((error) => {
        if (disposed) return;
        setRecordsByLayer(new Map(liveRecordsByLayer));
        setCoverageByLayer(new Map());
        setActiveAt(null);
        setNotice(error instanceof Error ? error.message : i18n.t("vertex.historyLoadFailed"));
      }).finally(() => {
        if (!disposed) setLoading(false);
      });
    }, 250);
    return () => {
      disposed = true;
      window.clearTimeout(timer);
    };
  }, [activeResource, graph, i18n, liveRecordsByLayer, setNotice, setRecordsByLayer]);

  return { loading, activeAt, coverageByLayer };
}
