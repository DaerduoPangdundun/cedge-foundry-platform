/** Error keys are separate from drawing evidence, measurements and retryable task requests. */
export const CAD_ERROR_KEYS = ["failed", "networkUnavailable", "sessionRequired", "accessDenied", "publicationChanged", "bindingChanged",
  "sourceChanged", "resultChanged", "paginationChanged", "stateChanged", "resourceMissing", "serviceUnavailable", "serviceFailure", "requestInvalid",
  "pdfComparisonCapacity", "requestBusy", "requestTimeout", "frameClosed", "operationCancelled"] as const;
export type CadFailure = typeof CAD_ERROR_KEYS[number];
export type CadApplicationError = "" | "unsupported" | "outputNameRequired" | CadFailure;

const ERROR_KEYS: Readonly<Record<string, CadFailure>> = {
  AUTH_REQUIRED: "sessionRequired", ACCESS_DENIED: "accessDenied", PUBLICATION_CHANGED: "publicationChanged", BINDING_CHANGED: "bindingChanged",
  SOURCE_CHANGED: "sourceChanged", RESULT_CHANGED: "resultChanged", CAD_PAGINATION_CHANGED: "paginationChanged", STATE_CHANGED: "stateChanged", RESOURCE_MISSING: "resourceMissing",
  NETWORK_UNAVAILABLE: "networkUnavailable", SERVICE_UNAVAILABLE: "serviceUnavailable", SERVICE_FAILURE: "serviceFailure",
  PDF_COMPARE_CAPACITY: "pdfComparisonCapacity", REQUEST_INVALID: "requestInvalid", REQUEST_BUSY: "requestBusy", REQUEST_TIMEOUT: "requestTimeout", FRAME_CLOSED: "frameClosed",
  OPERATION_CANCELLED: "operationCancelled", OPERATION_FAILED: "failed"
};

export class CadPaginationChangedError extends Error {
  readonly code = "CAD_PAGINATION_CHANGED";
  constructor() { super("The task's page snapshot changed."); }
}

/** Only a typed tool continuation conflict becomes this task's pagination recovery prompt. */
export function cadPaginationChanged(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const failure = error as {code?: unknown; phase?: unknown; status?: unknown};
  return failure.code === "RESULT_CHANGED" && failure.phase === "tool" && failure.status === 409;
}

// The live API can still bundle an older SDK. Match only the host's fixed public strings, never arbitrary server text.
const LEGACY_ERRORS: Readonly<Record<string, CadFailure>> = {
  "Sign in to continue.": "sessionRequired",
  "You do not have permission to access this content.": "accessDenied",
  "Application publication changed. Reload the application.": "publicationChanged",
  "Application binding changed. Reload the application.": "bindingChanged",
  "The source file changed. Refresh the application before reopening this task.": "sourceChanged",
  "The saved result changed. Refresh the application before reopening it.": "resultChanged",
  "Application state changed. Refresh the application and try again.": "stateChanged",
  "The requested content is no longer available.": "resourceMissing",
  "The platform connection failed. Check the connection and try again.": "networkUnavailable",
  "The platform service is temporarily unavailable. Try again shortly.": "serviceUnavailable",
  "The platform service could not complete this operation. Try again shortly.": "serviceFailure",
  "The selected native PDF comparison exceeds the current capacity. Choose a smaller explicit comparison range.": "pdfComparisonCapacity",
  "This request could not be accepted. Check the selected inputs.": "requestInvalid",
  "Too many application requests. Wait for the current operation to finish.": "requestBusy",
  "Too many application requests.": "requestBusy",
  "The application operation timed out.": "requestTimeout",
  "Application frame was closed.": "frameClosed",
  "Application frame was closed. Reload the application.": "frameClosed",
  "The operation was cancelled.": "operationCancelled",
  "Application operation failed. Try again.": "failed"
};

export function cadApplicationFailure(error: unknown): CadFailure {
  if (!error || typeof error !== "object") return "failed";
  const candidate = error as {code?: unknown; message?: unknown};
  if (typeof candidate.code === "string" && Object.hasOwn(ERROR_KEYS, candidate.code)) return ERROR_KEYS[candidate.code]!;
  if (typeof candidate.message === "string" && Object.hasOwn(LEGACY_ERRORS, candidate.message)) return LEGACY_ERRORS[candidate.message]!;
  return "failed";
}
