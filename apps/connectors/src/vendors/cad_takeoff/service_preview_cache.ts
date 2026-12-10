import {prepareCadDwgProducerScope} from "./bridge_dwg_producer_scope.js";
import { createHash } from "node:crypto";
import { createReadStream, type Stats } from "node:fs";
import { stat } from "node:fs/promises";
import { extname, resolve } from "node:path";
import type { CadBridgeRequest } from "./bridge_contract.js";
import { cadDwgToolchainFiles, cadDwgToolchainIdentity } from "./bridge_dwg_toolchain.js";
import { cadExecutionContext, cadExecutionRemainingMs, cadExecutionRequest, waitForCadExecution } from "./bridge_execution.js";
import type { CadTakeoffConnectorServiceConfig } from "./service_config.js";

interface Pending<T> {
  controller: AbortController;
  promise: Promise<T>;
  subscribers: number;
  finished: boolean;
}

/** Pending work owns its execution context; completed values alone enter the LRU. */
export class CadExecutionCache<T> {
  private readonly pending = new Map<string, Pending<T>>();
  private readonly completed = new Map<string, { value: T; bytes: number; expiresAt: number }>();
  private bytes = 0;

  constructor(private readonly options: {
    timeoutMs: number; ttlMs: number; maxEntries: number; maxBytes: number; maxPending: number;
    sizeOf: (value: T) => number;
    cacheable: (value: T) => boolean;
    /** Resource owners release evicted values and work completed after cancellation. */
    onEvict?: (value: T) => void;
  }) {}

  /** Completed-only lookup: never starts or joins a producer. Internal owner references only. */
  peekCompleted(key: string, caller: CadBridgeRequest): T | undefined {
    cadExecutionRemainingMs(caller);
    const hit = this.completed.get(key);
    if (!hit) return undefined;
    if (hit.expiresAt <= Date.now()) { this.evict(key); return undefined; }
    this.completed.delete(key); this.completed.set(key, hit);
    return hit.value;
  }

  async get(key: string, caller: CadBridgeRequest, invoke: (execution: CadBridgeRequest) => Promise<T>): Promise<T> {
    cadExecutionRemainingMs(caller);
    for (const [cachedKey, entry] of this.completed) {
      if (entry.expiresAt <= Date.now()) this.evict(cachedKey);
    }
    const hit = this.completed.get(key);
    if (hit) {
      this.completed.delete(key); this.completed.set(key, hit);
      return await waitForCadExecution(Promise.resolve(hit.value), caller);
    }
    let task = this.pending.get(key);
    if (task?.controller.signal.aborted) {
      // Keep the slot until the old producer closes; do not overlap its replacement.
      await waitForCadExecution(task.promise.then(() => undefined, () => undefined), caller);
      return await this.get(key, caller, invoke);
    }
    if (!task) {
      if (this.pending.size >= this.options.maxPending) throw new Error("CAD preview queue is full; retry later.");
      const controller = new AbortController();
      // A subscriber's disconnect or short deadline must not become the producer's.
      const execution = cadExecutionContext.exit(() => cadExecutionRequest({
        ...caller, signal: controller.signal, deadlineAt: undefined
      }, this.options.timeoutMs));
      task = { controller, subscribers: 0, finished: false, promise: undefined! };
      const current = task;
      const timer = setTimeout(() => controller.abort(), cadExecutionRemainingMs(execution));
      current.promise = Promise.resolve().then(() => cadExecutionContext.run(execution, () => {
        cadExecutionRemainingMs(execution);
        return invoke(execution);
      })).then(value => {
        try { cadExecutionRemainingMs(execution); }
        catch (error) { this.options.onEvict?.(value); throw error; }
        if (this.options.cacheable(value)) this.retain(key, value);
        return value;
      }).finally(() => {
        clearTimeout(timer); current.finished = true;
        if (this.pending.get(key) === current) this.pending.delete(key);
      });
      // All subscribers may leave before the producer's close/rejection arrives.
      void current.promise.catch(() => undefined);
      this.pending.set(key, current);
    }
    const subscribed = task;
    subscribed.subscribers++;
    try { return await waitForCadExecution(subscribed.promise, caller); }
    finally {
      subscribed.subscribers--;
      if (!subscribed.finished && subscribed.subscribers === 0) subscribed.controller.abort();
    }
  }

