import type { PlatformObjectService } from "../core/runtime/platform_runtime_services.js";

/**
 * Machinery runtime endpoints fan out into several governed ObjectSet reads.
 * Keep that fan-out below the shared PostgreSQL pool capacity across all
 * concurrent Machinery requests, rather than letting every request consume
 * the entire pool independently.
 */
export const MACHINERY_RUNTIME_OBJECT_OPERATION_CONCURRENCY = 4;

type AsyncTask<T> = () => Promise<T>;

function createAsyncLimiter(maxConcurrency: number) {
  let active = 0;
  const waiting: Array<() => void> = [];

  const release = () => {
    active = Math.max(0, active - 1);
    waiting.shift()?.();
  };

  return async <T>(task: AsyncTask<T>): Promise<T> => {
    if (active >= maxConcurrency) {
      await new Promise<void>((resolve) => waiting.push(resolve));
    }
    active += 1;
    try {
      return await task();
    } finally {
      release();
    }
  };
}

const limitedServices = new WeakMap<PlatformObjectService, PlatformObjectService>();

export function machineryRuntimeObjectService(
  objects: PlatformObjectService,
): PlatformObjectService {
  const cached = limitedServices.get(objects);
  if (cached) return cached;

  const limit = createAsyncLimiter(MACHINERY_RUNTIME_OBJECT_OPERATION_CONCURRENCY);
  const limited: PlatformObjectService = {
    ...objects,
    ...(objects.aggregate ? {
      aggregate: (...args) => limit(() => objects.aggregate!(...args)),
    } : {}),
    ...(objects.aggregateBySavedObjectSetMembership ? {
      aggregateBySavedObjectSetMembership: (...args) => limit(
        () => objects.aggregateBySavedObjectSetMembership!(...args),
      ),
    } : {}),
    ...(objects.queryBySavedObjectSetMembership ? {
      queryBySavedObjectSetMembership: (...args) => limit(
        () => objects.queryBySavedObjectSetMembership!(...args),
      ),
    } : {}),
    ...(objects.getSavedObjectSet ? {
      getSavedObjectSet: (...args) => limit(() => objects.getSavedObjectSet!(...args)),
    } : {}),
  };
  limitedServices.set(objects, limited);
  limitedServices.set(limited, limited);
  return limited;
}
