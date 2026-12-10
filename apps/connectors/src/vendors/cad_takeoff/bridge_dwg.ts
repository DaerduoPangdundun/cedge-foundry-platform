import {readBoundCadRegularFile} from "./bridge_file_identity.js";
import type {CadCatalogSourceContext} from "./bridge_dwg_catalog_spool.js";
import {writeCadClassCatalog} from "./bridge_dwg_catalog_writer.js";
import {promoteCadDwgArtifactExclusive as promoteExclusive} from "./bridge_dwg_artifact_promotion.js";
import {prepareCadDwgProducerScope} from "./bridge_dwg_producer_scope.js";
import { runCadCommand, cadCommandMustNotFallback } from "./bridge_command.js";
import {indexedClassCatalogAdmission} from "./bridge_dwg_source_class_inventory.js";
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { createReadStream, type Stats } from "node:fs";
import { availableParallelism } from "node:os";
import { copyFile, mkdir, open, readFile, realpath, lstat, rm, stat, writeFile } from "node:fs/promises";
import {inspectCanonicalBlockInventory} from "./bridge_dwg_canonical_blocks.js";
import {readCadAc1018InlineSourceCatalog,type CadAc1018ProducerProfile} from "./bridge_dwg_ac1018_profile.js";
import { basename, dirname, extname, isAbsolute, relative, resolve, sep } from "node:path";
import type { CadBridgeDispatch, CadBridgeRequest } from "./bridge_contract.js";
import type { CadNativePreviewPreparation } from "./bridge_preview_sessions.js";
import { BuildingModelError } from "./modeling/contract.js";
import {
  EMPTY_DWG_SOURCE_CATALOG_SCHEMA,
  LIBREDWG_CLASS_CATALOG_SCHEMA,
  readLibreDwgCatalogRecords,
  readLibreDwgCatalogRecordsAndWriteDxf,
  type LibreDwgCatalogRecords,
  type LibreDwgClassCatalog
} from "./bridge_dwg_class_catalog.js";
import { createLimitedDispatch } from "./bridge_process.js";
import { KeyedSingleFlight } from "./bridge_single_flight.js";
import { cadExecutionRemainingMs, normalizeCadSourceDisplayRequest, waitForCadExecution } from "./bridge_execution.js";
import { cadDwgToolchainIdentity } from "./bridge_dwg_toolchain.js";
import { libreDwgOutputPath } from "./bridge_dwg_paths.js";
import {
  copyDxfWithEof,
  inspectCanonicalDxfShape,
  writeHybridCanonicalDxf
} from "./bridge_dwg_canonical_repair.js";

export interface CadNativeDwgDispatchOptions {
  /** Trusted constructor configuration; never populate from a request DTO. */
  ac1018InlineProducer?: CadAc1018ProducerProfile;
  native: CadBridgeDispatch;
  prepareNativePreview?: (request: CadBridgeRequest) => CadNativePreviewPreparation | undefined;
  nativeExecutablePath: string;
  timeoutMs: number;
  maxOutputBytes?: number;
  maxConcurrentConversions?: number;
  maxQueuedRequests?: number;
  onPhase?: (timing: { phase: string; file: string; operation: string; elapsedMs: number }) => void;
}

const DEFAULT_MAX_OUTPUT_BYTES = 8 * 1024 * 1024;
const DEFAULT_MAX_CONCURRENT_CONVERSIONS = 3;

/**
 * Converts DWG through external GNU LibreDWG, normalizes its byte stream with
 * the native executable, and sends only canonical DXF to C++.
 */
