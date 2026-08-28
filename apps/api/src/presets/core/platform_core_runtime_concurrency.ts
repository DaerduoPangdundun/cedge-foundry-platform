import {
  mapWithConcurrency,
  settleMapWithConcurrency
} from "../../core/limits/platform_concurrency.js";

export const PLATFORM_CORE_CATALOG_FANOUT_CONCURRENCY = 4;
export const PLATFORM_CORE_DETAIL_FANOUT_CONCURRENCY = 3;

export function mapPlatformCoreCatalogFanout<T, TResult>(
  items: readonly T[],
  mapper: (item: T, index: number) => Promise<TResult>
): Promise<TResult[]> {
  return mapWithConcurrency(
    items,
    PLATFORM_CORE_CATALOG_FANOUT_CONCURRENCY,
    mapper
  );
}

export function settlePlatformCoreCatalogFanout<T, TResult>(
  items: readonly T[],
  mapper: (item: T, index: number) => Promise<TResult>
): Promise<Array<PromiseSettledResult<TResult>>> {
  return settleMapWithConcurrency(
    items,
    PLATFORM_CORE_CATALOG_FANOUT_CONCURRENCY,
    mapper
  );
}

export function mapPlatformCoreDetailFanout<T, TResult>(
  items: readonly T[],
  mapper: (item: T, index: number) => Promise<TResult>
): Promise<TResult[]> {
  return mapWithConcurrency(
    items,
    PLATFORM_CORE_DETAIL_FANOUT_CONCURRENCY,
    mapper
  );
}
