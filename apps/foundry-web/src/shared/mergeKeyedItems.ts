export function mergeKeyedItems<T>(
  current: readonly T[],
  incoming: readonly T[],
  itemKey: (item: T) => string
): T[] {
  const merged = new Map(current.map((item) => [itemKey(item), item]));
  for (const item of incoming) merged.set(itemKey(item), item);
  return [...merged.values()];
}