  private retain(key: string, value: T): void {
    const bytes = this.options.sizeOf(value);
    if (!Number.isFinite(bytes) || bytes < 0 || bytes > this.options.maxBytes) return;
    this.evict(key);
    this.completed.set(key, { value, bytes, expiresAt: Date.now() + this.options.ttlMs });
    this.bytes += bytes;
    while (this.completed.size > this.options.maxEntries || this.bytes > this.options.maxBytes) {
      this.evict(this.completed.keys().next().value!);
    }
  }

  invalidate(key: string, value: T): void {
    if (this.completed.get(key)?.value === value) this.evict(key);
  }

  private evict(key: string): void {
    const entry = this.completed.get(key);
    if (entry) { this.bytes -= entry.bytes; this.completed.delete(key); this.options.onEvict?.(entry.value); }
  }
}

export function cadPreviewPendingLimit(config: CadTakeoffConnectorServiceConfig): number {
  return (config.maxConcurrentBridges ?? 3) + (config.maxQueuedRequests ?? 32);
}

export interface CadPreviewIdentity { sourceSha256: string; runtimeSha256: string }

/** Share bounded file hashing without giving the first HTTP caller ownership. */
export function createCadPreviewIdentity(config: CadTakeoffConnectorServiceConfig) {
  const producerProfile=config.ac1018InlineProducer?Object.freeze({...config.ac1018InlineProducer}):undefined;
  const digests = new CadExecutionCache<string>({ timeoutMs: config.timeoutMs, ttlMs: 30 * 60_000,
    maxEntries: 128, maxBytes: 128 * 64, maxPending: cadPreviewPendingLimit(config) * 2,
    sizeOf: value => Buffer.byteLength(value), cacheable: () => true });
  const signature = (info: Stats) => `${info.dev}:${info.ino}:${info.size}:${info.mtimeMs}:${info.ctimeMs}`;
  const fileSignature = async (path: string, execution: CadBridgeRequest) => {
    const info = await waitForCadExecution(stat(path), execution);
    if (!info.isFile()) throw new Error("CAD source or toolchain component is not a regular file.");
    return signature(info);
  };
  const fileDigest = async (path: string, execution: CadBridgeRequest) => {
    const before = await fileSignature(path, execution);
    return await digests.get(JSON.stringify(["file", path, before]), execution, async shared => {
      const hash = createHash("sha256");
      for await (const chunk of createReadStream(path, { signal: shared.signal })) {
        cadExecutionRemainingMs(shared); hash.update(chunk);
      }
      if (await fileSignature(path, shared) !== before) throw new Error("CAD source or toolchain changed while hashing.");
      return hash.digest("hex");
    });
  };
  const toolchainSignature = async (execution: CadBridgeRequest) => JSON.stringify(await Promise.all(
    cadDwgToolchainFiles(config.dwgreadPath!, config.nativeRuntimePath).map(async (path, index) => {
      try { return [resolve(path), await fileSignature(path, execution)]; }
      catch (error) {
        if (index < 2 || (error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
        return [resolve(path), "absent"];
      }
    })
  ));
  const runtimeDigest = async (relativePath: string, execution: CadBridgeRequest) => {
    if (extname(relativePath).toLowerCase() !== ".dwg" || !config.dwgreadPath)
      return await fileDigest(config.nativeRuntimePath, execution);
    const before = await toolchainSignature(execution);
    return await digests.get(JSON.stringify(["dwg-toolchain", before]), execution, async shared => {
      const digest = await cadDwgToolchainIdentity(config.dwgreadPath!, config.nativeRuntimePath, shared);
      if (await toolchainSignature(shared) !== before) throw new Error("CAD toolchain changed while hashing.");
      return digest;
    });
  };
  return async (relativePath: string, execution: CadBridgeRequest): Promise<CadPreviewIdentity> => {
    const [sourceSha256, runtimeSha256] = await waitForCadExecution(Promise.all([
      fileDigest(resolve(config.sourceRoot!, relativePath), execution), runtimeDigest(relativePath, execution)
    ]), execution);
    const scope=await prepareCadDwgProducerScope(producerProfile,resolve(config.sourceRoot!,relativePath),
      {...execution,sourceRoot:config.sourceRoot!,file:relativePath},runtimeSha256,sourceSha256);
    return { sourceSha256, runtimeSha256:scope.runtimeSha256 };
  };
}

export function assertCadPreviewIdentity(before: CadPreviewIdentity, after: CadPreviewIdentity): void {
  if (before.sourceSha256 !== after.sourceSha256 || before.runtimeSha256 !== after.runtimeSha256)
    throw new Error("CAD source or toolchain changed during preview; retry with the current drawing.");
}
