import { mapWithConcurrency } from "../../../../shared/mapWithConcurrency";

export const MAP_RUNTIME_QUERY_CONCURRENCY = 4;

type MapRuntimeQueryTask = {
  run: () => Promise<unknown>;
  resolve: (value: unknown) => void;
  reject: (reason: unknown) => void;
};

const mapRuntimeQueryQueue: MapRuntimeQueryTask[] = [];
let activeMapRuntimeQueries = 0;

export function mapMapRuntimeQueries<T, TResult>(
  items: readonly T[],
  mapper: (item: T, index: number) => Promise<TResult>
): Promise<TResult[]> {
  return mapWithConcurrency(
    items,
    MAP_RUNTIME_QUERY_CONCURRENCY,
    (item, index) => scheduleMapRuntimeQuery(() => mapper(item, index))
  );
}

export function settleMapRuntimeQueries<T, TResult>(
  items: readonly T[],
  mapper: (item: T, index: number) => Promise<TResult>
): Promise<PromiseSettledResult<TResult>[]> {
  return mapMapRuntimeQueries(items, async (item, index) => {
    try {
      return {
        status: "fulfilled",
        value: await mapper(item, index)
      } satisfies PromiseFulfilledResult<TResult>;
    } catch (reason) {
      return {
        status: "rejected",
        reason
      } satisfies PromiseRejectedResult;
    }
  });
}

function scheduleMapRuntimeQuery<TResult>(
  run: () => Promise<TResult>
): Promise<TResult> {
  return new Promise<TResult>((resolve, reject) => {
    mapRuntimeQueryQueue.push({
      run,
      resolve: (value) => resolve(value as TResult),
      reject
    });
    drainMapRuntimeQueryQueue();
  });
}

function drainMapRuntimeQueryQueue(): void {
  while (
    activeMapRuntimeQueries < MAP_RUNTIME_QUERY_CONCURRENCY
    && mapRuntimeQueryQueue.length
  ) {
    const task = mapRuntimeQueryQueue.shift()!;
    activeMapRuntimeQueries += 1;
    void Promise.resolve()
      .then(task.run)
      .then(task.resolve, task.reject)
      .finally(() => {
        activeMapRuntimeQueries -= 1;
        drainMapRuntimeQueryQueue();
      });
  }
}
