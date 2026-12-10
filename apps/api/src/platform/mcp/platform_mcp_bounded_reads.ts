/** Parallelize independent metadata/authority reads without caching their proofs or changing order. */
export async function boundedMcpReads<T, R>(items: readonly T[], read: (item: T, index: number) => Promise<R>, concurrency = 2): Promise<R[]> {
  if (!Number.isSafeInteger(concurrency) || concurrency < 1 || concurrency > 8) throw new Error("Invalid MCP read concurrency");
  const values = new Array<R>(items.length);
  let next = 0, failed = false, failure: unknown;
  await Promise.all(Array.from({length: Math.min(concurrency, items.length)}, async () => {
    while (!failed) {
      const index = next++;
      if (index >= items.length) return;
      try { values[index] = await read(items[index]!, index); }
      catch (error) { failed = true; failure = error; }
    }
  }));
  if (failed) throw failure;
  return values;
}
