import { useEffect, useMemo, useState } from "react";
import type { MapRelatedLink } from "../../model/data/mapData";
import {
  mapLinkedEventRecords,
  type MapLinkedEvent
} from "../../model/events/mapLinkedEvents";
import type { MapSelection } from "../../model/shared/mapTypes";
import { loadMapLinkedObjects } from "../services/mapService";
import { mapMapRuntimeQueries } from "../services/mapRuntimeQueryScheduler";

export type MapLinkedEventRuntime = {
  events: MapLinkedEvent[];
  error: string | null;
  loading: boolean;
  total: number;
  truncated: boolean;
};

const EMPTY_RUNTIME: MapLinkedEventRuntime = {
  events: [],
  error: null,
  loading: false,
  total: 0,
  truncated: false
};

export function useMapLinkedEvents(options: {
  limit: number;
  projectId?: string;
  relatedLinks: readonly MapRelatedLink[];
  selection: MapSelection;
}): MapLinkedEventRuntime {
  const { limit, projectId, relatedLinks, selection } = options;
  const eventLinkKey = JSON.stringify(relatedLinks.map((related) => ({
    direction: related.direction,
    draftPreview: related.draftPreview === true,
    event: related.targetObjectType.event,
    linkTypeId: related.link.id,
    targetObjectTypeId: related.targetObjectType.id
  })));
  const eventLinks = useMemo(
    () => relatedLinks.filter((related) => Boolean(related.targetObjectType.event)),
    // The catalog projection is commonly reconstructed by its parent render.
    // Depend on the governed link/event contract, not array identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [eventLinkKey]
  );
  const [runtime, setRuntime] = useState<MapLinkedEventRuntime>(EMPTY_RUNTIME);
  useEffect(() => {
    const controller = new AbortController();
    if (!projectId || !eventLinks.length) {
      setRuntime(EMPTY_RUNTIME);
      return () => controller.abort();
    }
    setRuntime({ ...EMPTY_RUNTIME, loading: true });
    void mapMapRuntimeQueries(eventLinks, async (related) => {
      const response = await loadMapLinkedObjects({
        objectTypeId: selection.objectTypeId,
        objectId: selection.objectId,
        linkTypeId: related.link.id,
        direction: related.direction,
        ...(related.draftPreview ? { includeDrafts: true } : {}),
        limit
      }, { projectId }, controller.signal);
      return {
        events: mapLinkedEventRecords(
          response.records,
          related.targetObjectType,
          related.link.id
        ),
        total: response.total
      };
    }).then((results) => {
      if (controller.signal.aborted) return;
      const events = results.flatMap((result) => result.events).sort(
        (left, right) => right.start - left.start || left.id.localeCompare(right.id)
      );
      const total = results.reduce((sum, result) => sum + result.total, 0);
      setRuntime({
        events,
        error: null,
        loading: false,
        total,
        truncated: total > events.length
      });
    }).catch((error: unknown) => {
      if (controller.signal.aborted) return;
      setRuntime({
        ...EMPTY_RUNTIME,
        error: error instanceof Error ? error.message : "Linked events failed to load"
      });
    });
    return () => controller.abort();
  }, [
    eventLinks,
    limit,
    projectId,
    selection.objectId,
    selection.objectTypeId
  ]);
  return runtime;
}
