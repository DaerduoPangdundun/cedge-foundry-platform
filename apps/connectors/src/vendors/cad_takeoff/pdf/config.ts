import {resolve} from "node:path";
import {open, lstat} from "node:fs/promises";
import {DRAWING_DOCUMENT_ENGINE_BUNDLE, requireDrawingDocumentNativeTextInventoryQualification,
  type DrawingDocumentNativeTextInventoryQualification} from "#drawing-document-engine";

/** Operator configuration, separate from the CAD kernel and never client input. */
export type PdfIndexCodec = "legacy-v1" | "clip-pool-v2";
export interface PdfServiceConfiguration {
  rootDirectory: string;
  pythonExecutable?: string;
  memoryLimitMiB: number;
  indexCodec: PdfIndexCodec;
  nativeTextInventoryQualificationFile?: string;
}

export function requirePdfServiceBearer(bearerToken: string | undefined): void {
  if (!bearerToken?.trim()) throw new Error("Enabled PDF service requires an explicit connector bearer token.");
}

export function pdfServiceConfigFromEnv(env: NodeJS.ProcessEnv = process.env): PdfServiceConfiguration | undefined {
  const enabled = env.CAD_PDF_ENABLED?.trim().toLowerCase();
  if (enabled === undefined || enabled === "" || /^(0|false|no)$/u.test(enabled)) return undefined;
  if (!/^(1|true|yes)$/u.test(enabled)) throw new Error("CAD_PDF_ENABLED must be true or false.");
  const configuredRoot = env.CAD_PDF_STORAGE_ROOT?.trim();
  if (!configuredRoot || configuredRoot.includes("\0"))
    throw new Error("Enabled PDF service requires an explicit CAD_PDF_STORAGE_ROOT.");
  const pythonExecutable = env.CAD_PDF_PYTHON_EXECUTABLE?.trim();
  if (pythonExecutable?.includes("\0")) throw new Error("Invalid PDF service Python executable.");
  const rawMemory = env.CAD_PDF_MEMORY_LIMIT_MIB?.trim();
  const memoryLimitMiB = rawMemory === undefined || rawMemory === "" ? 192 : Number(rawMemory);
  if (!/^\d+$/u.test(rawMemory || "192") || !Number.isInteger(memoryLimitMiB)
    || memoryLimitMiB < 128 || memoryLimitMiB > 512)
    throw new Error("CAD_PDF_MEMORY_LIMIT_MIB must be an integer between 128 and 512.");
  const indexCodec = env.CAD_PDF_INDEX_CODEC?.trim() || "legacy-v1";
  if (indexCodec !== "legacy-v1" && indexCodec !== "clip-pool-v2")
    throw new Error("CAD_PDF_INDEX_CODEC must be legacy-v1 or clip-pool-v2.");
  const qualificationFile = env.CAD_PDF_NATIVE_TEXT_INVENTORY_QUALIFICATION_FILE?.trim();
  if (env.CAD_PDF_NATIVE_TEXT_INVENTORY_QUALIFICATION_FILE !== undefined
    && (!qualificationFile || qualificationFile.includes("\0") || indexCodec !== "clip-pool-v2"))
    throw new Error("CAD_PDF_NATIVE_TEXT_INVENTORY_QUALIFICATION_FILE requires a valid explicit path and clip-pool-v2.");
  return {
    rootDirectory: resolve(configuredRoot),
    ...(pythonExecutable ? {pythonExecutable} : {}),
    memoryLimitMiB, indexCodec,
    ...(qualificationFile ? {nativeTextInventoryQualificationFile: resolve(qualificationFile)} : {})
  };
}

/** These are operator grants, never an HTTP/job option. Keep the exact captured
 * list independent of both the caller and later mutations in an engine port. */
export function capturePdfNativeTextInventoryQualifications(values: readonly DrawingDocumentNativeTextInventoryQualification[] | undefined) {
  if (values === undefined) return undefined;
  const captured = structuredClone(values);
  requireDrawingDocumentNativeTextInventoryQualification(DRAWING_DOCUMENT_ENGINE_BUNDLE.indexParserProfile, captured);
  return Object.freeze(captured.map(value => Object.freeze({...value, parserProfiles: Object.freeze([...value.parserProfiles])})));
}

/** Read only the explicitly selected operator file. No env file, source bytes,
 * request paths or credentials are read here. Bound allocation before reading
 * so a file growing after stat cannot allocate an unbounded readFile buffer. */
export async function loadPdfNativeTextInventoryQualifications(config: PdfServiceConfiguration | undefined) {
  if (config === undefined || config.nativeTextInventoryQualificationFile === undefined) return undefined;
  if (config.indexCodec !== "clip-pool-v2") throw new Error("Native text inventory qualification requires clip-pool-v2.");
  let handle: Awaited<ReturnType<typeof open>> | undefined;
  try {
    const configured = config.nativeTextInventoryQualificationFile;
    if (typeof configured !== "string" || !configured.trim() || configured.includes("\0")) throw new Error("Invalid operator path.");
    const file = resolve(configured), before = await lstat(file, {bigint: true});
    if (!before.isFile() || before.isSymbolicLink() || before.size < 1n || before.size > 65536n) throw new Error("Invalid operator file.");
    handle = await open(file, "r"); const stat = await handle.stat({bigint: true});
    if (!stat.isFile() || stat.ino !== before.ino || stat.dev !== before.dev || stat.size !== before.size || stat.mtimeNs !== before.mtimeNs)
      throw new Error("Changed operator file.");
    const bytes = Buffer.alloc(65537); let size = 0;
    while (size < bytes.length) {const read = await handle.read(bytes, size, bytes.length - size); if (!read.bytesRead) break; size += read.bytesRead;}
    if (size < 1 || size > 65536 || BigInt(size) !== stat.size) throw new Error("Invalid operator file size.");
    const after = await handle.stat({bigint: true}), pathAfter = await lstat(file, {bigint: true});
    if (after.size !== stat.size || after.mtimeNs !== stat.mtimeNs || after.ino !== stat.ino || after.dev !== stat.dev
      || !pathAfter.isFile() || pathAfter.isSymbolicLink() || pathAfter.ino !== stat.ino || pathAfter.dev !== stat.dev
      || pathAfter.size !== stat.size || pathAfter.mtimeNs !== stat.mtimeNs) throw new Error("Changed operator file.");
    const value = JSON.parse(new TextDecoder("utf-8", {fatal: true}).decode(bytes.subarray(0, size)));
    return capturePdfNativeTextInventoryQualifications(value as readonly DrawingDocumentNativeTextInventoryQualification[]);
  } catch {throw new Error("The PDF native text inventory qualification file is unavailable or invalid.");}
  finally {await handle?.close();}
}
