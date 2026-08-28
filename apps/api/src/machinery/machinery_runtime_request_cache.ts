type RuntimeRequestCacheEntry = {
  expiresAt: number;
  settled: boolean;
  promise: Promise<unknown>;
};

const requestCaches = new WeakMap<object, Map<string, RuntimeRequestCacheEntry>>();

/**
 * Coalesces identical in-flight runtime reads and retains a short completed
 * result window. Client disconnects do not cancel PostgreSQL work, so without
 * this boundary quick reloads enqueue the same expensive analysis repeatedly.
 */
export function cachedMachineryRuntimeRequest<T>(
  owner: object,
  key: string,
  ttlMs: number,
  task: () => Promise<T>,
): Promise<T> {
  let cache = requestCaches.get(owner);
  if (!cache) {
    cache = new Map();
    requestCaches.set(owner, cache);
  }
  const now = Date.now();
  for (const [cachedKey, cached] of cache) {
    if (cached.settled && cached.expiresAt <= now) cache.delete(cachedKey);
  }
  const existing = cache.get(key);
  if (existing && (!existing.settled || existing.expiresAt > now)) {
    return existing.promise as Promise<T>;
  }
  if (existing) cache.delete(key);

  const entry: RuntimeRequestCacheEntry = {
    expiresAt: Number.POSITIVE_INFINITY,
    settled: false,
    promise: Promise.resolve(undefined),
  };
  entry.promise = task().then(
    (value) => {
      entry.settled = true;
      entry.expiresAt = Date.now() + ttlMs;
      return value;
    },
    (error) => {
      if (cache?.get(key) === entry) cache.delete(key);
      throw error;
    },
  );
  cache.set(key, entry);
  return entry.promise as Promise<T>;
}
