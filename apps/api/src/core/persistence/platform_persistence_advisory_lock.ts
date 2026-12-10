export const DEFAULT_PLATFORM_ADVISORY_LOCK_TIMEOUT_MS = 10_000;
export const DEFAULT_PLATFORM_ADVISORY_LOCK_QUEUE_CAPACITY = 64;
export const DEFAULT_PLATFORM_ADVISORY_LOCK_RESERVED_POOL_CONNECTIONS = 2;
const MAX_PLATFORM_ADVISORY_LOCK_TIMEOUT_MS = 60_000;

export interface PlatformPersistenceAdvisoryLockOptions {
  timeoutMs?: number;
}

export interface PlatformPersistenceAdvisoryLockSummary {
  scope: "process";
  active: number;
  waiting: number;
  acquired: number;
  timedOut: number;
  failed: number;
  rejected: number;
  queueCapacity: number;
  connectionSlotsActive: number;
  connectionSlotsWaiting: number;
  connectionSlotCapacity: number;
  reservedPoolConnections: number;
  averageWaitMs: number;
  maxWaitMs: number;
}

export class PlatformPersistenceAdvisoryLockTimeoutError extends Error {
  readonly status = 503;
  readonly code = "PERSISTENCE_ADVISORY_LOCK_TIMEOUT";
  readonly retryable = true;

  constructor(
    readonly timeoutMs: number,
    readonly waitedMs: number
  ) {
    super(`persistence advisory lock was not acquired within ${timeoutMs}ms`);
    this.name = "PlatformPersistenceAdvisoryLockTimeoutError";
  }
}

export class PlatformPersistenceAdvisoryLockOverloadError extends Error {
  readonly status = 503;
  readonly code = "PERSISTENCE_ADVISORY_LOCK_OVERLOADED";
  readonly retryable = true;

  constructor(
    readonly queueCapacity: number,
    readonly queued: number
  ) {
    super(`persistence advisory lock queue capacity ${queueCapacity} was reached`);
    this.name = "PlatformPersistenceAdvisoryLockOverloadError";
  }
}

export function platformAdvisoryLockTimeoutMs(options: PlatformPersistenceAdvisoryLockOptions = {}): number {
  const candidate = options.timeoutMs;
  if (typeof candidate !== "number" || !Number.isFinite(candidate)) {
    return DEFAULT_PLATFORM_ADVISORY_LOCK_TIMEOUT_MS;
  }
  return Math.max(0, Math.min(Math.trunc(candidate), MAX_PLATFORM_ADVISORY_LOCK_TIMEOUT_MS));
}

export class PlatformPersistenceAdvisoryLockMetrics {
  private active = 0;
  private waiting = 0;
  private acquired = 0;
  private timedOut = 0;
  private failed = 0;
  private rejected = 0;
  private totalWaitMs = 0;
  private maxWaitMs = 0;

  waitStarted(): void {
    this.waiting += 1;
  }

  lockAcquired(waitedMs: number): void {
    this.waiting = Math.max(0, this.waiting - 1);
    this.active += 1;
    this.acquired += 1;
    this.recordWait(waitedMs);
  }

  lockTimedOut(waitedMs: number): void {
    this.waiting = Math.max(0, this.waiting - 1);
    this.timedOut += 1;
    this.recordWait(waitedMs);
  }

  lockFailed(waitedMs: number): void {
    this.waiting = Math.max(0, this.waiting - 1);
    this.failed += 1;
    this.recordWait(waitedMs);
  }

  lockRejected(waitedMs: number): void {
    this.waiting = Math.max(0, this.waiting - 1);
    this.rejected += 1;
    this.recordWait(waitedMs);
  }

  lockReleased(): void {
    this.active = Math.max(0, this.active - 1);
  }

  snapshot(
    queueCapacity = DEFAULT_PLATFORM_ADVISORY_LOCK_QUEUE_CAPACITY,
    connectionSlots: PlatformPersistenceAdvisoryLockConnectionSlotSummary = {
      active: 0,
      waiting: 0,
      capacity: 0,
      reservedPoolConnections: 0
    }
  ): PlatformPersistenceAdvisoryLockSummary {
    const completed = this.acquired + this.timedOut + this.failed + this.rejected;
    return {
      scope: "process",
      active: this.active,
      waiting: this.waiting,
      acquired: this.acquired,
      timedOut: this.timedOut,
      failed: this.failed,
      rejected: this.rejected,
      queueCapacity,
      connectionSlotsActive: connectionSlots.active,
      connectionSlotsWaiting: connectionSlots.waiting,
      connectionSlotCapacity: connectionSlots.capacity,
      reservedPoolConnections: connectionSlots.reservedPoolConnections,
      averageWaitMs: completed ? Math.round(this.totalWaitMs / completed) : 0,
      maxWaitMs: this.maxWaitMs
    };
  }

  private recordWait(waitedMs: number): void {
    const normalized = Math.max(0, Math.trunc(waitedMs));
    this.totalWaitMs += normalized;
    this.maxWaitMs = Math.max(this.maxWaitMs, normalized);
  }
}

export interface PlatformPersistenceAdvisoryLockPermit {
  release(): void;
}

export interface PlatformPersistenceAdvisoryLockConnectionSlotSummary {
  active: number;
  waiting: number;
  capacity: number;
  reservedPoolConnections: number;
}

interface PlatformPersistenceAdvisoryLockConnectionWaiter {
  settled: boolean;
  timeoutHandle?: ReturnType<typeof setTimeout>;
  resolve(permit: PlatformPersistenceAdvisoryLockPermit): void;
  reject(error: Error): void;
}

