import type { PlatformPersistenceWriteOperation } from "../../core/persistence/platform_persistence_service.js";

export function dataConnectionPersistenceOperationsWithoutNul(
  operations: PlatformPersistenceWriteOperation[]
): PlatformPersistenceWriteOperation[] {
  const sanitized = structuredClone(operations);
  for (const operation of sanitized) stripNulInPlace(operation);
  return sanitized;
}

function stripNulInPlace(root: object): void {
  const pending: object[] = [root];
  const visited = new WeakSet<object>();
  while (pending.length) {
    const value = pending.pop();
    if (!value || visited.has(value) || value instanceof Date || value instanceof Uint8Array) continue;
    visited.add(value);
    if (Array.isArray(value)) {
      for (let index = 0; index < value.length; index += 1) {
        const item = value[index];
        if (typeof item === "string") value[index] = item.replaceAll("\0", "");
        else if (item && typeof item === "object") pending.push(item);
      }
      continue;
    }
    const record = value as Record<string, unknown>;
    for (const [key, item] of Object.entries(record)) {
      const normalizedKey = key.replaceAll("\0", "");
      const normalizedValue = typeof item === "string" ? item.replaceAll("\0", "") : item;
      if (normalizedKey !== key) {
        if (Object.hasOwn(record, normalizedKey)) {
          throw new Error("Data Connection metadata contains keys that collide after PostgreSQL text normalization.");
        }
        delete record[key];
        Object.defineProperty(record, normalizedKey, { value: normalizedValue, enumerable: true, configurable: true, writable: true });
      } else if (typeof item === "string") {
        record[key] = normalizedValue;
      }
      if (item && typeof item === "object") pending.push(item);
    }
  }
}
