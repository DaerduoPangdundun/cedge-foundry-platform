export type MapAddSelectionModifiers = {
  additive: boolean;
  range: boolean;
};

export type MapAddSelectionResult = {
  anchorId: string;
  selectedIds: Set<string>;
};

export function updateMapAddSelection(
  current: ReadonlySet<string>,
  orderedIds: readonly string[],
  objectId: string,
  anchorId: string | null,
  modifiers: MapAddSelectionModifiers
): MapAddSelectionResult {
  if (modifiers.range && anchorId) {
    const anchorIndex = orderedIds.indexOf(anchorId);
    const objectIndex = orderedIds.indexOf(objectId);
    if (anchorIndex >= 0 && objectIndex >= 0) {
      const start = Math.min(anchorIndex, objectIndex);
      const end = Math.max(anchorIndex, objectIndex);
      const selectedIds = modifiers.additive ? new Set(current) : new Set<string>();
      orderedIds.slice(start, end + 1).forEach((id) => selectedIds.add(id));
      return { anchorId: objectId, selectedIds };
    }
  }
  if (modifiers.additive) {
    const selectedIds = new Set(current);
    if (selectedIds.has(objectId)) selectedIds.delete(objectId);
    else selectedIds.add(objectId);
    return { anchorId: objectId, selectedIds };
  }
  return { anchorId: objectId, selectedIds: new Set([objectId]) };
}