export function createCadNativeDwgDispatch(
  options: CadNativeDwgDispatchOptions
): CadBridgeDispatch {
  const ac1018Profile = options.ac1018InlineProducer ? Object.freeze({...options.ac1018InlineProducer}) : undefined;
  const canonicalizationFlights = new KeyedSingleFlight();
  const concurrency = Math.max(1, Math.floor(options.maxConcurrentConversions ?? DEFAULT_MAX_CONCURRENT_CONVERSIONS));
  const invoke: CadBridgeDispatch = async (request) => {
    const reportPhase = options.onPhase && ((phase: string, elapsedMs: number) =>
      options.onPhase?.({ phase, file: request.file ?? "", operation: request.operation, elapsedMs }));
    const measure = async <T>(phase: string, action: () => Promise<T>): Promise<T> => {
      if (!reportPhase) return action();
      const started = performance.now();
      try { return await action(); }
      finally { reportPhase(phase, performance.now() - started); }
    };
    if (!request.file || extname(request.file).toLowerCase() !== ".dwg") {
      throw new Error("Native DWG dispatch requires a relative .dwg source file.");
    }
    if (!request.dwgreadPath) {
      throw new Error("DWG input requires CAD_CONNECTOR_DWGREAD_PATH pointing to GNU LibreDWG dwgread.");
    }
    const sourceRoot = await realpath(request.sourceRoot);
    if (isAbsolute(request.file)) throw new Error("CAD source file must be relative to sourceRoot.");
    const source = await realpath(resolve(sourceRoot, request.file));
    if (!governedPath(sourceRoot, source) || !(await stat(source)).isFile()) {
      throw new Error("DWG source escaped its governed root or is not a file.");
    }
    const sourceSha256 = await measure("source-identity", () => sha256File(source, request));
    const baseToolchain = await measure("toolchain-identity", () =>
      cadDwgToolchainIdentity(request.dwgreadPath!, options.nativeExecutablePath, request));
    const producerScope = await prepareCadDwgProducerScope(ac1018Profile,source,request,baseToolchain,sourceSha256);
    const selectedProfile = producerScope.prepared;
    const toolchain = producerScope.runtimeSha256;
    const privateQuantityOutput = request.dwgCanonicalCacheRoot !== undefined;
    const cacheParent = request.dwgCanonicalCacheRoot ?? request.artifactRoot;
    await mkdir(cacheParent, { recursive: true });
    const artifactRoot = await realpath(cacheParent);
    if (privateQuantityOutput) {
      const output = await realpath(request.artifactRoot);
      if (request.operation !== "extract" || request.completeQuantityExport !== true ||
          output !== resolve(request.artifactRoot) || dirname(output) !== artifactRoot ||
          !basename(output).startsWith("_complete_quantity_")) {
        throw new Error("DWG quantity output is outside its governed source cache.");
      }
    }
    const artifactRootIdentity = await lstat(artifactRoot);
    if (!artifactRootIdentity.isDirectory() || artifactRootIdentity.isSymbolicLink()) throw new Error("DWG artifact root is not a real directory.");
    const cacheRootCandidate = resolve(artifactRoot, "_normalized_dxf");
    if (!governedPath(artifactRoot, cacheRootCandidate)) {
      throw new Error("DWG canonical cache escaped its governed artifact root.");
    }
    await mkdir(cacheRootCandidate, { recursive: true });
    const cacheRoot = await realpath(cacheRootCandidate);
    if (cacheRoot !== cacheRootCandidate) throw new Error("DWG canonical cache identity changed.");
    // v36 retains the input version in both converter fallbacks.
    // v35 isolates explicit partial-only indexed-class admission from v34.
    // v33 carries class-bound MPOLYGON retained source bits to the C++ decoder.
    // Historical v31 pairs can omit that evidence despite valid file hashes.
    // Legacy class counts are explicitly unavailable instead of asserted zero.
    // v26 can carry an empty catalog despite valid hashes; older pairs also
    // predate polyline fidelity and legacy-codepage repairs.
    // Retain the fail-closed source catalog and native staged-pair validation.
    // Keep the basename short for Windows/LibreDWG path limits while retaining
    // the complete source and toolchain fingerprints in its digest.
    const cacheName = `${createHash("sha256").update(`${sourceSha256}\u0000${toolchain}`).digest("hex")}${selectedProfile ? ".ac1018-inline.v1" : ".v36"}`;
    const target = resolve(cacheRoot, `${cacheName}.dxf`);
    const classCatalogTarget = resolve(cacheRoot, `${cacheName}.classes.json`);
    let targetReady = await regularNonemptyFile(target) &&
      await regularNonemptyFile(classCatalogTarget);
    const diagnostics: string[] = [];
    let coldResponse: Awaited<ReturnType<CadBridgeDispatch>> | undefined;
    const flightKey = `${cacheRoot}\u0000${cacheName}`;
    if (!targetReady) {
      const flight = canonicalizationFlights.acquire(flightKey);
      if (!flight.leader) {
        await waitForCadExecution(flight.completion, request);
        targetReady = await regularNonemptyFile(target) &&
          await regularNonemptyFile(classCatalogTarget);
        diagnostics.push(
          "Coalesced this request behind the in-flight canonicalization for the same DWG SHA."
        );
      } else try {
        const nonce = `${process.pid}.${randomUUID()}`;
        // Keep isolation in the directory name, not in canonical file names.
        // preview_bundle embeds the DXF basename in its compressed scene, so a
        // nonce-bearing basename would make an otherwise identical cold and
        // warm response differ. Stable basenames let us safely reuse the cold
        // validation response without paying for a second native preview.
        // Keep the directory short enough for LibreDWG builds that still use
        // legacy Windows path limits; the process id plus UUID is sufficient
        // isolation because same-source work is already single-flight.
        // Keep the transient directory directly under artifactRoot. Putting it
        // below _normalized_dxf makes the LibreDWG output path exceed legacy
        // Windows MAX_PATH for otherwise valid long artifact roots.
        const stagingRoot = resolve(artifactRoot, `.cad-staging.${nonce}`);
        await mkdir(stagingRoot);
        const cleanupStaging = await createDwgStagingCleanup(artifactRoot, stagingRoot, artifactRootIdentity);
        const catalogSourceContext = {
          request: { ...request, artifactRoot: stagingRoot },
          assertSource: async (): Promise<void> => {
            cadExecutionRemainingMs(request);
            if (await sha256File(source, request) !== sourceSha256) {
              throw new Error("DWG source changed during source catalog extraction.");
            }
            cadExecutionRemainingMs(request);
          }
        };
        const raw = resolve(stagingRoot, `${sourceSha256}.v30.libredwg.dxf`);
        const normalized = resolve(stagingRoot, basename(target));
        const classCatalog = resolve(stagingRoot, basename(classCatalogTarget));
        // Preview workers and extract manifests refer to the stable path after publication.
        const hasPublishedPath = request.operation === "preview" || request.operation === "preview_bundle" ||
          (request.operation === "extract" && !privateQuantityOutput);
        const validationRequest = {...request, canonicalSourceRoot: stagingRoot, canonicalFile: basename(normalized),
          canonicalClassCatalogFile: basename(classCatalog), validateCanonicalDwg: true,
          ...(hasPublishedPath ? {publishedCanonicalSourceRoot: cacheRoot, publishedCanonicalFile: basename(target)} : {})};
        let preparation: CadNativePreviewPreparation | undefined;
        try {
          {
          let catalog: LibreDwgClassCatalog;
          if (selectedProfile && ac1018Profile) {
            const result = await measure("ac1018-inline-source", () => readCadAc1018InlineSourceCatalog(
              ac1018Profile, catalogSourceContext.request,
              {timeoutMs:cadExecutionRemainingMs(request),maximumStreamBytes:512*1024*1024,onPhase:reportPhase}
            ));
            if (result.producerProfileIdentity !== selectedProfile.producerProfileIdentity || result.catalog.sourceSha256 !== sourceSha256)
              throw new Error("AC1018 source or producer identity changed during dispatch.");
            await writeFile(normalized,result.canonicalDxf,{flag:"wx"});
            catalog=result.catalog;
            diagnostics.push("Read the AC1018 source, canonical DXF and indexed inline surfaces in one explicitly pinned producer invocation.");
          } else {
          const dualReader = resolve(
            dirname(request.dwgreadPath),
            process.platform === "win32"
              ? "foundry-libredwg-dual-reader.exe"
              : "foundry-libredwg-dual-reader"
          );
          let sourceCatalogReader = request.dwgreadPath;
          let sourceCatalogContext: CadCatalogSourceContext = catalogSourceContext;
          const dwgVersion = async (): Promise<string> => {
            const handle = await open(source, "r");
            try {
              const header = Buffer.alloc(6);
              const read = await handle.read(header, 0, header.length, 0);
              cadExecutionRemainingMs(request);
              return read.bytesRead === header.length ? header.toString("ascii") : "";
            } finally {
              await handle.close();
            }
          };
          const readIndexedTableCatalog = async (error: unknown, recoveryBlocks?: ReadonlySet<string>, headerNames?: ReadonlyMap<string,string>) => {
            const reader = request.dwgreadPath!;
            if (sourceCatalogContext.sourceObjectIndex || process.platform !== "linux" ||
                !/LibreDWG ACAD_TABLE source inventory mismatch: expected \d+, observed \d+$/u.test(errorMessage(error)) ||
                await realpath(reader) !== "/usr/local/bin/dwgread" || await dwgVersion() !== "AC1032") throw error;
            const pinned = await readBoundCadRegularFile(reader, request);
            const indexedContext: CadCatalogSourceContext = {...catalogSourceContext, sourceObjectIndex: {
              sourceSha256, readerSha256: pinned.sha256, sourceArgumentIndex: 3,
              assertToolchain: async () => {
                if (await cadDwgToolchainIdentity(reader, options.nativeExecutablePath, request) !== baseToolchain)
                  throw new Error("CAD toolchain changed during indexed table inventory verification.");
              }
            }};
            try {
              const verified = await readLibreDwgCatalogRecords(reader, source, cadExecutionRemainingMs(request), indexedContext,
                undefined, undefined, undefined, recoveryBlocks, headerNames, true);
              sourceCatalogReader = reader;
              sourceCatalogContext = indexedContext;
              diagnostics.push("Verified the DWG object index and retained mismatched class counts as partial source inventory evidence.");
              return verified;
            } catch (indexError) {
              if (cadCommandMustNotFallback(indexError)) throw indexError;
              throw error;
            }
          };
          const indexedReader = resolve(dirname(request.dwgreadPath), "foundry-libredwg-ac1021-reader");
          // This adapter replays the qualified decoder at its fixed Linux path.
          if (process.platform === "linux" && await realpath(request.dwgreadPath) === "/usr/local/bin/dwgread"
              && await regularNonemptyFile(indexedReader)) {
            if (await dwgVersion() === "AC1021") {
              sourceCatalogReader = indexedReader;
              const pinned = await readBoundCadRegularFile(indexedReader, request);
              sourceCatalogContext = {...catalogSourceContext, sourceObjectIndex: {
                sourceSha256, readerSha256: pinned.sha256, sourceArgumentIndex: 3,
                assertToolchain: async () => {
                  if (await cadDwgToolchainIdentity(request.dwgreadPath!, options.nativeExecutablePath, request) !== baseToolchain)
                    throw new Error("CAD toolchain changed during indexed AC1021 conversion.");
                }
              }};
            }
          }
          let dualCatalog: LibreDwgCatalogRecords | undefined;
          let sourceCatalogIncludesRecovery = false;
          if (sourceCatalogReader === request.dwgreadPath && await regularNonemptyFile(dualReader)) {
            dualCatalog = await measure("dual-reader", () => readLibreDwgCatalogRecordsAndWriteDxf(
              dualReader, source, raw, cadExecutionRemainingMs(request), catalogSourceContext
            ).catch(async (error) => {
              if (!await regularNonemptyFile(raw)) throw error;
              return readIndexedTableCatalog(error);
            }));
            diagnostics.push(
              "Loaded the DWG once with the native LibreDWG dual reader and emitted both DXF and original-DWG evidence."
            );
          } else {
            try {
              diagnostics.push(...await measure("dwg-conversion", () => runCadCommand(
                request.dwgreadPath!, ["-O", "DXF", "-o", libreDwgOutputPath(raw), source],
                cadExecutionRemainingMs(request), options.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES
              )));
            } catch (primaryError) {
              if (cadCommandMustNotFallback(primaryError)) throw primaryError;
              cadExecutionRemainingMs(request);
              const fallback = resolve(
                dirname(request.dwgreadPath),
                process.platform === "win32" ? "dwg2dxf.exe" : "dwg2dxf"
              );
              if (!await regularNonemptyFile(fallback)) throw primaryError;
              await rm(raw, { force: true }).catch(() => undefined);
              diagnostics.push(
                `Primary LibreDWG conversion failed; used bounded dwg2dxf fallback: ${errorMessage(primaryError)}`
              );
              diagnostics.push(...await measure("dwg-conversion-fallback", () => runCadCommand(
                fallback, ["-v0", "-y", "-o", libreDwgOutputPath(raw), source],
                cadExecutionRemainingMs(request), options.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES
              )));
            }
          }
          if (await sha256File(source, request) !== sourceSha256) {
            throw new Error("DWG source changed during canonical conversion.");
          }
          if (!await regularNonemptyFile(raw)) {
            throw new Error("LibreDWG did not produce a non-empty DXF file.");
          }
          // The DXF converter and minJSON source-catalog reader each load the
          // DWG model. Keep those LibreDWG processes serial so large drawings
          // do not add their resident-memory peaks.
          const normalizationDiagnostics = await measure("stream-normalization", () => runCadCommand(
            options.nativeExecutablePath, ["--normalize-crcrlf", libreDwgOutputPath(raw), libreDwgOutputPath(normalized)],
            cadExecutionRemainingMs(request), options.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES
          ));
          diagnostics.push(...normalizationDiagnostics);
          if (!await regularNonemptyFile(normalized)) {
            throw new Error("Native LibreDWG stream normalization produced no canonical DXF.");
          }
          const canonicalShape = await measure("canonical-shape", () => inspectCanonicalDxfShape(normalized));
          if (!canonicalShape.hasEntitiesSection || !canonicalShape.hasEof) {
            const fallback = resolve(
              dirname(request.dwgreadPath),
              process.platform === "win32" ? "dwg2dxf.exe" : "dwg2dxf"
            );
            if (!await regularNonemptyFile(fallback)) {
              throw new Error(
                "LibreDWG produced a canonical DXF without ENTITIES/EOF and no dwg2dxf fallback is available."
              );
            }
            const minimalRaw = resolve(stagingRoot, `${sourceSha256}.v30.minimal.libredwg.dxf`);
            const minimalNormalized = resolve(stagingRoot, `${sourceSha256}.v30.minimal.dxf`);
            await rm(minimalRaw, { force: true }).catch(() => undefined);
            await rm(minimalNormalized, { force: true }).catch(() => undefined);
            diagnostics.push(
              "Primary LibreDWG DXF omitted a required ENTITIES/EOF section; emitted a bounded --minimal dwg2dxf fallback."
            );
            diagnostics.push(...await runCadCommand(
              fallback, ["-v0", "--minimal", "-y", "-o", libreDwgOutputPath(minimalRaw), source],
              cadExecutionRemainingMs(request), options.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES
            ));
            if (!await regularNonemptyFile(minimalRaw)) {
              throw new Error("Bounded --minimal LibreDWG conversion produced no DXF file.");
            }
            diagnostics.push(...await runCadCommand(
              options.nativeExecutablePath,
              ["--normalize-crcrlf", libreDwgOutputPath(minimalRaw), libreDwgOutputPath(minimalNormalized)],
              cadExecutionRemainingMs(request), options.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES
            ));
            if (!await regularNonemptyFile(minimalNormalized)) {
              throw new Error("Native normalization of the bounded --minimal DXF produced no file.");
            }
            const repaired = resolve(stagingRoot, `${sourceSha256}.v30.repaired.dxf`);
            await rm(repaired, { force: true }).catch(() => undefined);
            if (!canonicalShape.hasEntitiesSection) {
              await writeHybridCanonicalDxf(normalized, minimalNormalized, repaired);
              diagnostics.push(
                "Repaired the canonical DXF by retaining the primary BLOCKS/TABLES output and grafting the bounded --minimal ENTITIES section."
              );
            } else {
              await copyDxfWithEof(normalized, repaired);
              diagnostics.push(
                "Repaired the canonical DXF by appending the missing EOF marker to the primary ENTITIES output."
              );
            }
            const repairedShape = await inspectCanonicalDxfShape(repaired);
            if (!repairedShape.hasEntitiesSection || !repairedShape.hasEof) {
              throw new Error("Repaired canonical DXF is still missing ENTITIES or EOF.");
            }
            // Native cold extraction publishes the canonical basename in its
            // manifest. Replace only this private staging file after validation
            // so repaired and unrepaired inputs keep the same stable identity.
            await copyFile(repaired, normalized);
          }
          if (await sha256File(source, request) !== sourceSha256) {
            throw new Error("DWG source changed during source catalog extraction.");
          }
          const canonicalBlockInventory = await measure("canonical-block-inventory", () =>
            inspectCanonicalBlockInventory(normalized));
          const unboundBlockNames = canonicalBlockInventory.unboundNames;
          const recoveryBlockNames = new Set(unboundBlockNames);
          if (!dualCatalog) {
            // Windows production bundles currently ship dwgread/dwg2dxf but
            // not the Linux-only observer executable. A DXF-only fallback
            // cannot discover source-only opaque objects, so perform a
            // serialized minJSON pass over the original DWG and bind its
            // bounded catalog to the canonical DXF. Failing closed here is
            // intentional: silently emitting a canonical-only catalog would
            // turn generic source coverage into an untracked omission.
            // Read the repaired DXF while LibreDWG collects the original evidence.
            // The native worker binds the two results only after the catalog is complete.
            if (options.prepareNativePreview && availableParallelism() > 1 &&
                (request.operation === "preview" || request.operation === "preview_bundle")) {
              const canonicalBytes = (await stat(normalized)).size;
              // Allow for the topology records and decoder graph coexisting per conversion.
              const estimatedMemory = 1024 ** 3 + 16 * canonicalBytes * concurrency;
              if (process.availableMemory() >= estimatedMemory) {
                preparation = options.prepareNativePreview(validationRequest);
              }
            }
            const geometry = preparation?.finished;
            const [originalCatalog, scannedGeometry] = await Promise.allSettled([
              measure("source-catalog", () => readLibreDwgCatalogRecords(
                sourceCatalogReader, source, cadExecutionRemainingMs(request), sourceCatalogContext,
                undefined, undefined, undefined, recoveryBlockNames,
                canonicalBlockInventory.namesByHeaderHandle, true
              ).catch((error) => readIndexedTableCatalog(error, recoveryBlockNames, canonicalBlockInventory.namesByHeaderHandle))),
              geometry && measure("canonical-geometry-prepare", () => geometry)
            ]);
            if (originalCatalog.status === "rejected") throw originalCatalog.reason;
            if (scannedGeometry.status === "rejected") throw scannedGeometry.reason;
            dualCatalog = originalCatalog.value;
            sourceCatalogIncludesRecovery = true;
            diagnostics.push(
              "No native LibreDWG dual-reader executable was present; performed a serialized original-DWG minJSON pass so generic source-object evidence is retained."
            );
          }
          if (dualCatalog && unboundBlockNames.length > 0 && !sourceCatalogIncludesRecovery) {
            // The dual reader may have emitted the ordinary class inventory
            // without selecting source blocks. Add only the canonical
            // reference/body differential from a bounded second source read.
            const targetedCatalog = await measure("source-catalog-targeted", () => readLibreDwgCatalogRecords(
              sourceCatalogReader, source, cadExecutionRemainingMs(request),
                sourceCatalogContext,
              undefined, undefined, undefined, recoveryBlockNames,
              canonicalBlockInventory.namesByHeaderHandle
            ));
            const targetedDefinitions = targetedCatalog.dynamicBlockDefinitions ?? [];
            const targetedSourceAngularDimensions = targetedCatalog.sourceAngularDimensions ?? [];
            const targetedSourceLinearDimensions = targetedCatalog.sourceLinearDimensions ?? [];
            const targetedSourceRadialDimensions = targetedCatalog.sourceRadialDimensions ?? [];
            const targetedSourceLeaders = targetedCatalog.sourceLeaders ?? [];
            const targetedSourcePoints = targetedCatalog.sourcePoints ?? [];
            const targetedSourceMlines = targetedCatalog.sourceMlines ?? [];
            const targetedSourceMleaders = targetedCatalog.sourceMleaders ?? [];
            const targetedSource3dFaces = targetedCatalog.source3dFaces ?? [];
            const targetedSourceSolids = targetedCatalog.sourceSolids ?? [];
            const targetedSourceTraces = targetedCatalog.sourceTraces ?? [];
            const targetedSourceWipeouts = targetedCatalog.sourceWipeouts ?? [];
            const targetedSourceEllipses = targetedCatalog.sourceEllipses ?? [];
            const targetedSourceSplines = targetedCatalog.sourceSplines ?? [];
            const targetedSourceHatches = targetedCatalog.sourceHatches ?? [];
            const targetedSourceMpolygons = targetedCatalog.sourceMpolygons ?? [];
            if (targetedDefinitions.length > 0 || targetedSourceAngularDimensions.length > 0 ||
                targetedSourceLinearDimensions.length > 0 || targetedSourceRadialDimensions.length > 0 ||
                targetedSourceLeaders.length > 0 || targetedSourcePoints.length > 0 ||
                targetedSourceMlines.length > 0 || targetedSourceMleaders.length > 0 ||
                targetedSource3dFaces.length > 0 || targetedSourceSolids.length > 0 ||
                targetedSourceTraces.length > 0 || targetedSourceWipeouts.length > 0 ||
                targetedSourceEllipses.length > 0 || targetedSourceSplines.length > 0 ||
                targetedSourceHatches.length > 0) {
              dualCatalog = {
                ...dualCatalog,
                dynamicBlockDefinitions: [
                  ...(dualCatalog.dynamicBlockDefinitions ?? []),
                  ...targetedDefinitions.filter((candidate) =>
                    !(dualCatalog?.dynamicBlockDefinitions ?? [])
                      .some((existing) => existing.effectiveName === candidate.effectiveName))
                ],
                sourceAngularDimensions: [
                  ...(dualCatalog.sourceAngularDimensions ?? []),
                  ...targetedSourceAngularDimensions.filter((candidate) =>
                    !(dualCatalog?.sourceAngularDimensions ?? [])
                      .some((existing) => existing.handle === candidate.handle))
                ],
                sourceLinearDimensions: [
                  ...(dualCatalog.sourceLinearDimensions ?? []),
                  ...targetedSourceLinearDimensions.filter((candidate) =>
                    !(dualCatalog?.sourceLinearDimensions ?? [])
                      .some((existing) => existing.handle === candidate.handle))
                ],
                sourceRadialDimensions: [
                  ...(dualCatalog.sourceRadialDimensions ?? []),
                  ...targetedSourceRadialDimensions.filter((candidate) =>
                    !(dualCatalog?.sourceRadialDimensions ?? [])
                      .some((existing) => existing.handle === candidate.handle))
                ],
                sourceLeaders: [
                  ...(dualCatalog.sourceLeaders ?? []),
                  ...targetedSourceLeaders.filter((candidate) =>
                    !(dualCatalog?.sourceLeaders ?? [])
                      .some((existing) => existing.handle === candidate.handle))
                ],
                sourcePoints: [
                  ...(dualCatalog.sourcePoints ?? []),
                  ...targetedSourcePoints.filter((candidate) =>
                    !(dualCatalog?.sourcePoints ?? [])
                      .some((existing) => existing.handle === candidate.handle))
                ],
                sourceMlines: [
                  ...(dualCatalog.sourceMlines ?? []),
                  ...targetedSourceMlines.filter((candidate) =>
                    !(dualCatalog?.sourceMlines ?? [])
                      .some((existing) => existing.handle === candidate.handle))
                ],
                sourceMleaders: [
                  ...(dualCatalog.sourceMleaders ?? []),
                  ...targetedSourceMleaders.filter((candidate) =>
                    !(dualCatalog?.sourceMleaders ?? [])
                      .some((existing) => existing.handle === candidate.handle))
                ],
                source3dFaces: [
                  ...(dualCatalog.source3dFaces ?? []),
                  ...targetedSource3dFaces.filter((candidate) =>
                    !(dualCatalog?.source3dFaces ?? [])
                      .some((existing) => existing.handle === candidate.handle))
                ],
                sourceSolids: [
                  ...(dualCatalog.sourceSolids ?? []),
                  ...targetedSourceSolids.filter((candidate) =>
                    !(dualCatalog?.sourceSolids ?? [])
                      .some((existing) => existing.handle === candidate.handle))
                ],
                sourceTraces: [
                  ...(dualCatalog.sourceTraces ?? []),
                  ...targetedSourceTraces.filter((candidate) =>
                    !(dualCatalog?.sourceTraces ?? [])
                      .some((existing) => existing.handle === candidate.handle))
                ],
                sourceWipeouts: [
                  ...(dualCatalog.sourceWipeouts ?? []),
                  ...targetedSourceWipeouts.filter((candidate) =>
                    !(dualCatalog?.sourceWipeouts ?? [])
                      .some((existing) => existing.handle === candidate.handle))
                ],
                sourceEllipses: [
                  ...(dualCatalog.sourceEllipses ?? []),
                  ...targetedSourceEllipses.filter((candidate) =>
                    !(dualCatalog?.sourceEllipses ?? [])
                      .some((existing) => existing.handle === candidate.handle))
                ],
                sourceSplines: [
                  ...(dualCatalog.sourceSplines ?? []),
                  ...targetedSourceSplines.filter((candidate) =>
                    !(dualCatalog?.sourceSplines ?? [])
                      .some((existing) => existing.handle === candidate.handle))
                ],
                sourceHatches: [
                  ...(dualCatalog.sourceHatches ?? []),
                  ...targetedSourceHatches.filter((candidate) =>
                    !(dualCatalog?.sourceHatches ?? [])
                      .some((existing) => existing.handle === candidate.handle))
                ],
                sourceMpolygons: [
                  ...(dualCatalog.sourceMpolygons ?? []),
                  ...targetedSourceMpolygons.filter((candidate) =>
                    !(dualCatalog?.sourceMpolygons ?? [])
                      .some((existing) => existing.handle === candidate.handle))
                ]
              };
            }
          }

          if (dualCatalog) {
            const noSpecialEntities = !dualCatalog.sourceClassInventory && dualCatalog.classes.length === 0 &&
              dualCatalog.modelerEntities.length === 0 &&
              dualCatalog.surfacePreviewEntities.length === 0 &&
              dualCatalog.opaqueSourceObjects.length === 0 &&
              !(dualCatalog.zeroTargetInsertEvidence?.records.length) &&
              !(dualCatalog.dynamicBlockDefinitions?.length) &&
              !(dualCatalog.sourceAngularDimensions?.length) &&
              !(dualCatalog.sourceLinearDimensions?.length) &&
              !(dualCatalog.sourceRadialDimensions?.length) &&
              !(dualCatalog.sourceLeaders?.length) &&
              !(dualCatalog.sourcePoints?.length) &&
              !(dualCatalog.sourceMlines?.length) &&
              !(dualCatalog.sourceMleaders?.length) &&
              !(dualCatalog.source3dFaces?.length) &&
              !(dualCatalog.sourceSolids?.length) &&
              !(dualCatalog.sourceTraces?.length) &&
              !(dualCatalog.sourceWipeouts?.length) &&
              !(dualCatalog.sourceEllipses?.length) &&
              !(dualCatalog.sourceSplines?.length) &&
              !(dualCatalog.sourceHatches?.length) &&
              !(dualCatalog.sourceMpolygons?.length) &&
              !(dualCatalog.sourceSymbolStyles?.length);
            catalog = noSpecialEntities ? {
              schemaVersion: EMPTY_DWG_SOURCE_CATALOG_SCHEMA,
              catalogMode: "canonical_no_special_entities",
              sourceSha256,
              canonicalDxfSha256: await sha256File(normalized),
              classes: [],
              modelerEntities: [],
              surfacePreviewEntities: []
            } : {
              ...indexedClassCatalogAdmission(dualCatalog.sourceClassInventory),
              sourceSha256,
              canonicalDxfSha256: await sha256File(normalized),
              classes: dualCatalog.classes,
              modelerEntities: dualCatalog.modelerEntities,
              surfacePreviewEntities: dualCatalog.surfacePreviewEntities,
              opaqueSourceObjects: dualCatalog.opaqueSourceObjects,
              sourceEntityPreviewGraphics: dualCatalog.sourceEntityPreviewGraphics ?? [],
              sourceAngularDimensions: dualCatalog.sourceAngularDimensions ?? [],
              sourceLinearDimensions: dualCatalog.sourceLinearDimensions ?? [],
              sourceRadialDimensions: dualCatalog.sourceRadialDimensions ?? [],
              sourceLeaders: dualCatalog.sourceLeaders ?? [],
              sourcePoints: dualCatalog.sourcePoints ?? [],
              sourceMlines: dualCatalog.sourceMlines ?? [],
              sourceMleaders: dualCatalog.sourceMleaders ?? [],
              source3dFaces: dualCatalog.source3dFaces ?? [],
              sourceSolids: dualCatalog.sourceSolids ?? [],
              sourceTraces: dualCatalog.sourceTraces ?? [],
              sourceWipeouts: dualCatalog.sourceWipeouts ?? [],
              sourceEllipses: dualCatalog.sourceEllipses ?? [],
              sourceSplines: dualCatalog.sourceSplines ?? [],
              sourceHatches: dualCatalog.sourceHatches ?? [],
              sourceMpolygons: dualCatalog.sourceMpolygons ?? [],
              sourceSymbolStyles: dualCatalog.sourceSymbolStyles ?? [],
              ...(dualCatalog.zeroTargetInsertEvidence ? {
                zeroTargetInsertEvidence: dualCatalog.zeroTargetInsertEvidence
              } : {}),
              ...(dualCatalog.dynamicBlockDefinitions?.length ? {
                dynamicBlockDefinitions: dualCatalog.dynamicBlockDefinitions
              } : {})
            };
            if (noSpecialEntities) {
              diagnostics.push(
                "Native LibreDWG dual reader proved the DWG has no proxy or modeler entities and skipped full minJSON serialization."
              );
            }
          } else {
            const evidenceProbe = await options.native({
              ...request,
              operation: "preview",
              table: "native_entity_index",
              fieldNames: ["entityType"],
              filters: { entityType: ["ACAD_PROXY_ENTITY", "3DSOLID", "BODY", "REGION"] },
              limit: 1,
              canonicalSourceRoot: stagingRoot,
              canonicalFile: basename(normalized),
              canonicalClassCatalogFile: undefined,
              validateCanonicalDwg: false
            });
            if (!evidenceProbe.ok || !Number.isSafeInteger(evidenceProbe.rowCount) ||
                (evidenceProbe.rowCount ?? -1) < 0) {
              throw new Error(evidenceProbe.error?.message ??
                "Native DWG special-entity evidence probe failed.");
            }
            if (evidenceProbe.rowCount === 0) {
              // A canonical DXF can have no proxy/modeler entities and still
              // contain source-explicit null INSERTs. Probe the cheap native
              // INSERT projection before applying the empty-catalog shortcut;
              // only those seven-like handles require original-DWG evidence.
              const emptyInsertProbe = await options.native({
                ...request,
                operation: "preview",
                table: "inserts",
                fieldNames: ["handle", "blockName"],
                filters: { blockName: "" },
                limit: 1,
                canonicalSourceRoot: stagingRoot,
                canonicalFile: basename(normalized),
                canonicalClassCatalogFile: undefined,
                validateCanonicalDwg: false
              });
              const emptyInsertCount = emptyInsertProbe.rowCount;
              if (!emptyInsertProbe.ok || typeof emptyInsertCount !== "number" ||
                  !Number.isSafeInteger(emptyInsertCount) || emptyInsertCount < 0) {
                throw new Error(emptyInsertProbe.error?.message ??
                  "Native empty INSERT evidence probe failed.");
              }
              // The canonical DXF can omit ordinary source annotations while
              // still exposing only a normal dimensions table. Keep the
              // bounded original-DWG read on this path so known source types
              // cannot be silently discarded by the old empty-catalog shortcut.
              {
                const {
                  classes, modelerEntities, surfacePreviewEntities,
                  opaqueSourceObjects, sourceEntityPreviewGraphics,
                  zeroTargetInsertEvidence, dynamicBlockDefinitions, sourceAngularDimensions,
                  sourceLinearDimensions, sourceRadialDimensions, sourceLeaders, sourcePoints,
                  sourceMlines, sourceMleaders, source3dFaces, sourceSolids, sourceTraces,
                  sourceWipeouts, sourceEllipses, sourceSplines, sourceHatches, sourceMpolygons, sourceSymbolStyles
                } =
                  await readLibreDwgCatalogRecords(
                  sourceCatalogReader, source, cadExecutionRemainingMs(request),
                sourceCatalogContext,
                  undefined, undefined, undefined, recoveryBlockNames,
                  canonicalBlockInventory.namesByHeaderHandle
                );
                catalog = {
                  schemaVersion: LIBREDWG_CLASS_CATALOG_SCHEMA,
                  sourceSha256,
                  canonicalDxfSha256: await sha256File(normalized),
                  classes,
                  modelerEntities,
                  surfacePreviewEntities,
                  opaqueSourceObjects,
                  sourceEntityPreviewGraphics: sourceEntityPreviewGraphics ?? [],
                  sourceAngularDimensions,
                  sourceLinearDimensions,
                  sourceRadialDimensions,
                  sourceLeaders,
                  sourcePoints,
                  sourceMlines,
                  sourceMleaders,
                  source3dFaces,
                  sourceSolids,
                  sourceTraces,
                  sourceWipeouts,
                  sourceEllipses,
                  sourceSplines,
                  sourceHatches,
                  sourceMpolygons: sourceMpolygons ?? [],
                  sourceSymbolStyles,
                  ...(zeroTargetInsertEvidence ? { zeroTargetInsertEvidence } : {}),
                  ...(dynamicBlockDefinitions?.length ? { dynamicBlockDefinitions } : {})
                };
                if (emptyInsertCount > 0) diagnostics.push(
                  `Native C++ found ${emptyInsertCount} canonical empty INSERT(s); retained original-DWG source catalog evidence.`
                );
                if (unboundBlockNames.length > 0) diagnostics.push(
                  `Canonical DXF has ${unboundBlockNames.length} referenced BLOCK_RECORD(s) without a BLOCK body; retained source-bound block geometry for ${unboundBlockNames.join(", ")}.`
                );
              }
            } else {
              const {
                classes, modelerEntities, surfacePreviewEntities,
                opaqueSourceObjects, sourceEntityPreviewGraphics,
                zeroTargetInsertEvidence, dynamicBlockDefinitions, sourceAngularDimensions,
                sourceLinearDimensions, sourceRadialDimensions, sourceLeaders, sourcePoints,
                sourceMlines, sourceMleaders, source3dFaces, sourceSolids, sourceTraces,
                sourceWipeouts, sourceEllipses, sourceSplines, sourceHatches, sourceMpolygons, sourceSymbolStyles
              } =
                await readLibreDwgCatalogRecords(
                sourceCatalogReader, source, cadExecutionRemainingMs(request),
                sourceCatalogContext,
                undefined, undefined, undefined, recoveryBlockNames,
                canonicalBlockInventory.namesByHeaderHandle
              );
              catalog = {
                schemaVersion: LIBREDWG_CLASS_CATALOG_SCHEMA,
                sourceSha256,
                canonicalDxfSha256: await sha256File(normalized),
                classes,
                modelerEntities,
                surfacePreviewEntities,
                opaqueSourceObjects,
                sourceEntityPreviewGraphics: sourceEntityPreviewGraphics ?? [],
                sourceAngularDimensions,
                sourceLinearDimensions,
                sourceRadialDimensions,
                sourceLeaders,
                sourcePoints,
                sourceMlines,
                sourceMleaders,
                source3dFaces,
                sourceSolids,
                sourceTraces,
                sourceWipeouts,
                sourceEllipses,
                sourceSplines,
                sourceHatches,
                sourceMpolygons: sourceMpolygons ?? [],
                sourceSymbolStyles,
                ...(zeroTargetInsertEvidence ? { zeroTargetInsertEvidence } : {}),
                ...(dynamicBlockDefinitions?.length ? { dynamicBlockDefinitions } : {})
              };
            }
          }
          // Native reader classifies references; TS only carries its evidence
          // inside the existing source/canonical-SHA-bound catalog.
          if (dualCatalog && await regularNonemptyFile(raw + ".zero-inserts.json")) {
            catalog.zeroTargetInsertEvidence = JSON.parse(await readFile(raw + ".zero-inserts.json", "utf8"));
          }
          }
          if (catalog.dynamicBlockDefinitions?.length) {
            diagnostics.push(
              `Bound ${catalog.dynamicBlockDefinitions.length} source-bound block definition(s) to the canonical DXF.`
            );
          }
          if (catalog.sourceHatches?.length) {
            diagnostics.push(
              `Retained ${catalog.sourceHatches.length} ordinary source HATCH object(s); source boundary parameters remain separate from canonical quantity geometry.`
            );
          }
          await measure("source-catalog-write", () => writeCadClassCatalog(
            classCatalog, catalog, !selectedProfile,
            () => { cadExecutionRemainingMs(request); }
          ));
          } // Release catalog construction state before native validation.
          // These operations already traverse the exact requested native work
          // while validating the staged canonical DWG. Their response is the
          // requested response as well, so do not parse a large DXF twice. For
          // extract, the native runtime reads staging bytes but writes the
          // stable post-promotion canonical path into its immutable manifest.
          const reusableColdResponse = request.operation === "preview_bundle" ||
            request.operation === "preview" || request.operation === "inspect" ||
            request.operation === "extract";
          const validation = await measure("canonical-validation", async () => reusableColdResponse
            ? await options.native(validationRequest)
            : await options.native({
                ...request, operation: "inspect", table: "proxy_class_inventory",
                canonicalSourceRoot: stagingRoot, canonicalFile: basename(normalized),
                canonicalClassCatalogFile: basename(classCatalog)
              }));
          if (!validation.ok) {
            if (request.completeQuantityExport && validation.error?.code === "cad_quantity_export_limit") {
              throw new BuildingModelError(validation.error.code,
                validation.error.message ?? "Complete CAD quantity evidence exceeds the export limits.", 413);
            }
            throw new Error(validation.error?.message ??
              "Canonical DWG DXF or class catalog failed native validation.");
          }
          if (reusableColdResponse) coldResponse = validation;
          cadExecutionRemainingMs(request);
          if (await measure("toolchain-recheck", () =>
            cadDwgToolchainIdentity(request.dwgreadPath!, options.nativeExecutablePath, request)) !== baseToolchain) {
            throw new Error("CAD toolchain changed during canonical conversion.");
          }
          await selectedProfile?.assertSource();await selectedProfile?.assertToolchain();
          await promoteExclusive(normalized, target, request);
          await promoteExclusive(classCatalog, classCatalogTarget, request);
          targetReady = true;
        } finally {
          if (!targetReady) await preparation?.abort();
          // Preserve the primary conversion error; never follow a substituted parent.
          await cleanupStaging().catch(() => undefined);
        }
        flight.succeed();
      } catch (error) {
        flight.fail(error);
        throw error;
      } finally {
        flight.release();
      }
    }
    if (!targetReady || await sha256File(source, request) !== sourceSha256) {
      throw new Error("DWG source changed or canonical DXF promotion failed.");
    }
    const response = coldResponse ?? await measure("canonical-operation", () => options.native({
      ...request, canonicalSourceRoot: cacheRoot, canonicalFile: basename(target),
      canonicalClassCatalogFile: basename(classCatalogTarget)
    }));
    await selectedProfile?.assertSource();await selectedProfile?.assertToolchain();
    return {
      ...response,
      diagnostics: [
        ...diagnostics.filter(Boolean),
        "Normalized DWG to canonical DXF with GNU LibreDWG outside the native process.",
        "Bound the original DWG class-number catalog to the canonical DXF for proxy resolution.",
        "Bound original DWG modeler entity metadata to canonical DXF handles.",
        "Bound governed original-DWG surface preview graphics as non-quantity visual evidence.",
        "Canonical DXF passed fail-closed native C++ structural validation.",
        ...(response.diagnostics ?? [])
      ]
    };
  };
  const dispatch = createLimitedDispatch(concurrency, invoke,
    { timeoutMs: options.timeoutMs, maxQueuedRequests: options.maxQueuedRequests }
  );
  return async (request) => dispatch(normalizeCadSourceDisplayRequest(request));
}

function errorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.length <= 512 ? message : `${message.slice(0, 509)}...`;
}

function governedPath(root: string, candidate: string): boolean {
  const relation = relative(root, candidate);
  if (relation === "") return true;
  const key = process.platform === "win32" ? relation.toLowerCase() : relation;
  return key !== ".." && !key.startsWith(`..${sep}`) && !isAbsolute(relation);
}

async function regularNonemptyFile(path: string): Promise<boolean> {
  try {
    const info = await stat(path);
    return info.isFile() && info.size > 0;
  } catch {
    return false;
  }
}

async function sha256File(path: string, request?: Parameters<CadBridgeDispatch>[0]): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path, { signal: request?.signal })) {
    if (request) cadExecutionRemainingMs(request);
    hash.update(chunk);
  }
  return hash.digest("hex");
}

/** Capture this conversion's staging identity, including its already governed root. */
export async function createDwgStagingCleanup(
  artifactRoot: string, stagingRoot: string, rootIdentity: Pick<Stats, "dev" | "ino">
): Promise<() => Promise<void>> {
  const capturedRoot = await realpath(artifactRoot), capturedStaging = await realpath(stagingRoot);
  const root = await lstat(artifactRoot), staging = await lstat(stagingRoot);
  const prefixMatches = /^\.cad-staging\.[0-9]+\.[a-f0-9-]{36}$/u.test(basename(capturedStaging));
  if (!root.isDirectory() || root.isSymbolicLink() || root.dev !== rootIdentity.dev || root.ino !== rootIdentity.ino
    || !staging.isDirectory() || staging.isSymbolicLink() || dirname(capturedStaging) !== capturedRoot || !prefixMatches) {
    throw new Error("DWG staging cleanup identity is invalid.");
  }
  return async () => {
    const currentRoot = await lstat(artifactRoot), currentStaging = await lstat(stagingRoot);
    if (!currentRoot.isDirectory() || currentRoot.isSymbolicLink() || currentRoot.dev !== rootIdentity.dev || currentRoot.ino !== rootIdentity.ino
      || await realpath(artifactRoot) !== capturedRoot || !currentStaging.isDirectory() || currentStaging.isSymbolicLink()
      || currentStaging.dev !== staging.dev || currentStaging.ino !== staging.ino || await realpath(stagingRoot) !== capturedStaging
      || dirname(capturedStaging) !== capturedRoot || !prefixMatches) {
      throw new Error("DWG staging cleanup identity changed; refuse recursive deletion.");
    }
    await rm(capturedStaging, { recursive: true });
  };
}