export function platformAdvisoryLockConnectionSlotCapacity(
  poolCapacity: number,
  reservedPoolConnections = DEFAULT_PLATFORM_ADVISORY_LOCK_RESERVED_POOL_CONNECTIONS
): number {
  const normalizedPoolCapacity = Math.max(1, Math.trunc(poolCapacity));
  const normalizedReserve = Math.max(
    0,
    Math.min(Math.trunc(reservedPoolConnections), normalizedPoolCapacity - 1)
  );
  return normalizedPoolCapacity - normalizedReserve;
}

export class PlatformPersistenceAdvisoryLockConnectionAdmission {
  private active = 0;
  private readonly waiters: PlatformPersistenceAdvisoryLockConnectionWaiter[] = [];
  private closed = false;
  private readonly drainWaiters: (() => void)[] = [];

  constructor(
    readonly capacity: number,
    readonly queueCapacity = DEFAULT_PLATFORM_ADVISORY_LOCK_QUEUE_CAPACITY,
    readonly reservedPoolConnections = DEFAULT_PLATFORM_ADVISORY_LOCK_RESERVED_POOL_CONNECTIONS
  ) {
    if (!Number.isInteger(capacity) || capacity < 1) {
      throw new Error("persistence advisory lock connection capacity must be a positive integer");
    }
  }

  snapshot(): PlatformPersistenceAdvisoryLockConnectionSlotSummary {
    return {
      active: this.active,
      waiting: this.waiters.length,
      capacity: this.capacity,
      reservedPoolConnections: this.reservedPoolConnections
    };
  }

  close(): void {
    this.closed = true;
    for (const waiter of this.waiters.splice(0)) {
      waiter.settled = true;
      if (waiter.timeoutHandle) clearTimeout(waiter.timeoutHandle);
      waiter.reject(new Error("Persistence connection admission is closed"));
    }
  }

  async drained(): Promise<void> {
    if (this.active === 0) return;
    await new Promise<void>(resolve => this.drainWaiters.push(resolve));
  }

  async enter(timeoutMs: number): Promise<PlatformPersistenceAdvisoryLockPermit> {
    if (this.closed) throw new Error("Persistence connection admission is closed");
    if (this.active < this.capacity) {
      this.active += 1;
      return this.permit();
    }
    if (this.waiters.length >= this.queueCapacity) {
      throw new PlatformPersistenceAdvisoryLockOverloadError(this.queueCapacity, this.waiters.length);
    }
    return await new Promise<PlatformPersistenceAdvisoryLockPermit>((resolve, reject) => {
      const waiter: PlatformPersistenceAdvisoryLockConnectionWaiter = {
        settled: false,
        resolve,
        reject
      };
      waiter.timeoutHandle = setTimeout(() => {
        if (waiter.settled) return;
        waiter.settled = true;
        const index = this.waiters.indexOf(waiter);
        if (index >= 0) this.waiters.splice(index, 1);
        reject(new PlatformPersistenceAdvisoryLockTimeoutError(timeoutMs, timeoutMs));
      }, timeoutMs);
      this.waiters.push(waiter);
    });
  }

  private permit(): PlatformPersistenceAdvisoryLockPermit {
    let released = false;
    return {
      release: () => {
        if (released) return;
        released = true;
        this.active = Math.max(0, this.active - 1);
        this.admitNext();
        if (this.active === 0) for (const resolve of this.drainWaiters.splice(0)) resolve();
      }
    };
  }

  private admitNext(): void {
    while (this.active < this.capacity) {
      const waiter = this.waiters.shift();
      if (!waiter) return;
      if (waiter.settled) continue;
      waiter.settled = true;
      if (waiter.timeoutHandle) clearTimeout(waiter.timeoutHandle);
      this.active += 1;
      waiter.resolve(this.permit());
    }
  }
}

export class PlatformPersistenceAdvisoryLockAdmission {
  private readonly tails = new Map<string, Promise<void>>();
  private queued = 0;

  constructor(readonly queueCapacity = DEFAULT_PLATFORM_ADVISORY_LOCK_QUEUE_CAPACITY) {}

  async enter(key: string, timeoutMs: number): Promise<PlatformPersistenceAdvisoryLockPermit> {
    const previous = this.tails.get(key);
    if (previous && this.queued >= this.queueCapacity) {
      throw new PlatformPersistenceAdvisoryLockOverloadError(this.queueCapacity, this.queued);
    }
    let releaseCurrent!: () => void;
    const current = new Promise<void>((resolve) => {
      releaseCurrent = resolve;
    });
    const pending = (previous ?? Promise.resolve()).catch(() => undefined).then(() => current);
    this.tails.set(key, pending);
    if (previous) this.queued += 1;

    let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
    const admitted = await Promise.race([
      (previous ?? Promise.resolve()).catch(() => undefined).then(() => true),
      new Promise<boolean>((resolve) => {
        timeoutHandle = setTimeout(() => resolve(false), timeoutMs);
      })
    ]);
    if (timeoutHandle) clearTimeout(timeoutHandle);
    if (previous) this.queued = Math.max(0, this.queued - 1);
    if (!admitted) {
      releaseCurrent();
      if (this.tails.get(key) === pending) this.tails.delete(key);
      throw new PlatformPersistenceAdvisoryLockTimeoutError(timeoutMs, timeoutMs);
    }

    let released = false;
    return {
      release: () => {
        if (released) return;
        released = true;
        releaseCurrent();
        if (this.tails.get(key) === pending) this.tails.delete(key);
      }
    };
  }
}
