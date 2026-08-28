import { mapWithConcurrency } from "../../../shared/mapWithConcurrency";

export const VERTEX_RUNTIME_QUERY_CONCURRENCY = 4;

type VertexRuntimeQueryTask = {
  run: () => Promise<unknown>;
  resolve: (value: unknown) => void;
  reject: (reason: unknown) => void;
};

const vertexRuntimeQueryQueue: VertexRuntimeQueryTask[] = [];
let activeVertexRuntimeQueries = 0;

export function mapVertexRuntimeQueries<T, TResult>(
  items: readonly T[],
  mapper: (item: T, index: number) => Promise<TResult>
): Promise<TResult[]> {
  return mapWithConcurrency(
    items,
    VERTEX_RUNTIME_QUERY_CONCURRENCY,
    (item, index) => scheduleVertexRuntimeQuery(() => mapper(item, index))
  );
}

function scheduleVertexRuntimeQuery<TResult>(run: () => Promise<TResult>): Promise<TResult> {
  return new Promise<TResult>((resolve, reject) => {
    vertexRuntimeQueryQueue.push({
      run,
      resolve: (value) => resolve(value as TResult),
      reject
    });
    drainVertexRuntimeQueryQueue();
  });
}

function drainVertexRuntimeQueryQueue(): void {
  while (
    activeVertexRuntimeQueries < VERTEX_RUNTIME_QUERY_CONCURRENCY
    && vertexRuntimeQueryQueue.length
  ) {
    const task = vertexRuntimeQueryQueue.shift()!;
    activeVertexRuntimeQueries += 1;
    void Promise.resolve()
      .then(task.run)
      .then(task.resolve, task.reject)
      .finally(() => {
        activeVertexRuntimeQueries -= 1;
        drainVertexRuntimeQueryQueue();
      });
  }
}
