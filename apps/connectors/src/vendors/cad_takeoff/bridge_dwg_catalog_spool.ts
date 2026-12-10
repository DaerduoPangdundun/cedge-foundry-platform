import { spawn, type ChildProcessByStdio } from "node:child_process";
import { createReadStream, createWriteStream, type WriteStream } from "node:fs";
import { realpath, lstat, mkdtemp, rm } from "node:fs/promises";
import { join, dirname, basename, resolve } from "node:path";
import { once } from "node:events";
import type { Readable } from "node:stream";
import type { CadBridgeRequest } from "./bridge_contract.js";
import { cadExecutionRequest, cadExecutionRemainingMs } from "./bridge_execution.js";
import { prepareCadSourceIndexBinding, cadSourceIndexEnvironment, type CadSourceIndexProducerOptions } from "./bridge_dwg_source_index_binding.js";
import type { SourceObjectObservationPort } from "./bridge_dwg_source_object_observer.js";

export interface CadCatalogParserPort<T> {
  push(chunk: Buffer): void;
  finish(): T;
}
export interface CadCatalogSourceContext {
  request: CadBridgeRequest;
  /** Recheck the caller's original source SHA; never replace that expected pin. */
  assertSource: () => Promise<void>;
  /** Internal qualified-producer profile; never taken from a client DTO. */
  sourceObjectIndex?: CadSourceIndexProducerOptions;
}
export interface CadCatalogSpoolOptions<T> extends CadCatalogSourceContext {
  command: string;
  args: string[];
  timeoutMs: number;
  maximumStreamBytes: number;
  createParser: (observer?: SourceObjectObservationPort) => CadCatalogParserPort<T>;
  onPhase?: (phase: string, elapsedMs: number) => void;
}
type CatalogChild = ChildProcessByStdio<null, Readable, Readable>;
type CloseResult = { code: number | null; signal: NodeJS.Signals | null };
const asError = (error: unknown): Error => error instanceof Error ? error : new Error(String(error));

