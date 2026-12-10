import {AsyncLocalStorage} from "node:async_hooks";
import type pg from "pg";

interface Lease {
  client: pg.PoolClient;
  active: boolean;
  tail: Promise<void>;
  children: Set<Promise<unknown>>;
}
interface Scope {lease: Lease; keys: ReadonlySet<string>; active: boolean}

/** Private physical-client ownership only. Authority reads keep their original pool/tenant path. */
export class PlatformPostgresPoolOwner {
  private readonly scope = new AsyncLocalStorage<Scope>();
  private readonly batch = new AsyncLocalStorage<Lease>();
  private readonly damaged = new WeakMap<pg.PoolClient, Error>();

  current(): pg.PoolClient | undefined {
    const scope = this.scope.getStore();
    if (!scope) return undefined;
    if (!scope.active || !scope.lease.active)
      throw new Error("PostgreSQL advisory callback has ended");
    if (this.damaged.has(scope.lease.client)) throw this.damaged.get(scope.lease.client)!;
    return scope.lease.client;
  }

  heldKeys(): ReadonlySet<string> { this.current(); return this.scope.getStore()?.keys ?? new Set(); }

  assertOutsideBatch(): void {
    if (this.batch.getStore()) throw new Error("PostgreSQL write batch cannot reenter its physical client");
  }

  async transaction<T>(client: pg.PoolClient, task: () => Promise<T>): Promise<T> {
    this.assertOutsideBatch();
    return this.batch.run({client, active: true, tail: Promise.resolve(), children: new Set()}, task);
  }

  markDamaged(client: pg.PoolClient, error: unknown): void {
    this.damaged.set(client, error instanceof Error ? error : new Error(String(error)));
  }
  damage(client: pg.PoolClient): Error | undefined { return this.damaged.get(client); }

  /** A client can run only one transaction/lock query at a time. Sibling calls queue; recursion fails. */
  async serialize<T>(task: (client: pg.PoolClient) => Promise<T>, transaction = false): Promise<T> {
    this.assertOutsideBatch();
    const client = this.current();
    if (!client) throw new Error("PostgreSQL advisory client ownership is missing");
    const lease = this.scope.getStore()!.lease;
    const result = lease.tail.then(async () => {
      if (!lease.active) throw new Error("PostgreSQL advisory client has been released");
      const damage = this.damage(client); if (damage) throw damage;
      return transaction ? this.batch.run(lease, () => task(client)) : task(client);
    });
    lease.tail = result.then(() => undefined, () => undefined);
    return result;
  }

  async run<T>(client: pg.PoolClient, keys: readonly string[], task: () => Promise<T>): Promise<T> {
    this.assertOutsideBatch();
    const parent = this.scope.getStore();
    if (parent) {
      if (this.current() !== client) throw new Error("PostgreSQL advisory client ownership changed");
      const scope: Scope = {lease: parent.lease, keys: new Set([...parent.keys, ...keys]), active: true};
      const result = this.scope.run(scope, async () => { try { return await task(); } finally { scope.active = false; } });
      parent.lease.children.add(result);
      void result.then(() => parent.lease.children.delete(result), () => parent.lease.children.delete(result));
      return result;
    }
    const lease: Lease = {client, active: true, tail: Promise.resolve(), children: new Set()};
    const scope: Scope = {lease, keys: new Set(keys), active: true};
    try { return await this.scope.run(scope, task); }
    finally {
      scope.active = false;
      // Detached work already admitted must finish before unlock/release; late inherited contexts fail.
      while (lease.children.size) await Promise.allSettled([...lease.children]);
      await lease.tail;
      lease.active = false;
    }
  }
}
