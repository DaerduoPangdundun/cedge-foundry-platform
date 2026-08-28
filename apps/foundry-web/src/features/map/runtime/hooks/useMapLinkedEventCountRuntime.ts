import type maplibregl from "maplibre-gl";
import { useEffect, useRef, useState, type MutableRefObject } from "react";
import type { OntologyCatalogResponse } from "../../../../shared/types";
import { mapRelatedLinks } from "../../model/data/mapData";
import { isMapPointDisplay } from "../../model/displays/mapDisplays";
import {
  mapActiveLinkedEventFilter,
  mapLinkedObjectCountRows,
  mapLinkedEventCountRowKey,
  type MapLinkedEventCounts
} from "../../model/events/mapEventLabels";
import { resolvedMapLayerStyle } from "../../model/layers/mapLayerStyle";
import type {
  MapLayerState,
  MapLoadState
} from "../../model/shared/mapTypes";
import { aggregateMapObjectLinks } from "../services/mapService";
import { mapMapRuntimeQueries } from "../services/mapRuntimeQueryScheduler";

export type MapLinkedEventCountRuntime = {
  countsByLayerId: Readonly<Record<string, MapLinkedEventCounts>>;
  error: string | null;
  loading: boolean;
};

const EMPTY_RUNTIME: MapLinkedEventCountRuntime = {
  countsByLayerId: {},
  error: null,
  loading: false
};

export function useMapLinkedEventCountRuntime(options: {
  catalog: OntologyCatalogResponse | null;
  layers: readonly MapLayerState[];
  loadState: MapLoadState;
  mapRef: MutableRefObject<maplibregl.Map | null>;
  projectId?: string;
  selectedTime: number | null;
}): MapLinkedEventCountRuntime {
  const [runtime, setRuntime] = useState(EMPTY_RUNTIME);
  const requestRef = useRef<{ controller?: AbortController; signature: string }>({
    signature: ""
  });
  useEffect(() => {
    const map = options.mapRef.current;
    if (
      !map
      || options.loadState !== "ready"
      || !options.catalog
      || !options.projectId
    ) {
      requestRef.current.controller?.abort();
      requestRef.current = { signature: "" };
      setRuntime(EMPTY_RUNTIME);
      return;
    }
    const refresh = () => {
      const batches = linkedEventCountBatches({
        catalog: options.catalog!,
        layers: options.layers,
        selectedTime: options.selectedTime
      });
      const signature = JSON.stringify(batches.map((batch) => ({
        direction: batch.row.direction,
        filterExpression: batch.filterExpression,
        layerId: batch.layer.id,
        linkTypeId: batch.row.linkTypeId,
        linkedObjectTypeId: batch.row.linkedObjectTypeId,
        objectIds: batch.objectIds
      })));
      if (requestRef.current.signature === signature) return;
      requestRef.current.controller?.abort();
      const controller = new AbortController();
      requestRef.current = { controller, signature };
      if (!batches.length) {
        setRuntime(EMPTY_RUNTIME);
        return;
      }
      setRuntime((current) => ({ ...current, error: null, loading: true }));
      void mapMapRuntimeQueries(batches, async (batch) => ({
        batch,
        response: await aggregateMapObjectLinks({
          objectTypeId: batch.layer.objectType.id,
          objectIds: batch.objectIds,
          linkedObjectTypeId: batch.row.linkedObjectTypeId,
          linkTypeId: batch.row.linkTypeId,
          direction: batch.row.direction,
          ...(batch.filterExpression ? { filterExpression: batch.filterExpression } : {})
        }, {
          projectId: options.projectId
        }, controller.signal)
      })).then((results) => {
        if (controller.signal.aborted) return;
        const countsByLayerId: Record<
          string,
          Record<string, Record<string, number>>
        > = {};
        for (const { batch, response } of results) {
          const layerCounts = countsByLayerId[batch.layer.id]
            ?? (countsByLayerId[batch.layer.id] = {});
          layerCounts[mapLinkedEventCountRowKey(batch.row)] =
            Object.fromEntries(response.groups.map((group) => [
              group.sourceObjectId,
              group.objectCount
            ]));
        }
        setRuntime({ countsByLayerId, error: null, loading: false });
      }).catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setRuntime({
          countsByLayerId: {},
          error: error instanceof Error
            ? error.message
            : "Linked event count aggregation failed",
          loading: false
        });
      });
    };
    requestRef.current.signature = "";
    refresh();
    return () => {
      requestRef.current.controller?.abort();
    };
  }, [
    options.catalog,
    options.layers,
    options.loadState,
    options.mapRef,
    options.projectId,
    options.selectedTime
  ]);
  return runtime;
}

function linkedEventCountBatches(options: {
  catalog: OntologyCatalogResponse;
  layers: readonly MapLayerState[];
  selectedTime: number | null;
}) {
  return options.layers.flatMap((layer) => {
    if (!layer.visible) return [];
    const displays = resolvedMapLayerStyle(layer.style).displays
      .filter(isMapPointDisplay)
      .filter((display) => display.visible && display.label.visibility !== "hidden");
    const rows = new Map(displays.flatMap((display) => (
      mapLinkedObjectCountRows(display.label.rows)
        .map((row) => [mapLinkedEventCountRowKey(row), row] as const)
    )));
    if (!rows.size) return [];
    const relatedLinks = mapRelatedLinks(options.catalog, layer.objectType.id);
    const objectIds = sourceObjectIds(layer);
    if (!objectIds.length) return [];
    return [...rows.values()].flatMap((row) => {
      const related = relatedLinks.find((candidate) => (
        candidate.direction === row.direction
        && candidate.link.id === row.linkTypeId
        && candidate.targetObjectType.id === row.linkedObjectTypeId
      ));
      if (!related) return [];
      const filterExpression = row.type === "active-linked-event-count"
        && options.selectedTime !== null
        ? mapActiveLinkedEventFilter(related.targetObjectType, options.selectedTime)
        : row.type === "linked-object-count"
          ? undefined
          : null;
      return filterExpression !== null ? [{
        layer,
        row,
        objectIds,
        ...(filterExpression ? { filterExpression } : {})
      }] : [];
    });
  });
}

function sourceObjectIds(
  layer: MapLayerState
): string[] {
  return [...new Set(layer.records.map((record) => record.objectId))].sort();
}
