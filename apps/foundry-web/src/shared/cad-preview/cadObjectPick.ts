export const CAD_OBJECT_PICK_RADIUS = 8;
export const CAD_OBJECT_PICK_CURSOR = 'url("data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 width=%2719%27 height=%2719%27%3E%3Crect x=%271%27 y=%271%27 width=%2716%27 height=%2716%27 fill=%27none%27 stroke=%27white%27 stroke-width=%273%27/%3E%3Crect x=%271%27 y=%271%27 width=%2716%27 height=%2716%27 fill=%27none%27 stroke=%27%23344757%27 stroke-width=%271%27/%3E%3C/svg%3E") 9 9, crosshair';

type Point = readonly [number, number];
export type CadPickCycle<T> = {point: Point; item: T};

export function cadCloseObjectHits(hits: readonly {distance:number}[], pixelsPerUnit: number) {
  const first=hits[0],second=hits[1];
  return !!first&&!!second&&(first.distance===second.distance||Math.abs(first.distance-second.distance)*pixelsPerUnit<=1);
}

export function cadCanFocusPickSurface(active: Element | null) {
  return !active?.closest('input,textarea,select,[contenteditable="true"],[role="dialog"],[role="menu"],[role="listbox"]');
}

/** Keep a keyboard-cycled hit through small pointer motion inside the pickbox. */
export function cadObjectPick<T>(candidates: readonly T[], point: Point, cycle?: CadPickCycle<T>, advance = false) {
  const pinned = cycle && Math.hypot(point[0] - cycle.point[0], point[1] - cycle.point[1]) <= 3
    ? candidates.indexOf(cycle.item) : -1;
  const index = advance && candidates.length > 1
    ? (Math.max(0, pinned) + 1) % candidates.length : Math.max(0, pinned);
  const item = candidates[index];
  const nextCycle = item !== undefined && candidates.length > 1 && (advance || pinned >= 0)
    ? {point: advance ? point : cycle!.point, item} : undefined;
  return {item, index, count: candidates.length, cycle: nextCycle};
}

export function cadApplyObjectPick<T>(selection: readonly T[], item: T, remove: boolean): T[] | undefined {
  const selected = selection.includes(item);
  if (remove) return selected ? selection.filter(value => value !== item) : undefined;
  return selected ? undefined : [...selection, item];
}
