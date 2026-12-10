import {
  useCallback,
  useState,
  type Dispatch,
  type SetStateAction
} from "react";
import {
  applyMapSavedStyle,
  captureActiveMapSavedStyle,
  createMapSavedStyle,
  type MapSavedStyle
} from "../model/resource/mapSavedStyles";
import type { MapLayerState } from "../model/shared/mapTypes";

export type MapSavedStylesController = {
  activeSavedStyleId?: string;
  create: (name: string) => void;
  persisted: (layers: readonly MapLayerState[]) => {
    activeSavedStyleId?: string;
    savedStyles: MapSavedStyle[];
  };
  restore: (savedStyles: readonly MapSavedStyle[], activeSavedStyleId?: string) => void;
  savedStyles: readonly MapSavedStyle[];
  select: (savedStyleId: string) => void;
};

export function useMapSavedStyles({
  defaultName,
  layers,
  setDirty,
  setLayers,
  unavailableLayerIds
}: {
  defaultName: string;
  layers: readonly MapLayerState[];
  setDirty: (dirty: boolean) => void;
  setLayers: Dispatch<SetStateAction<MapLayerState[]>>;
  unavailableLayerIds: ReadonlySet<string>;
}): MapSavedStylesController {
  const [savedStyles, setSavedStyles] = useState<MapSavedStyle[]>([]);
  const [activeSavedStyleId, setActiveSavedStyleId] = useState<string>();

  const create = useCallback((name: string) => {
    const result = createMapSavedStyle(
      savedStyles,
      activeSavedStyleId,
      layers,
      name,
      `map-style-${crypto.randomUUID()}`,
      defaultName,
      unavailableLayerIds
    );
    setSavedStyles(result.savedStyles);
    setActiveSavedStyleId(result.activeSavedStyleId);
    setDirty(true);
  }, [activeSavedStyleId, defaultName, layers, savedStyles, setDirty, unavailableLayerIds]);

  const select = useCallback((savedStyleId: string) => {
    if (!savedStyleId || savedStyleId === activeSavedStyleId) return;
    const captured = captureActiveMapSavedStyle(savedStyles, activeSavedStyleId, layers, unavailableLayerIds);
    const target = captured.find((savedStyle) => savedStyle.id === savedStyleId);
    if (!target) return;
    setSavedStyles(captured);
    setActiveSavedStyleId(target.id);
    setLayers((current) => applyMapSavedStyle(current, target));
    setDirty(true);
  }, [activeSavedStyleId, layers, savedStyles, setDirty, setLayers, unavailableLayerIds]);

  const restore = useCallback((
    restoredStyles: readonly MapSavedStyle[],
    restoredActiveId?: string
  ) => {
    const styles = restoredStyles.map((savedStyle) => structuredClone(savedStyle));
    setSavedStyles(styles);
    setActiveSavedStyleId(
      styles.some((savedStyle) => savedStyle.id === restoredActiveId)
        ? restoredActiveId
        : styles[0]?.id
    );
  }, []);

  const persisted = useCallback((currentLayers: readonly MapLayerState[]) => ({
    ...(activeSavedStyleId ? { activeSavedStyleId } : {}),
    savedStyles: captureActiveMapSavedStyle(
      savedStyles,
      activeSavedStyleId,
      currentLayers,
      unavailableLayerIds
    )
  }), [activeSavedStyleId, savedStyles, unavailableLayerIds]);

  return {
    activeSavedStyleId,
    create,
    persisted,
    restore,
    savedStyles,
    select
  };
}