/** Separate the reader's DWG graph lifetime from retained JS catalog collections. */
export async function readCadCatalogThroughSpool<T>(options: CadCatalogSpoolOptions<T>): Promise<T> {
  if (typeof options.assertSource !== "function") throw new Error("A real CAD source SHA assertion is required.");
  const request = cadExecutionRequest(options.request, options.timeoutMs);
  const check = () => cadExecutionRemainingMs(request);
  if (!request.artifactRoot) throw new Error("Trusted CAD artifactRoot is required.");
  check(); await options.assertSource(); check();
  const requestedRoot = resolve(request.artifactRoot);
  const root = await realpath(requestedRoot), rootIdentity = await lstat(requestedRoot);
  if (!rootIdentity.isDirectory() || rootIdentity.isSymbolicLink()) throw new Error("CAD artifactRoot must be a real directory.");
  const owned = await mkdtemp(join(root, ".cad-catalog-spool-")), file = join(owned, "catalog.minjson");
  const ownedCanonical = await realpath(owned), ownedIdentity = await lstat(owned);
  const cleanupOwned = async () => {
    const nowRoot = await lstat(requestedRoot), nowOwned = await lstat(owned);
    if (!nowRoot.isDirectory() || nowRoot.isSymbolicLink() || nowRoot.dev !== rootIdentity.dev || nowRoot.ino !== rootIdentity.ino || await realpath(requestedRoot) !== root
      || !nowOwned.isDirectory() || nowOwned.isSymbolicLink() || nowOwned.dev !== ownedIdentity.dev || nowOwned.ino !== ownedIdentity.ino || await realpath(owned) !== ownedCanonical
      || dirname(ownedCanonical) !== root || !/^\.cad-catalog-spool-[A-Za-z0-9]{6}$/u.test(basename(ownedCanonical))) {
      throw new Error("CAD catalog spool cleanup identity changed; refuse recursive deletion.");
    }
    await rm(ownedCanonical, { recursive: true });
  };
  let child: CatalogChild | undefined, writer: WriteStream | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined, escalation: ReturnType<typeof setTimeout> | undefined;
  let abort: (() => void) | undefined, closed: Promise<CloseResult> | undefined, closeResult: CloseResult | undefined;
  let bytes = 0, stderr = "", failure: Error | undefined;
  let sourceIndex:Awaited<ReturnType<typeof prepareCadSourceIndexBinding>>|undefined;
  let readyToReturn=false;
  const stop = (error: Error) => {
    if (failure) return;
    failure = error;
    if (child && !closeResult) {
      child.kill("SIGTERM");
      escalation = setTimeout(() => child?.kill("SIGKILL"), 2_000);
      escalation.unref();
    }
  };
  try {
    if (await realpath(requestedRoot) !== root) throw new Error("CAD artifactRoot changed.");
    check();
    sourceIndex = options.sourceObjectIndex
      ? await prepareCadSourceIndexBinding(options.sourceObjectIndex, options.command, options.args, ownedCanonical, request) : undefined;
    check();
    const produceStarted = options.onPhase ? performance.now() : 0;
    child = spawn(sourceIndex?.command ?? options.command, sourceIndex?.args ?? options.args, { stdio: ["ignore", "pipe", "pipe"], windowsHide: true, env: sourceIndex?.env ?? cadSourceIndexEnvironment() });
    closed = new Promise<CloseResult>((done) => {
      child!.once("error", (error) => { failure ??= error; });
      child!.once("close", (code, signal) => { closeResult = { code, signal }; done(closeResult); });
    });
    child.stderr.on("data", (chunk: Buffer) => {
      if (Buffer.byteLength(stderr) < 32_768) stderr += Buffer.from(chunk).subarray(0, 32_768 - Buffer.byteLength(stderr)).toString("utf8");
    });
    abort = () => stop(new Error("CAD execution cancelled."));
    request.signal?.addEventListener("abort", abort, { once: true });
    timer = setTimeout(() => stop(new Error(`CAD bridge timed out after ${options.timeoutMs} ms.`)), check());
    if (request.signal?.aborted) abort();
    writer = createWriteStream(file, { flags: "wx", mode: 0o600, highWaterMark: 64 * 1024 });
    writer.on("error", (error) => stop(error));
    try {
      for await (const chunk of child.stdout) {
        if (failure) throw failure;
        check(); bytes += chunk.length;
        if (bytes > options.maximumStreamBytes) throw new Error(`LibreDWG source catalog stream exceeded ${options.maximumStreamBytes} bytes.`);
        if (!writer.write(chunk)) await once(writer, "drain");
      }
      writer.end(); await once(writer, "finish");
    } catch (error) { stop(asError(error)); writer.destroy(); child.stdout.resume(); }
    const outcome = await closed;
    if (failure) throw failure;
    check(); await options.assertSource(); check();
    if (outcome.signal || outcome.code !== 0) throw new Error(stderr.trim() || `LibreDWG source catalog extraction exited with code ${outcome.code}.`);
    options.onPhase?.("catalog-producer-spool", performance.now() - produceStarted);
    const prepareStarted = options.onPhase ? performance.now() : 0;
    const observer = await sourceIndex?.readAfterProducer(); check();
    options.onPhase?.("catalog-prepare-evidence", performance.now() - prepareStarted);
    const parseStarted = options.onPhase ? performance.now() : 0;
    const parser = options.createParser(observer);
    for await (const chunk of createReadStream(file, { highWaterMark: 64 * 1024 })) {
      check(); parser.push(chunk as Buffer); check();
    }
    check(); const records = parser.finish(); check();
    options.onPhase?.("catalog-parse", performance.now() - parseStarted);
    const verifyStarted = options.onPhase ? performance.now() : 0;
    await sourceIndex?.finish(records); check(); await options.assertSource(); check();
    options.onPhase?.("catalog-verify-evidence", performance.now() - verifyStarted);
    readyToReturn=true;return records;
  } finally {
    clearTimeout(timer);
    if (abort) request.signal?.removeEventListener("abort", abort);
    if (child && !closeResult) {
      stop(new Error("CAD catalog spool cleanup."));
      child.stdout.resume(); child.stderr.resume(); await closed;
    }
    clearTimeout(escalation); writer?.destroy();
    if (writer && !writer.closed) await once(writer, "close").catch(() => undefined);
    try{
      await cleanupOwned();
      if(readyToReturn)sourceIndex?.complete();
      else sourceIndex?.revoke();
    }catch(error){sourceIndex?.revoke();throw error;}
  }
}
