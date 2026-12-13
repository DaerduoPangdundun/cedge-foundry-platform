export type FoundryRuntimeRequestEntry<TDependency extends string> = {
  controller: AbortController;
  dependency: TDependency;
  promise: Promise<void>;
  scopeKey: string;
};

export class FoundryRuntimeRequestCoordinator<TDependency extends string> {
  private readonly entries = new Map<string, FoundryRuntimeRequestEntry<TDependency>>();

  run(
    key: string,
    scopeKey: string,
    dependency: TDependency,
    load: (signal: AbortSignal) => Promise<void>
  ): Promise<void> {
    const existing = this.entries.get(key);
    if (existing) return existing.promise;

    const controller = new AbortController();
    const entry: FoundryRuntimeRequestEntry<TDependency> = {
      controller,
      dependency,
      promise: Promise.resolve(),
      scopeKey
    };
    const promise = Promise.resolve()
      .then(() => load(controller.signal))
      .finally(() => {
        if (this.entries.get(key) === entry) this.entries.delete(key);
      });
    entry.promise = promise;
    this.entries.set(key, entry);
    return promise;
  }

  retainOnly(scopeKey: string, dependencies: readonly TDependency[]): void {
    const retained = new Set(dependencies);
    for (const [key, entry] of this.entries) {
      if (entry.scopeKey === scopeKey && retained.has(entry.dependency)) continue;
      this.cancelEntry(key, entry);
    }
  }

  cancel(key: string): void {
    const entry = this.entries.get(key);
    if (entry) this.cancelEntry(key, entry);
  }

  cancelAll(): void {
    for (const [key, entry] of this.entries) this.cancelEntry(key, entry);
  }

  has(key: string): boolean {
    return this.entries.has(key);
  }

  get size(): number {
    return this.entries.size;
  }

  private cancelEntry(key: string, entry: FoundryRuntimeRequestEntry<TDependency>): void {
    if (this.entries.get(key) !== entry) return;
    this.entries.delete(key);
    entry.controller.abort();
  }
}
