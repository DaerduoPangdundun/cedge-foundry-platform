/** Public bridge failures contain bounded metadata, never a server response body or stack. */
export const FREE_APPLICATION_ERROR_MESSAGES = {
  AUTH_REQUIRED: "Sign in to continue.",
  ACCESS_DENIED: "You do not have permission to access this content.",
  PUBLICATION_CHANGED: "Application publication changed. Reload the application.",
  BINDING_CHANGED: "Application binding changed. Reload the application.",
  SOURCE_CHANGED: "The source file changed. Refresh the application before reopening this task.",
  RESULT_CHANGED: "The saved result changed. Refresh the application before reopening it.",
  STATE_CHANGED: "Application state changed. Refresh the application and try again.",
  RESOURCE_MISSING: "The requested content is no longer available.",
  NETWORK_UNAVAILABLE: "The platform connection failed. Check the connection and try again.",
  SERVICE_UNAVAILABLE: "The platform service is temporarily unavailable. Try again shortly.",
  SERVICE_FAILURE: "The platform service could not complete this operation. Try again shortly.",
  REQUEST_INVALID: "This request could not be accepted. Check the selected inputs.",
  REQUEST_BUSY: "Too many application requests. Wait for the current operation to finish.",
  REQUEST_TIMEOUT: "The application operation timed out.",
  PDF_COMPARE_CAPACITY: "The selected native PDF comparison exceeds the current capacity. Choose a smaller explicit comparison range.",
  FRAME_CLOSED: "Application frame was closed. Reload the application.",
  OPERATION_CANCELLED: "The operation was cancelled.",
  OPERATION_FAILED: "Application operation failed. Try again."
} as const;

export type FreeApplicationErrorCode = keyof typeof FREE_APPLICATION_ERROR_MESSAGES;
export const FREE_APPLICATION_ERROR_PHASES = ["load_application", "check_publication", "frame", "bridge", "tool", "task_open",
  "task_save", "scene_load", "upload", "state", "download"] as const;
export type FreeApplicationErrorPhase = typeof FREE_APPLICATION_ERROR_PHASES[number];
export type FreeApplicationErrorInfo = {
  version: 1; code: FreeApplicationErrorCode; phase: FreeApplicationErrorPhase; status?: number; requestId?: string;
};

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
function httpStatus(value: unknown): number | undefined {
  return typeof value === "number" && Number.isInteger(value) && value >= 400 && value <= 599 ? value : undefined;
}

/** Use only actual comparisons or an allowlisted, status-matched server failure to create a specific code. */
export class FreeApplicationOperationError extends Error {
  constructor(readonly code: FreeApplicationErrorCode, readonly phase: FreeApplicationErrorPhase, readonly status?: number,
    options?: ErrorOptions) {
    super(FREE_APPLICATION_ERROR_MESSAGES[code], options);
    this.name = "FreeApplicationOperationError";
  }
}

const CONFLICT_MESSAGES: Readonly<Record<string, FreeApplicationErrorCode>> = {
  "application publication changed; reload the application": "PUBLICATION_CHANGED",
  "application publication is unavailable": "PUBLICATION_CHANGED",
  "application task publication changed": "PUBLICATION_CHANGED",
  "application task Agent publication changed": "BINDING_CHANGED",
  "application Agent publication changed; publish an updated application explicitly": "BINDING_CHANGED",
  "task source file changed": "SOURCE_CHANGED",
  "application task source file changed": "SOURCE_CHANGED",
  "application result source file changed": "SOURCE_CHANGED",
  "application result source reference changed": "SOURCE_CHANGED",
  "application result seal changed": "RESULT_CHANGED",
  "task result seal changed": "RESULT_CHANGED"
};
const CONFLICT_CODES = new Set<FreeApplicationErrorCode>(["PUBLICATION_CHANGED", "BINDING_CHANGED", "SOURCE_CHANGED", "RESULT_CHANGED", "STATE_CHANGED"]);

