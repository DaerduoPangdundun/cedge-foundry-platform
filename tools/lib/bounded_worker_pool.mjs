export async function boundedConcurrentMap(items, concurrency, worker, onSettled = undefined) {
  if (!Array.isArray(items)) throw new TypeError("items must be an array");
  const limit = boundedConcurrency(concurrency, items.length);
  const results = new Array(items.length);
  let nextIndex = 0;
  let settledCount = 0;

  async function runWorker() {
    while (true) {
      const index = nextIndex;
      nextIndex += 1;
      if (index >= items.length) return;
      const result = await worker(items[index], index);
      results[index] = result;
      settledCount += 1;
      if (onSettled) await onSettled(result, index, settledCount);
    }
  }

  await Promise.all(Array.from({ length: limit }, () => runWorker()));
  return results;
}

export function boundedConcurrency(value, itemCount = Number.MAX_SAFE_INTEGER) {
  const parsed = Number.parseInt(String(value ?? ""), 10);
  const requested = Number.isFinite(parsed) ? parsed : 1;
  return Math.max(1, Math.min(requested, 8, Math.max(itemCount, 1)));
}
