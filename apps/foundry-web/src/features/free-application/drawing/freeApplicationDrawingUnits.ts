import { FreeApplicationOperationError, type FreeApplicationErrorCode } from "../bridge/freeApplicationErrors";

export type FreeApplicationDrawingUnitsReference = Readonly<{ resultId: string; sha256: string }>;
export type FreeApplicationDrawingUnitsContext = {
  projectId: string;
  resourceIds: readonly string[];
  publicAccess?: boolean;
};
export type FreeApplicationDrawingUnitsSource = Readonly<{
  resultId: string;
  resultSha256: string;
  projectId: string;
  sourceResourceId: string;
  fileId: string;
  sourceSha256: string;
  fileName: string;
}>;
export type FreeApplicationDrawingUnitsReaders = {
  /** Must freshly open an authorized application result, never an iframe result body. */
  openResult: (reference: FreeApplicationDrawingUnitsReference, signal?: AbortSignal) => Promise<unknown>;
  /** Return current metadata for the exact project/resource/file, or null if absent. */
  readCurrentFile: (source: FreeApplicationDrawingUnitsSource, signal?: AbortSignal) => Promise<unknown>;
};

const object = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const id = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= 512
  && value === value.trim() && !/[\u0000-\u001f\u007f]/u.test(value);
const sha = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{64}$/u.test(value);
const cadName = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= 512
  && /\.(?:dwg|dxf)$/iu.test(value) && !/[\u0000-\u001f\u007f]/u.test(value);
const fail = (code: FreeApplicationErrorCode, status: number): never => { throw new FreeApplicationOperationError(code, "bridge", status); };

function assertContext(context: FreeApplicationDrawingUnitsContext): void {
  if (context.publicAccess) fail("ACCESS_DENIED", 403);
  if (!id(context.projectId) || !Array.isArray(context.resourceIds)) fail("REQUEST_INVALID", 400);
}

/** Only this sealed locator crosses the sandbox boundary; units and targets do not. */
export function freeApplicationDrawingUnitsReference(value: unknown): FreeApplicationDrawingUnitsReference {
  const request = object(value);
  if (Object.keys(request).length !== 2 || !Object.hasOwn(request, "resultId") || !Object.hasOwn(request, "sha256")
    || !id(request.resultId) || request.resultId.length > 200 || !sha(request.sha256)) return fail("REQUEST_INVALID", 400);
  return Object.freeze({ resultId: request.resultId, sha256: request.sha256 });
}

/** Pure projection from a host-authorized, sealed inspect result to one file identity. */
export function freeApplicationDrawingUnitsSource(reference: FreeApplicationDrawingUnitsReference, opened: unknown,
  context: FreeApplicationDrawingUnitsContext): FreeApplicationDrawingUnitsSource {
  assertContext(context);
  const request = freeApplicationDrawingUnitsReference(reference), envelope = object(opened);
  if (envelope.resultId !== request.resultId || envelope.sha256 !== request.sha256) return fail("RESULT_CHANGED", 409);
  const result = object(envelope.result), drawing = object(result.drawing);
  if (result.ok !== true || result.kind !== "agent_cad" || result.operation !== "inspect") return fail("REQUEST_INVALID", 400);
  if (result.projectId !== context.projectId || drawing.sourceScope !== "project_file"
    || (drawing.sourceOrigin !== undefined && drawing.sourceOrigin !== "project_file")
    || (drawing.projectId !== undefined && drawing.projectId !== context.projectId)
    || !id(drawing.sourceResourceId) || !context.resourceIds.includes(drawing.sourceResourceId)) return fail("ACCESS_DENIED", 403);
  if (!id(drawing.fileId) || !sha(drawing.sourceSha256) || !cadName(drawing.name)
    || (drawing.sourceFileId !== undefined && drawing.sourceFileId !== drawing.fileId)) return fail("REQUEST_INVALID", 400);
  return Object.freeze({ resultId: request.resultId, resultSha256: request.sha256, projectId: context.projectId,
    sourceResourceId: drawing.sourceResourceId, fileId: drawing.fileId, sourceSha256: drawing.sourceSha256, fileName: drawing.name });
}

/** Metadata must be from a current file listing, without historical branch/transaction selectors. */
export function assertCurrentDrawingUnitsSource(source: FreeApplicationDrawingUnitsSource, currentFile: unknown): FreeApplicationDrawingUnitsSource {
  if (currentFile === null || currentFile === undefined) return fail("RESOURCE_MISSING", 404);
  const file = object(currentFile);
  if (file.projectId !== source.projectId || file.resourceId !== source.sourceResourceId) return fail("ACCESS_DENIED", 403);
  if (file.fileId !== source.fileId || !sha(file.sha256) || file.sha256 !== source.sourceSha256) return fail("SOURCE_CHANGED", 409);
  if (!cadName(file.fileName) || !Number.isSafeInteger(file.sizeBytes) || Number(file.sizeBytes) <= 0) return fail("REQUEST_INVALID", 400);
  // A same-byte rename is safe; the existing panel should display the current name.
  return Object.freeze({ ...source, fileName: file.fileName });
}

/** Bounded host orchestration only. No model call, conversion, calculation or policy mutation. */
export async function resolveFreeApplicationDrawingUnits(value: unknown, context: FreeApplicationDrawingUnitsContext,
  readers: FreeApplicationDrawingUnitsReaders, signal?: AbortSignal): Promise<FreeApplicationDrawingUnitsSource> {
  assertContext(context);
  const reference = freeApplicationDrawingUnitsReference(value);
  signal?.throwIfAborted();
  const opened = await readers.openResult(reference, signal);
  signal?.throwIfAborted();
  const source = freeApplicationDrawingUnitsSource(reference, opened, context);
  const currentFile = await readers.readCurrentFile(source, signal);
  signal?.throwIfAborted();
  return assertCurrentDrawingUnitsSource(source, currentFile);
}