export function classifyFreeApplicationError(error: unknown, phase: FreeApplicationErrorPhase): FreeApplicationErrorInfo {
  if (error instanceof FreeApplicationOperationError) {
    if (error.code === "PDF_COMPARE_CAPACITY") return error.phase === "tool" && error.status === undefined
      ? {version: 1, code: error.code, phase: "tool"} : {version: 1, code: "OPERATION_FAILED", phase};
    const status = httpStatus(error.status);
    return { version: 1, code: error.code, phase: error.phase, ...(status ? {status} : {}) };
  }
  const candidate = object(error), status = httpStatus(candidate.status), body = object(candidate.body);
  let code: FreeApplicationErrorCode = "OPERATION_FAILED";
  if (status === 401) code = "AUTH_REQUIRED";
  else if (status === 403) code = "ACCESS_DENIED";
  else if (status === 409) {
    // Unknown conflicts are not assumed to mean that a source, publication or binding changed.
    code = typeof body.code === "string" && CONFLICT_CODES.has(body.code as FreeApplicationErrorCode)
      ? body.code as FreeApplicationErrorCode
      : typeof candidate.message === "string" ? CONFLICT_MESSAGES[candidate.message] ?? "STATE_CHANGED" : "STATE_CHANGED";
  } else if (status === 404 || status === 410) code = "RESOURCE_MISSING";
  else if (status === 408) code = "REQUEST_TIMEOUT";
  else if (status === 429) code = "REQUEST_BUSY";
  else if ([502, 503, 504].includes(status ?? 0)) code = "SERVICE_UNAVAILABLE";
  else if (status && status >= 500) code = "SERVICE_FAILURE";
  else if (status) code = "REQUEST_INVALID";
  else if (error instanceof Error && error.name === "AbortError") code = "OPERATION_CANCELLED";
  else if (error instanceof Error && error.name === "TimeoutError") code = "REQUEST_TIMEOUT";
  else if (error instanceof TypeError && /^(?:Failed to fetch|fetch failed|Network request failed|Load failed|NetworkError when attempting to fetch resource\.?)[.!]?$/iu.test(error.message)) code = "NETWORK_UNAVAILABLE";
  return { version: 1, code, phase, ...(status ? {status} : {}) };
}

export function freeApplicationPhase(operation: string): FreeApplicationErrorPhase {
  if (["runTool", "enqueueTask", "retryTaskJob"].includes(operation)) return "tool";
  if (["openTask", "listTasks", "openTaskJob", "listTaskJobs"].includes(operation)) return "task_open";
  if (operation === "saveTask") return "task_save";
  if (["previewCad", "previewDocument", "previewMap", "previewFunctionMap", "readBinary", "openApplicationResult"].includes(operation)) return "scene_load";
  if (operation === "uploadFile") return "upload";
  if (["loadApplicationState", "saveApplicationState"].includes(operation)) return "state";
  if (["downloadText", "downloadTable"].includes(operation)) return "download";
  return "bridge";
}

export function withFreeApplicationPhase(error: unknown, phase: FreeApplicationErrorPhase): FreeApplicationOperationError {
  if (error instanceof FreeApplicationOperationError) return error;
  const info = classifyFreeApplicationError(error, phase);
  return new FreeApplicationOperationError(info.code, info.phase, info.status, {cause: error});
}

export function serializeFreeApplicationError(error: unknown, operation: string, requestId: string) {
  const info = classifyFreeApplicationError(error, freeApplicationPhase(operation));
  const errorInfo: FreeApplicationErrorInfo = {...info, ...(/^\d{1,16}$/u.test(requestId) ? {requestId} : {})};
  // Older CAD publications rely on this exact public 404 to reopen their legacy saved reference.
  const legacyHistoryMissing = info.status === 404 && object(error).message === "task history not found";
  return {error: legacyHistoryMissing ? "task history not found" : FREE_APPLICATION_ERROR_MESSAGES[info.code], errorInfo};
}
