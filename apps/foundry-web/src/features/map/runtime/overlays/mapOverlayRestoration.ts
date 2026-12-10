import type { SavedMapOverlay } from "../../model/resource/mapResource";
import { mapOverlayState, type MapOverlayDefinition, type MapOverlayState } from "../../model/overlays/mapOverlays";
import { settleMapRuntimeQueries } from "../services/mapRuntimeQueryScheduler";
import { resolveMapObjectOverlay } from "./mapObjectOverlayResolver";

export type UnavailableMapOverlay = SavedMapOverlay & { name?: string; error?: string };
export type MapOverlayEntry = MapOverlayState | UnavailableMapOverlay;

export function isLoadedMapOverlay(entry: MapOverlayEntry): entry is MapOverlayState {
  return "source" in entry;
}

export async function restoreMapOverlayEntries({ saved, projectId, loadDefinitions, signal }: {
  saved: readonly SavedMapOverlay[];
  projectId?: string;
  loadDefinitions: () => Promise<readonly MapOverlayDefinition[]>;
  signal?: AbortSignal;
}): Promise<MapOverlayEntry[]> {
  signal?.throwIfAborted();
  if (!projectId || !saved.some((overlay) => overlay.projectId === projectId)) return [...saved];

  let definitions: readonly MapOverlayDefinition[];
  try {
    definitions = await loadDefinitions();
  } catch (reason) {
    signal?.throwIfAborted();
    const error = reason instanceof Error ? reason.message : String(reason);
    return saved.map((overlay) => overlay.projectId === projectId ? { ...overlay, error } : overlay);
  }
  signal?.throwIfAborted();
  const byId = new Map(definitions.filter((item) => item.projectId === projectId).map((item) => [item.resourceId, item]));
  const results = await settleMapRuntimeQueries(saved, async (overlay) => {
    signal?.throwIfAborted();
    const definition = overlay.projectId === projectId ? byId.get(overlay.resourceId) : undefined;
    return definition ? mapOverlayState(await resolveMapObjectOverlay(definition, signal), overlay) : overlay;
  });
  signal?.throwIfAborted();
  return results.map((result, index) => {
    if (result.status === "fulfilled") return result.value;
    const overlay = saved[index]!;
    return {
      ...overlay,
      name: byId.get(overlay.resourceId)?.name,
      error: result.reason instanceof Error ? result.reason.message : String(result.reason)
    };
  });
}
