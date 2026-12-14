/** Publish the drain promise before calling a worker. Its synchronous startup
 * can call tick() or close() again before the first await. */
export class WorkerTick<T> {
  private pending?: Promise<void>;
  private cursor = 0;
  readonly tenants: readonly T[];
  processed = 0;

  constructor(tenants: readonly T[]) {
    this.tenants = structuredClone(tenants);
  }

  get active(): Promise<void> | undefined {
    return this.pending;
  }

  run(task: () => Promise<void>): Promise<void> {
    if (this.pending) return this.pending;
    let begin!: (work: Promise<void>) => void;
    const current = new Promise<void>(resolve => { begin = resolve; });
    this.pending = current;
    begin(this.execute(task));
    return current;
  }

  private async execute(task: () => Promise<void>): Promise<void> {
    try {
      await task();
    } finally {
      this.pending = undefined;
    }
  }

  /** The caller admits the first claim. Recheck admission after each await,
   * and stop once a complete rotation finds no work. */
  async poll(limit: number, canContinue: () => boolean, claim: (tenant: T) => Promise<unknown>): Promise<void> {
    let idle = 0;
    for (let index = 0; index < limit; index++) {
      if (index > 0 && !canContinue()) break;
      const tenant = this.tenants[this.cursor]!;
      this.cursor = (this.cursor + 1) % this.tenants.length;
      if (await claim(tenant)) {
        this.processed++;
        idle = 0;
      } else if (++idle === this.tenants.length) {
        break;
      }
    }
  }
}
