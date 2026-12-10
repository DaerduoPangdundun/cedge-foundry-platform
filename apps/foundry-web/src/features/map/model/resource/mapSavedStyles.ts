import type {
  MapLayerState,
  MapLayerStyle
} from "../shared/mapTypes";

export const MAP_DEFAULT_SAVED_STYLE_ID = "map-style-default";
export const MAP_SAVED_STYLE_PARSE_LIMIT = 100;

export type MapSavedStyleLayer = {
  layerId: string;
  color: string;
  style: MapLayerStyle;
};

export type MapSavedStyle = {
  id: string;
  name: string;
  layers: MapSavedStyleLayer[];
};

export function captureMapSavedStyleLayers(
  layers: readonly MapLayerState[]
): MapSavedStyleLayer[] {
  return layers.map((layer) => ({
    layerId: layer.id,
    color: layer.color,
    style: cloneMapLayerStyle(layer.style)
  }));
}

export function applyMapSavedStyle(
  layers: readonly MapLayerState[],
  savedStyle: MapSavedStyle
): MapLayerState[] {
  const snapshots = new Map(savedStyle.layers.map((layer) => [layer.layerId, layer]));
  return layers.map((layer) => {
    const snapshot = snapshots.get(layer.id);
    return snapshot
      ? {
          ...layer,
          color: snapshot.color,
          style: cloneMapLayerStyle(snapshot.style)
        }
      : layer;
  });
}

export function captureActiveMapSavedStyle(
  savedStyles: readonly MapSavedStyle[],
  activeSavedStyleId: string | undefined,
  layers: readonly MapLayerState[],
  unavailableLayerIds?: ReadonlySet<string>
): MapSavedStyle[] {
  if (!activeSavedStyleId) return savedStyles.map(cloneMapSavedStyle);
  return savedStyles.map((savedStyle) => savedStyle.id === activeSavedStyleId
    ? {
        ...savedStyle,
        layers: [
          ...captureMapSavedStyleLayers(layers),
          ...cloneMapSavedStyle(savedStyle).layers.filter((layer) => unavailableLayerIds?.has(layer.layerId))
        ]
      }
    : cloneMapSavedStyle(savedStyle));
}

export function createMapSavedStyle(
  savedStyles: readonly MapSavedStyle[],
  activeSavedStyleId: string | undefined,
  layers: readonly MapLayerState[],
  name: string,
  id: string,
  defaultName: string,
  unavailableLayerIds?: ReadonlySet<string>
): { activeSavedStyleId: string; savedStyles: MapSavedStyle[] } {
  const normalizedName = name.trim();
  if (!normalizedName || !id.trim()) {
    return {
      activeSavedStyleId: activeSavedStyleId ?? "",
      savedStyles: savedStyles.map(cloneMapSavedStyle)
    };
  }
  const captured = captureActiveMapSavedStyle(savedStyles, activeSavedStyleId, layers, unavailableLayerIds);
  const withDefault = captured.length ? captured : [{
    id: MAP_DEFAULT_SAVED_STYLE_ID,
    name: defaultName.trim(),
    layers: captureMapSavedStyleLayers(layers)
  }];
  const uniqueName = uniqueSavedStyleName(
    normalizedName,
    new Set(withDefault.map((savedStyle) => savedStyle.name))
  );
  const next = [
    ...withDefault,
    {
      id: id.trim(),
      name: uniqueName,
      layers: captureMapSavedStyleLayers(layers)
    }
  ];
  const created = next.at(-1)!;
  return { activeSavedStyleId: created.id, savedStyles: next };
}

export function cloneMapSavedStyle(savedStyle: MapSavedStyle): MapSavedStyle {
  return {
    ...savedStyle,
    layers: savedStyle.layers.map((layer) => ({
      ...layer,
      style: cloneMapLayerStyle(layer.style)
    }))
  };
}

function cloneMapLayerStyle(style: MapLayerStyle): MapLayerStyle {
  return structuredClone(style);
}

function uniqueSavedStyleName(name: string, existing: ReadonlySet<string>): string {
  if (!existing.has(name)) return name;
  for (let suffix = 2; ; suffix += 1) {
    const candidate = `${name} (${suffix})`;
    if (!existing.has(candidate)) return candidate;
  }
}
