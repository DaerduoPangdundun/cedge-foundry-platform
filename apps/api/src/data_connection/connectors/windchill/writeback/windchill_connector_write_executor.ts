import { Buffer } from "node:buffer";
import type {
  ActionSavedObjectPreview,
  WriteExecutionOutboxRecord,
  WriteExecutorDryRunResult,
  WriteExecutorExecutionResult,
  WriteExecutorMutationFailureKind,
  WriteExecutorMutationAudit,
  WriteExecutorPreflightPlan,
  WriteExecutorPreflightResult,
  WriteOperation,
  WriteProposalRecord
} from "#shared/actions";
import type { PlatformGovernedWriteExecutor } from "../../../../actions/proposals/write_proposal_service.js";

const WINDCHILL_REAL_WRITE_FLAG = "WINDCHILL_REAL_WRITE_ENABLED";
const DEFAULT_MUTATION_TIMEOUT_MS = 10000;
const DEFAULT_WRS_API_ROOT = "/Windchill/servlet/odata";
const DEFAULT_HEALTH_PATH = "/Windchill/servlet/odata/DataAdmin/Containers?$top=1";
const DEFAULT_PREVIEW_LIMIT = 25;
export const WINDCHILL_MUTATION_MAX_RESPONSE_BYTES = 1024 * 1024;

export interface WindchillMutationSubmitRequest {
  method: string;
  endpoint: string;
  payload: unknown;
  outbox: WriteExecutionOutboxRecord;
}

export interface WindchillMutationSubmitResult {
  ok: boolean;
  status?: number;
  statusText?: string;
  retryable: boolean;
  mutationSubmitted?: boolean;
  transportCompleted?: boolean;
  responsePreview?: unknown;
  blockers?: string[];
  warnings?: string[];
}

export interface WindchillMutationSubmitter {
  submit(request: WindchillMutationSubmitRequest, options?: { signal?: AbortSignal }): Promise<WindchillMutationSubmitResult>;
}

export interface WindchillPreflightChecker {
  check(plan: WriteExecutorPreflightPlan, options?: { signal?: AbortSignal }): Promise<WriteExecutorPreflightResult>;
}

export interface WindchillExecutorSourceConfig {
  baseUrl?: string;
  apiRoot: string;
  username?: string;
  password?: string;
  timeoutMs: number;
  previewLimit: number;
  domains: string[];
  projectIds: string[];
  healthPath: string;
}

export interface WindchillGovernedWriteExecutorOptions {
  realWriteEnabled?: () => boolean;
  submitter?: WindchillMutationSubmitter;
  preflightChecker?: WindchillPreflightChecker;
}

export function createWindchillGovernedWriteExecutor(
  options: WindchillGovernedWriteExecutorOptions = {}
): PlatformGovernedWriteExecutor {
  return {
    name: "windchill-governed-write-executor-v0",
    parameterValue: windchillExecutorParameterValue,
    readiness: windchillExecutorReadiness,
    dryRun: async (proposal) => windchillExecutorDryRun(proposal, options.realWriteEnabled),
    execute: async (outbox, executionOptions) => windchillExecutorExecute(outbox, options, executionOptions)
  };
}

function windchillExecutorReadiness(proposal: WriteProposalRecord) {
  const blockers: string[] = [];
  const warnings: string[] = [];
  const checks: string[] = [];
  switch (proposal.operation) {
    case "create_part":
      if (
        sameStringParameter(proposal, "existingPartNumber", "partNumber")
        || stringParameter(proposal, "existingObjectId")
      ) {
        blockers.push("Windchill part appears to already exist; create_part requires a non-existing part number.");
      }
      checks.push("Create-part readiness checked for duplicate part markers.");
      break;
    case "update_document":
      addWindchillVersionConflictReadiness(proposal, blockers, "document");
      if (!["Title", "Comments", "Description"].includes(stringParameter(proposal, "propertyName") ?? "")) {
        blockers.push("Document update propertyName must be Title, Comments, or Description.");
      }
      checks.push("Document update readiness checked for property and version conflict markers.");
      break;
    case "update_bom":
      addWindchillVersionConflictReadiness(proposal, blockers, "BOM parent");
      if (
        ["add_use", "update_quantity"].includes(stringParameter(proposal, "bomAction") ?? "")
        && Number(proposal.parameters?.quantity ?? 1) <= 0
      ) {
        blockers.push("BOM add/update quantity must be greater than zero.");
      }
      checks.push("BOM readiness checked for parent/child, quantity, action, and version conflict markers.");
      break;
    default:
      blockers.push(`Unsupported Windchill operation '${proposal.operation}'.`);
  }
  if (!stringParameter(proposal, "traceCode")) {
    warnings.push("No traceCode/change-ticket parameter is attached.");
  }
  return { blockers, warnings, checks };
}

function addWindchillVersionConflictReadiness(
  proposal: WriteProposalRecord,
  blockers: string[],
  label: string
): void {
  const expectedVersion = windchillReadinessString(proposal, "expectedVersion")
    ?? windchillReadinessString(proposal, "expectedRevision");
  const currentVersion = stringParameter(proposal, "currentVersion") ?? stringParameter(proposal, "currentRevision");
  if (expectedVersion && currentVersion && expectedVersion !== currentVersion) {
    blockers.push(`Version conflict for ${label}: expected ${expectedVersion}, current ${currentVersion}.`);
  }
}

function windchillReadinessString(proposal: WriteProposalRecord, parameterId: string): string | undefined {
  const value = stringParameter(proposal, parameterId) ?? windchillExecutorParameterValue(proposal, parameterId);
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function windchillExecutorParameterValue(proposal: WriteProposalRecord, parameterId: string): unknown {
  if (proposal.operation === "update_document") {
    switch (parameterId) {
      case "documentNumber":
        return firstSavedObjectTargetString(proposal, "documentNumber", "Number", "number", "Document Number", "objectId");
      case "expectedVersion":
      case "expectedRevision":
        return firstSavedObjectTargetString(proposal, "Version", "version", "Revision", "revision");
      case "expectedState":
        return firstSavedObjectTargetString(proposal, "State", "state", "LifeCycleState", "lifecycleState");
      default:
        return undefined;
    }
  }
  if (proposal.operation === "update_bom") {
    switch (parameterId) {
      case "parentNumber":
        return firstSavedObjectTargetString(proposal, "parentNumber", "ParentNumber", "Number", "number", "objectId");
      case "childNumber":
        return firstSavedObjectTargetString(proposal, "childNumber", "ChildNumber");
      case "expectedVersion":
      case "expectedRevision":
        return firstSavedObjectTargetString(proposal, "Version", "version", "Revision", "revision");
      case "expectedState":
        return firstSavedObjectTargetString(proposal, "State", "state", "LifeCycleState", "lifecycleState");
      default:
        return undefined;
    }
  }
  return undefined;
}

function sameStringParameter(proposal: WriteProposalRecord, left: string, right: string): boolean {
  const leftValue = stringParameter(proposal, left);
  const rightValue = stringParameter(proposal, right);
  return Boolean(leftValue && rightValue && leftValue === rightValue);
}

export function createWindchillWrsMutationSubmitter(
  options: {
    config?: WindchillExecutorSourceConfig;
    fetch?: typeof fetch;
  } = {}
): WindchillMutationSubmitter {
  const config = options.config ?? windchillExecutorSourceConfig();
  const fetchImpl = governedWindchillFetch(options.fetch ?? globalThis.fetch, config.baseUrl);
  return {
    submit: (request, executionOptions) => submitWindchillMutation(config, fetchImpl, request, executionOptions)
  };
}

export function createWindchillWrsPreflightChecker(
  options: {
    config?: WindchillExecutorSourceConfig;
    fetch?: typeof fetch;
  } = {}
): WindchillPreflightChecker {
  const config = options.config ?? windchillExecutorSourceConfig();
  const fetchImpl = governedWindchillFetch(options.fetch ?? globalThis.fetch, config.baseUrl);
  return {
    check: (plan, executionOptions) => checkWindchillPreflight(config, fetchImpl, plan, executionOptions)
  };
}

function windchillExecutorDryRun(
  proposal: WriteProposalRecord,
  realWriteEnabled: (() => boolean) | undefined
): WriteExecutorDryRunResult {
  const blockers: string[] = [];
  const warnings: string[] = [];
  const method = methodForOperation(proposal.operation);
  const endpoint = endpointForOperation(proposal.operation) ?? proposal.actions[0]?.endpoint;
  const payloadPreview = payloadForOperation(proposal);
  const preflight = preflightForOperation(proposal, endpoint);
  if (!method || !endpoint) {
    blockers.push(`Unsupported Windchill operation '${proposal.operation}'.`);
  }
  if (!stringParameter(proposal, "traceCode")) {
    warnings.push("No traceCode/change-ticket parameter is attached.");
  }
  return {
    ok: blockers.length === 0,
    checkedAt: new Date().toISOString(),
    executorName: "windchill-governed-write-executor-v0",
    operation: proposal.operation,
    ...(method ? { method } : {}),
    ...(endpoint ? { endpoint } : {}),
    payloadPreview,
    ...(preflight ? { preflight } : {}),
    blockers,
    warnings,
    realWriteEnabled: realWriteEnabled ? realWriteEnabled() : process.env[WINDCHILL_REAL_WRITE_FLAG] === "true",
    mutationSubmitted: false
  };
}

async function windchillExecutorExecute(
  outbox: WriteExecutionOutboxRecord,
  options: WindchillGovernedWriteExecutorOptions,
  executionOptions: { signal?: AbortSignal } = {}
): Promise<WriteExecutorExecutionResult> {
  const realWriteEnabled = options.realWriteEnabled ? options.realWriteEnabled() : process.env[WINDCHILL_REAL_WRITE_FLAG] === "true";
  if (!realWriteEnabled) {
    return windchillExecutorBlocked(outbox, [`${WINDCHILL_REAL_WRITE_FLAG} is not enabled.`], false);
  }
  const method = outbox.executorDryRun?.method;
  const endpoint = outbox.executorDryRun?.endpoint;
  if (!method || !endpoint) {
    return windchillExecutorBlocked(outbox, ["Executor dry-run did not provide a WRS method and endpoint."], false);
  }
  const preflightChecker = options.preflightChecker ?? createWindchillWrsPreflightChecker();
  const preflight = await runWindchillPreflight(outbox, preflightChecker, executionOptions);
  if (preflight && !preflight.ok) {
    return {
      ...windchillExecutorBlocked(outbox, preflight.blockers, false),
      warnings: [...outbox.executorDryRun?.warnings ?? [], ...preflight.warnings],
      preflight,
      mutationAudit: mutationAuditBlockedBeforeSubmit(outbox, method, endpoint, preflight),
      responsePreview: {
        plannedMethod: method,
        plannedEndpoint: endpoint,
        payloadPreview: outbox.executorDryRun?.payloadPreview,
        preflight: preflight.responsePreview
      }
    };
  }
  const submitEndpoint = mutationEndpointForExecution(method, endpoint, preflight);
  const submitter = options.submitter ?? createWindchillWrsMutationSubmitter();
  const submitted = await submitter.submit({
    method,
    endpoint: submitEndpoint,
    payload: outbox.executorDryRun?.payloadPreview ?? {},
    outbox
  }, executionOptions);
  return {
    ok: submitted.ok,
    executed: submitted.ok,
    executedAt: new Date().toISOString(),
    executorName: "windchill-governed-write-executor-v0",
    operation: outbox.operation,
    mutationSubmitted: submitted.mutationSubmitted ?? true,
    retryable: submitted.retryable,
    blockers: submitted.ok ? [] : submitted.blockers ?? [`Windchill WRS returned HTTP ${submitted.status ?? "unknown"}.`],
    warnings: [...outbox.executorDryRun?.warnings ?? [], ...preflight?.warnings ?? [], ...submitted.warnings ?? []],
    ...(preflight ? { preflight } : {}),
    mutationAudit: mutationAuditFromSubmission(outbox, method, submitEndpoint, preflight, submitted),
    responsePreview: submitted.responsePreview
  };
}

async function runWindchillPreflight(
  outbox: WriteExecutionOutboxRecord,
  checker: WindchillPreflightChecker,
  executionOptions: { signal?: AbortSignal } = {}
): Promise<WriteExecutorPreflightResult | undefined> {
  const plan = outbox.executorDryRun?.preflight;
  if (!plan?.required) return undefined;
  return checker.check(plan, executionOptions);
}

function windchillExecutorBlocked(
  outbox: WriteExecutionOutboxRecord,
  blockers: string[],
  retryable: boolean
): WriteExecutorExecutionResult {
  return {
    ok: false,
    executed: false,
    executedAt: new Date().toISOString(),
    executorName: "windchill-governed-write-executor-v0",
    operation: outbox.operation,
    mutationSubmitted: false,
    retryable,
    blockers,
    warnings: outbox.executorDryRun?.warnings ?? [],
    responsePreview: {
      plannedMethod: outbox.executorDryRun?.method,
      plannedEndpoint: outbox.executorDryRun?.endpoint,
      payloadPreview: outbox.executorDryRun?.payloadPreview
    }
  };
}

async function submitWindchillMutation(
  config: WindchillExecutorSourceConfig,
  fetchImpl: typeof fetch,
  request: WindchillMutationSubmitRequest,
  options: { signal?: AbortSignal } = {}
): Promise<WindchillMutationSubmitResult> {
  if (!config.baseUrl) {
    return { ok: false, retryable: false, blockers: ["WINDCHILL_BASE_URL is not configured."] };
  }
  if (!config.username || !config.password) {
    return { ok: false, retryable: false, blockers: ["WINDCHILL_USERNAME and WINDCHILL_PASSWORD are not configured."] };
  }
  const controller = new AbortController();
  const abortFromCaller = () => controller.abort(options.signal?.reason);
  if (options.signal?.aborted) controller.abort(options.signal.reason);
  options.signal?.addEventListener("abort", abortFromCaller, { once: true });
  const timeout = setTimeout(() => controller.abort(), Math.max(config.timeoutMs, DEFAULT_MUTATION_TIMEOUT_MS));
  try {
    const authorization = `Basic ${Buffer.from(`${config.username}:${config.password}`).toString("base64")}`;
    const csrf = await windchillCsrfContext(config, fetchImpl, authorization, controller.signal);
    if (!csrf.ok) {
      return {
        ok: false,
        retryable: csrf.retryable,
        mutationSubmitted: false,
        transportCompleted: csrf.transportCompleted,
        responsePreview: csrf.responsePreview,
        blockers: csrf.blockers
      };
    }
    const headers = {
      accept: "application/json, */*;q=0.5",
      authorization,
      "content-type": "application/json",
      ...csrf.headers
    };
    if (request.outbox.operation === "update_document" && request.method.toUpperCase() === "PATCH") {
      return await submitWindchillDocumentUpdateMutation(config, fetchImpl, request, headers, controller.signal);
    }
    if (request.outbox.operation === "update_bom" && request.method.toUpperCase() === "PATCH") {
      return await submitWindchillBomUpdateMutation(config, fetchImpl, request, headers, controller.signal);
    }
    const response = await fetchImpl(windchillMutationUrl(config.baseUrl, request.endpoint), {
      method: request.method,
      headers,
      body: JSON.stringify(request.payload ?? {}),
      signal: controller.signal
    });
    const responsePreview = await responsePreviewFromResponse(response);
    return {
      ok: response.ok,
      status: response.status,
      statusText: response.statusText,
      retryable: response.status >= 500,
      mutationSubmitted: true,
      transportCompleted: true,
      responsePreview,
      ...(response.ok ? {} : { blockers: [`Windchill WRS returned HTTP ${response.status}${response.statusText ? ` ${response.statusText}` : ""}.`] })
    };
  } catch (error) {
    return {
      ok: false,
      retryable: false,
      mutationSubmitted: true,
      transportCompleted: false,
      blockers: [error instanceof Error ? error.message : "Windchill WRS mutation request failed."]
    };
  } finally {
    clearTimeout(timeout);
    options.signal?.removeEventListener("abort", abortFromCaller);
  }
}

async function submitWindchillDocumentUpdateMutation(
  config: WindchillExecutorSourceConfig,
  fetchImpl: typeof fetch,
  request: WindchillMutationSubmitRequest,
  headers: Record<string, string>,
  signal: AbortSignal
): Promise<WindchillMutationSubmitResult> {
  const checkoutResponse = await fetchImpl(windchillMutationUrl(config.baseUrl ?? "", windchillDocumentActionEndpoint(request.endpoint, "CheckOut")), {
    method: "POST",
    headers,
    body: "{}",
    signal
  });
  const checkoutPreview = await responsePreviewFromResponse(checkoutResponse);
  if (!checkoutResponse.ok) {
    return windchillDocumentSequenceResult(checkoutResponse, {
      checkout: checkoutPreview
    });
  }

  const workingCopyId = stringField(checkoutPreview, "ID");
  const workingCopyEndpoint = workingCopyId
    ? windchillEntityEndpointForId(request.endpoint, workingCopyId)
    : request.endpoint;
  try {
    const patchResponse = await fetchImpl(windchillMutationUrl(config.baseUrl ?? "", workingCopyEndpoint), {
      method: "PATCH",
      headers,
      body: JSON.stringify(request.payload ?? {}),
      signal
    });
    const patchPreview = await responsePreviewFromResponse(patchResponse);
    if (!patchResponse.ok) {
      const undoCheckout = await windchillBestEffortUndoCheckout(config, fetchImpl, workingCopyEndpoint, headers);
      return windchillDocumentSequenceResult(patchResponse, {
        checkout: checkoutPreview,
        patch: patchPreview,
        undoCheckout
      });
    }

    const checkinResponse = await fetchImpl(windchillMutationUrl(config.baseUrl ?? "", windchillDocumentActionEndpoint(workingCopyEndpoint, "CheckIn")), {
      method: "POST",
      headers,
      body: "{}",
      signal
    });
    const checkinPreview = await responsePreviewFromResponse(checkinResponse);
    const undoCheckout = checkinResponse.ok
      ? undefined
      : await windchillBestEffortUndoCheckout(config, fetchImpl, workingCopyEndpoint, headers);
    return windchillDocumentSequenceResult(checkinResponse, {
      checkout: checkoutPreview,
      patch: patchPreview,
      checkin: checkinPreview,
      ...(undoCheckout ? { undoCheckout } : {})
    });
  } catch (error) {
    const undoCheckout = await windchillBestEffortUndoCheckout(config, fetchImpl, workingCopyEndpoint, headers);
    return windchillSequenceTransportFailure(error, { checkout: checkoutPreview, undoCheckout });
  }
}

async function windchillBestEffortUndoCheckout(
  config: WindchillExecutorSourceConfig,
  fetchImpl: typeof fetch,
  workingCopyEndpoint: string,
  headers: Record<string, string>,
  domain: "DocMgmt" | "ProdMgmt" = "DocMgmt"
): Promise<unknown> {
  try {
    return await windchillUndoCheckout(
      config,
      fetchImpl,
      workingCopyEndpoint,
      headers,
      AbortSignal.timeout(Math.max(1000, Math.min(config.timeoutMs, 10_000))),
      domain
    );
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

async function windchillUndoCheckout(
  config: WindchillExecutorSourceConfig,
  fetchImpl: typeof fetch,
  workingCopyEndpoint: string,
  headers: Record<string, string>,
  signal: AbortSignal,
  domain: "DocMgmt" | "ProdMgmt" = "DocMgmt"
): Promise<unknown> {
  const actionEndpoint = domain === "ProdMgmt"
    ? windchillPartActionEndpoint(workingCopyEndpoint, "UndoCheckOut")
    : windchillDocumentActionEndpoint(workingCopyEndpoint, "UndoCheckOut");
  const response = await fetchImpl(windchillMutationUrl(config.baseUrl ?? "", actionEndpoint), {
    method: "POST",
    headers,
    body: "{}",
    signal
  });
  const preview = await responsePreviewFromResponse(response);
  return {
    ok: response.ok,
    status: response.status,
    statusText: response.statusText,
    responsePreview: preview
  };
}

function windchillDocumentSequenceResult(
  response: Response,
  responsePreview: unknown
): WindchillMutationSubmitResult {
  return {
    ok: response.ok,
    status: response.status,
    statusText: response.statusText,
    retryable: response.status >= 500,
    mutationSubmitted: true,
    transportCompleted: true,
    responsePreview,
    ...(response.ok ? {} : { blockers: [`Windchill WRS returned HTTP ${response.status}${response.statusText ? ` ${response.statusText}` : ""}.`] })
  };
}

function windchillDocumentActionEndpoint(entityEndpoint: string, actionName: "CheckOut" | "CheckIn" | "UndoCheckOut"): string {
  return `${entityEndpoint.replace(/\/+$/, "")}/PTC.DocMgmt.${actionName}`;
}

async function submitWindchillBomUpdateMutation(
  config: WindchillExecutorSourceConfig,
  fetchImpl: typeof fetch,
  request: WindchillMutationSubmitRequest,
  headers: Record<string, string>,
  signal: AbortSignal
): Promise<WindchillMutationSubmitResult> {
  const payload = objectPayload(request.payload);
  const action = stringField(payload, "Action") ?? "add_use";
  const childNumber = stringField(payload, "ChildNumber");
  if (!childNumber) {
    return windchillSequenceFailure(400, "Missing child part", false, {
      error: "update_bom requires ChildNumber in the executor payload."
    });
  }

  const checkoutResponse = await fetchImpl(windchillMutationUrl(config.baseUrl ?? "", windchillPartActionEndpoint(request.endpoint, "CheckOut")), {
    method: "POST",
    headers,
    body: JSON.stringify({ CheckOutNote: stringField(payload, "TraceCode") ?? "Governed Windchill BOM update" }),
    signal
  });
  const checkoutPreview = await responsePreviewFromResponse(checkoutResponse);
  if (!checkoutResponse.ok) {
    return windchillDocumentSequenceResult(checkoutResponse, {
      checkout: checkoutPreview
    });
  }

  const workingCopyId = stringField(checkoutPreview, "ID");
  const workingCopyEndpoint = workingCopyId
    ? windchillEntityEndpointForId(request.endpoint, workingCopyId)
    : request.endpoint;
  try {
    const mutation = action === "remove_use"
      ? await removeWindchillBomUse(config, fetchImpl, workingCopyEndpoint, childNumber, headers, signal)
      : action === "update_quantity"
        ? await updateWindchillBomUse(config, fetchImpl, workingCopyEndpoint, payload, childNumber, headers, signal)
        : await addWindchillBomUse(config, fetchImpl, workingCopyEndpoint, payload, childNumber, headers, signal);
    if (!mutation.ok) {
      const undoCheckout = await windchillBestEffortUndoCheckout(config, fetchImpl, workingCopyEndpoint, headers, "ProdMgmt");
      return windchillSequenceFailure(mutation.status, mutation.statusText, mutation.retryable, {
        checkout: checkoutPreview,
        [bomMutationPreviewKey(action)]: mutation.responsePreview,
        undoCheckout
      }, mutation.blockers);
    }

    const checkinResponse = await fetchImpl(windchillMutationUrl(config.baseUrl ?? "", windchillPartActionEndpoint(workingCopyEndpoint, "CheckIn")), {
      method: "POST",
      headers,
      body: JSON.stringify({ CheckInNote: stringField(payload, "TraceCode") ?? "Governed Windchill BOM update" }),
      signal
    });
    const checkinPreview = await responsePreviewFromResponse(checkinResponse);
    const undoCheckout = checkinResponse.ok
      ? undefined
      : await windchillBestEffortUndoCheckout(config, fetchImpl, workingCopyEndpoint, headers, "ProdMgmt");
    return windchillDocumentSequenceResult(checkinResponse, {
      checkout: checkoutPreview,
      [bomMutationPreviewKey(action)]: mutation.responsePreview,
      checkin: checkinPreview,
      ...(undoCheckout ? { undoCheckout } : {})
    });
  } catch (error) {
    const undoCheckout = await windchillBestEffortUndoCheckout(config, fetchImpl, workingCopyEndpoint, headers, "ProdMgmt");
    return windchillSequenceTransportFailure(error, { checkout: checkoutPreview, undoCheckout });
  }
}

function windchillSequenceTransportFailure(error: unknown, responsePreview: unknown): WindchillMutationSubmitResult {
  return {
    ok: false,
    retryable: true,
    mutationSubmitted: true,
    transportCompleted: false,
    blockers: [error instanceof Error ? error.message : "Windchill WRS mutation request failed."],
    responsePreview
  };
}

function bomMutationPreviewKey(action: string): "addUse" | "removeUse" | "updateUse" {
  if (action === "remove_use") return "removeUse";
  if (action === "update_quantity") return "updateUse";
  return "addUse";
}

async function addWindchillBomUse(
  config: WindchillExecutorSourceConfig,
  fetchImpl: typeof fetch,
  workingCopyEndpoint: string,
  payload: Record<string, unknown>,
  childNumber: string,
  headers: Record<string, string>,
  signal: AbortSignal
): Promise<WindchillMutationSubmitResult> {
  const childLookupEndpoint = `${apiRootFromEndpoint(workingCopyEndpoint)}/ProdMgmt/Parts?$filter=Number eq '${odataStringLiteral(childNumber)}'&$top=1`;
  const childResponse = await fetchImpl(windchillMutationUrl(config.baseUrl ?? "", childLookupEndpoint), {
    method: "GET",
    headers,
    signal
  });
  const childPreview = await responsePreviewFromResponse(childResponse);
  const child = firstWindchillRecord(childPreview);
  const childId = child ? firstStringField(child, "ID", "id") : undefined;
  if (!childResponse.ok || !childId) {
    return windchillSequenceFailure(childResponse.status, childResponse.statusText, childResponse.status >= 500, {
      childLookup: childPreview
    }, [`Windchill child part ${childNumber} was not found for BOM add_use.`]);
  }
  const addResponse = await fetchImpl(windchillMutationUrl(config.baseUrl ?? "", `${workingCopyEndpoint.replace(/\/+$/, "")}/Uses`), {
    method: "POST",
    headers,
    body: JSON.stringify(compactPayload({
      "@odata.type": "#PTC.ProdMgmt.PartUse",
      Quantity: numberField(payload, "Quantity") ?? 1,
      Unit: enumPayload(stringField(payload, "Unit") ?? "ea"),
      TraceCode: enumPayload(stringField(payload, "TraceCodeValue") ?? "0"),
      FindNumber: stringField(payload, "FindNumber"),
      LineNumber: numberField(payload, "LineNumber"),
      "Uses@odata.bind": `${apiRootFromEndpoint(workingCopyEndpoint)}/ProdMgmt/Parts('${encodeURIComponent(childId)}')`
    })),
    signal
  });
  const addPreview = await responsePreviewFromResponse(addResponse);
  return {
    ok: addResponse.ok,
    status: addResponse.status,
    statusText: addResponse.statusText,
    retryable: addResponse.status >= 500,
    mutationSubmitted: true,
    transportCompleted: true,
    responsePreview: {
      childLookup: childPreview,
      addUse: addPreview
    },
    ...(addResponse.ok ? {} : { blockers: [`Windchill WRS returned HTTP ${addResponse.status}${addResponse.statusText ? ` ${addResponse.statusText}` : ""}.`] })
  };
}

async function removeWindchillBomUse(
  config: WindchillExecutorSourceConfig,
  fetchImpl: typeof fetch,
  workingCopyEndpoint: string,
  childNumber: string,
  headers: Record<string, string>,
  signal: AbortSignal
): Promise<WindchillMutationSubmitResult> {
  const usesResponse = await fetchImpl(windchillMutationUrl(config.baseUrl ?? "", `${workingCopyEndpoint.replace(/\/+$/, "")}/Uses?$expand=Uses`), {
    method: "GET",
    headers,
    signal
  });
  const usesPreview = await responsePreviewFromResponse(usesResponse);
  const uses = Array.isArray((usesPreview as Record<string, unknown> | undefined)?.value)
    ? (usesPreview as { value: unknown[] }).value
    : [];
  const target = uses
    .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === "object"))
    .find((entry) => nestedStringField(entry, "Uses.Number", "Uses.ID") === childNumber);
  const usageLinkId = target ? firstStringField(target, "ID", "id") : undefined;
  if (!usesResponse.ok || !usageLinkId) {
    return windchillSequenceFailure(usesResponse.status, usesResponse.statusText, usesResponse.status >= 500, {
      usesLookup: usesPreview
    }, [`Windchill BOM usage link for child ${childNumber} was not found on the working copy.`]);
  }
  const deleteResponse = await fetchImpl(windchillMutationUrl(config.baseUrl ?? "", `${workingCopyEndpoint.replace(/\/+$/, "")}/Uses('${encodeURIComponent(usageLinkId)}')`), {
    method: "DELETE",
    headers,
    signal
  });
  const deletePreview = await responsePreviewFromResponse(deleteResponse);
  return {
    ok: deleteResponse.ok,
    status: deleteResponse.status,
    statusText: deleteResponse.statusText,
    retryable: deleteResponse.status >= 500,
    mutationSubmitted: true,
    transportCompleted: true,
    responsePreview: {
      usesLookup: usesPreview,
      deleteUse: deletePreview
    },
    ...(deleteResponse.ok ? {} : { blockers: [`Windchill WRS returned HTTP ${deleteResponse.status}${deleteResponse.statusText ? ` ${deleteResponse.statusText}` : ""}.`] })
  };
}

async function updateWindchillBomUse(
  config: WindchillExecutorSourceConfig,
  fetchImpl: typeof fetch,
  workingCopyEndpoint: string,
  payload: Record<string, unknown>,
  childNumber: string,
  headers: Record<string, string>,
  signal: AbortSignal
): Promise<WindchillMutationSubmitResult> {
  const usesResponse = await fetchImpl(windchillMutationUrl(config.baseUrl ?? "", `${workingCopyEndpoint.replace(/\/+$/, "")}/Uses?$expand=Uses`), {
    method: "GET",
    headers,
    signal
  });
  const usesPreview = await responsePreviewFromResponse(usesResponse);
  const uses = Array.isArray((usesPreview as Record<string, unknown> | undefined)?.value)
    ? (usesPreview as { value: unknown[] }).value
    : [];
  const target = uses
    .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === "object"))
    .find((entry) => nestedStringField(entry, "Uses.Number", "Uses.ID") === childNumber);
  const usageLinkId = target ? firstStringField(target, "ID", "id") : undefined;
  if (!usesResponse.ok || !usageLinkId) {
    return windchillSequenceFailure(usesResponse.status, usesResponse.statusText, usesResponse.status >= 500, {
      usesLookup: usesPreview
    }, [`Windchill BOM usage link for child ${childNumber} was not found on the working copy.`]);
  }
  const patchResponse = await fetchImpl(windchillMutationUrl(config.baseUrl ?? "", `${workingCopyEndpoint.replace(/\/+$/, "")}/Uses('${encodeURIComponent(usageLinkId)}')`), {
    method: "PATCH",
    headers,
    body: JSON.stringify(compactPayload({
      Quantity: numberField(payload, "Quantity") ?? 1,
      Unit: enumPayloadIfPresent(stringField(payload, "Unit")),
      TraceCode: enumPayload(stringField(payload, "TraceCodeValue") ?? "0"),
      FindNumber: stringField(payload, "FindNumber"),
      LineNumber: numberField(payload, "LineNumber")
    })),
    signal
  });
  const patchPreview = await responsePreviewFromResponse(patchResponse);
  return {
    ok: patchResponse.ok,
    status: patchResponse.status,
    statusText: patchResponse.statusText,
    retryable: patchResponse.status >= 500,
    mutationSubmitted: true,
    transportCompleted: true,
    responsePreview: {
      usesLookup: usesPreview,
      updateUse: patchPreview
    },
    ...(patchResponse.ok ? {} : { blockers: [`Windchill WRS returned HTTP ${patchResponse.status}${patchResponse.statusText ? ` ${patchResponse.statusText}` : ""}.`] })
  };
}

function windchillPartActionEndpoint(entityEndpoint: string, actionName: "CheckOut" | "CheckIn" | "UndoCheckOut"): string {
  return `${entityEndpoint.replace(/\/+$/, "")}/PTC.ProdMgmt.${actionName}`;
}

function windchillSequenceFailure(
  status: number | undefined,
  statusText: string | undefined,
  retryable: boolean,
  responsePreview: unknown,
  blockers?: string[]
): WindchillMutationSubmitResult {
  return {
    ok: false,
    status,
    statusText,
    retryable,
    mutationSubmitted: true,
    transportCompleted: true,
    responsePreview,
    blockers: blockers ?? [`Windchill WRS returned HTTP ${status ?? "unknown"}${statusText ? ` ${statusText}` : ""}.`]
  };
}

function windchillEntityEndpointForId(entityEndpoint: string, objectId: string): string {
  const collectionEndpoint = entityEndpoint.replace(/\('[^']+'\)$/, "");
  return `${collectionEndpoint}('${encodeURIComponent(objectId)}')`;
}

async function windchillCsrfContext(
  config: WindchillExecutorSourceConfig,
  fetchImpl: typeof fetch,
  authorization: string,
  signal: AbortSignal
): Promise<{
  ok: boolean;
  retryable: boolean;
  transportCompleted: boolean;
  headers?: Record<string, string>;
  responsePreview?: unknown;
  blockers?: string[];
}> {
  try {
    const response = await fetchImpl(windchillMutationUrl(config.baseUrl ?? "", "/Windchill/servlet/odata/v3/PTC/GetCSRFToken()"), {
      method: "GET",
      headers: {
        accept: "application/json, */*;q=0.5",
        authorization
      },
      signal
    });
    const responsePreview = await responsePreviewFromResponse(response);
    if (!response.ok) {
      return {
        ok: false,
        retryable: response.status >= 500,
        transportCompleted: true,
        responsePreview,
        blockers: [`Windchill CSRF nonce request returned HTTP ${response.status}${response.statusText ? ` ${response.statusText}` : ""}.`]
      };
    }
    const nonceKey = stringField(responsePreview, "NonceKey");
    const nonceValue = stringField(responsePreview, "NonceValue");
    if (!nonceKey || !nonceValue) {
      return {
        ok: false,
        retryable: false,
        transportCompleted: true,
        responsePreview,
        blockers: ["Windchill CSRF nonce response did not include NonceKey and NonceValue."]
      };
    }
    return {
      ok: true,
      retryable: false,
      transportCompleted: true,
      headers: {
        [nonceKey]: nonceValue,
        ...cookieHeaderFromResponse(response)
      },
      responsePreview: { nonceKey, nonceValueReceived: true }
    };
  } catch (error) {
    return {
      ok: false,
      retryable: true,
      transportCompleted: false,
      blockers: [error instanceof Error ? error.message : "Windchill CSRF nonce request failed."]
    };
  }
}

function mutationAuditBlockedBeforeSubmit(
  outbox: WriteExecutionOutboxRecord,
  method: string,
  endpoint: string,
  preflight: WriteExecutorPreflightResult
): WriteExecutorMutationAudit {
  const now = new Date().toISOString();
  const failureKind = classifyWindchillPreflightFailure(preflight);
  const retryGuidance = retryGuidanceForFailureKind(failureKind);
  return {
    auditId: windchillMutationAuditId(outbox),
    submittedAt: now,
    completedAt: now,
    outcome: "blocked_before_submit",
    method,
    endpoint,
    payloadPreview: outbox.executorDryRun?.payloadPreview,
    preflightOk: false,
    responsePreview: preflight.responsePreview,
    ...(failureKind ? { failureKind } : {}),
    rollback: {
      required: false,
      status: "not_required",
      reason: "Windchill mutation was blocked before external submission.",
      evidence: [
        `outbox:${outbox.outboxId}`,
        `proposal:${outbox.proposalId}`,
        "preflight:failed"
      ]
    },
    ...(retryGuidance.length ? { retryGuidance } : {}),
    notes: [
      "No external Windchill mutation request was sent.",
      ...preflight.blockers
    ]
  };
}

function classifyWindchillPreflightFailure(
  preflight: WriteExecutorPreflightResult
): WriteExecutorMutationFailureKind | undefined {
  if (preflight.ok) return undefined;
  const text = preflight.blockers.join("\n");
  if (/version conflict|state conflict|expected .* current/i.test(text)) return "windchill_version_conflict";
  if (/returned HTTP 4\d\d|requires expectedVersion|requires a lookup endpoint|did not return/i.test(text)) {
    return "windchill_validation_error";
  }
  return "windchill_unknown_failure";
}

function mutationAuditFromSubmission(
  outbox: WriteExecutionOutboxRecord,
  method: string,
  endpoint: string,
  preflight: WriteExecutorPreflightResult | undefined,
  submitted: WindchillMutationSubmitResult
): WriteExecutorMutationAudit {
  const now = new Date().toISOString();
  const outcome = submitted.mutationSubmitted === false
    ? "blocked_before_submit"
    : submitted.ok
      ? "succeeded"
      : submitted.transportCompleted === false
        ? "submitted"
        : "failed";
  const failureKind = classifyWindchillMutationFailure(outbox, submitted);
  const retryGuidance = retryGuidanceForFailureKind(failureKind);
  return {
    auditId: windchillMutationAuditId(outbox),
    submittedAt: now,
    completedAt: now,
    outcome,
    method,
    endpoint,
    payloadPreview: outbox.executorDryRun?.payloadPreview,
    ...(preflight ? { preflightOk: preflight.ok } : {}),
    ...(submitted.status !== undefined ? { responseStatus: submitted.status } : {}),
    ...(submitted.statusText ? { responseStatusText: submitted.statusText } : {}),
    responsePreview: submitted.responsePreview,
    ...(failureKind ? { failureKind } : {}),
    rollback: rollbackPlanForSubmission(outbox, submitted, failureKind),
    ...(retryGuidance.length ? { retryGuidance } : {}),
    notes: mutationAuditNotes(submitted, failureKind)
  };
}

function rollbackPlanForSubmission(
  outbox: WriteExecutionOutboxRecord,
  submitted: WindchillMutationSubmitResult,
  failureKind: WriteExecutorMutationFailureKind | undefined
): WriteExecutorMutationAudit["rollback"] {
  const evidence = [
    `outbox:${outbox.outboxId}`,
    `proposal:${outbox.proposalId}`,
    `operation:${outbox.operation}`
  ];
  if (submitted.mutationSubmitted === false) {
    return {
      required: false,
      status: "not_required",
      reason: "Windchill mutation was blocked before external submission.",
      evidence: [...evidence, "mutation:not-submitted"]
    };
  }
  if (submitted.ok) {
    return {
      required: false,
      status: "not_required",
      reason: "Windchill accepted the governed mutation request.",
      evidence
    };
  }
  if (failureKind === "windchill_version_conflict") {
    return {
      required: true,
      status: "manual_review_required",
      reason: "Windchill rejected the mutation because the target version no longer matches the governed preflight.",
      suggestedAction: "Refresh the live Windchill target, compare the current revision/state with the proposal evidence, then regenerate or retry the proposal only after operator review.",
      evidence: [
        ...evidence,
        "conflict:version",
        ...(submitted.status !== undefined ? [`http:${submitted.status}`] : [])
      ]
    };
  }
  if (failureKind === "windchill_checkout_conflict") {
    return {
      required: true,
      status: "manual_review_required",
      reason: "Windchill rejected the mutation during checkout/checkin coordination.",
      suggestedAction: "Inspect the target checkout owner/state in Windchill, undo stale working copies if appropriate, then retry from the governed outbox after review.",
      evidence: [
        ...evidence,
        "conflict:checkout",
        ...(submitted.status !== undefined ? [`http:${submitted.status}`] : [])
      ]
    };
  }
  if (failureKind === "windchill_bom_usage_missing") {
    return {
      required: true,
      status: "manual_review_required",
      reason: "Windchill could not find the governed BOM usage link after the parent working copy was checked out.",
      suggestedAction: "Inspect the parent BOM structure and working-copy state in Windchill, confirm the child usage was not already removed or changed, then regenerate or retry the proposal after review.",
      evidence: [
        ...evidence,
        "conflict:bom-usage-missing",
        ...(submitted.status !== undefined ? [`http:${submitted.status}`] : [])
      ]
    };
  }
  if (submitted.transportCompleted === false) {
    return {
      required: true,
      status: "manual_review_required",
      reason: "Windchill mutation transport failed before a response was captured; external side effects are unknown.",
      suggestedAction: "Use the proposal trace code and outbox id to inspect Windchill before retrying or applying a manual rollback.",
      evidence: [...evidence, "transport:unknown"]
    };
  }
  return {
    required: true,
    status: "manual_review_required",
    reason: "Windchill returned a failed mutation response; verify whether any partial side effects were created before retrying.",
    suggestedAction: "Inspect the target object and Windchill audit trail, then retry only after confirming the failed response left no partial mutation.",
    evidence: [
      ...evidence,
      ...(submitted.status !== undefined ? [`http:${submitted.status}`] : [])
    ]
  };
}

function classifyWindchillMutationFailure(
  outbox: WriteExecutionOutboxRecord,
  submitted: WindchillMutationSubmitResult
): WriteExecutorMutationFailureKind | undefined {
  if (submitted.ok || submitted.mutationSubmitted === false) return undefined;
  if (submitted.transportCompleted === false) return "windchill_transport_unknown";
  const status = submitted.status;
  const previewText = previewSearchText(submitted.responsePreview);
  const blockerText = (submitted.blockers ?? []).join("\n");
  if (outbox.operation === "update_bom" && /usage link .* was not found|bom usage link|Uses lookup|usesLookup/i.test(`${previewText}\n${blockerText}`)) {
    return "windchill_bom_usage_missing";
  }
  if (status === 409 || status === 412) {
    if (/check\s*out|checkout|checked[-\s]?out|check\s*in|checkin|working copy/i.test(previewText)) {
      return "windchill_checkout_conflict";
    }
    if (outbox.operation === "update_document" || outbox.operation === "update_bom") {
      return "windchill_version_conflict";
    }
    return "windchill_validation_error";
  }
  if (status !== undefined && (status === 400 || status === 422)) return "windchill_validation_error";
  if (status !== undefined && status >= 500) return "windchill_server_error";
  return "windchill_unknown_failure";
}

function retryGuidanceForFailureKind(
  failureKind: WriteExecutorMutationFailureKind | undefined
): string[] {
  switch (failureKind) {
    case "windchill_version_conflict":
      return [
        "Refresh the live Windchill object before retrying.",
        "Compare expectedVersion/expectedState with the current revision and lifecycle state.",
        "Regenerate the governed proposal if the live target changed intentionally."
      ];
    case "windchill_checkout_conflict":
      return [
        "Inspect the Windchill checkout owner and working-copy state.",
        "Undo stale checkout only after operator approval.",
        "Retry from the governed outbox after checkout state is clean."
      ];
    case "windchill_bom_usage_missing":
      return [
        "Inspect the parent BOM structure and confirm whether the child usage still exists.",
        "Refresh or regenerate the governed proposal if the BOM changed intentionally.",
        "Retry only after confirming the parent working copy was cleaned up."
      ];
    case "windchill_transport_unknown":
      return [
        "Search Windchill by trace code and outbox id before retrying.",
        "Treat external side effects as unknown until the audit trail is inspected."
      ];
    case "windchill_server_error":
      return [
        "Verify Windchill service health and retry after the server-side incident is resolved."
      ];
    case "windchill_validation_error":
      return [
        "Fix the proposal payload or target binding before retrying."
      ];
    default:
      return [];
  }
}

function mutationAuditNotes(
  submitted: WindchillMutationSubmitResult,
  failureKind?: WriteExecutorMutationFailureKind
): string[] {
  if (submitted.mutationSubmitted === false) return ["No external Windchill mutation request was sent."];
  if (submitted.ok) return ["External Windchill mutation request completed successfully."];
  if (submitted.transportCompleted === false) {
    return ["External Windchill mutation request was attempted, but no response was captured."];
  }
  return [
    "External Windchill mutation request completed with a failure response.",
    ...(failureKind ? [`Failure classified as ${failureKind}.`] : [])
  ];
}

function windchillMutationAuditId(outbox: WriteExecutionOutboxRecord): string {
  return `windchill-mutation-audit:${outbox.outboxId}:${outbox.attempt}`;
}

async function checkWindchillPreflight(
  config: WindchillExecutorSourceConfig,
  fetchImpl: typeof fetch,
  plan: WriteExecutorPreflightPlan,
  options: { signal?: AbortSignal } = {}
): Promise<WriteExecutorPreflightResult> {
  const checkedAt = new Date().toISOString();
  const base = {
    ...plan,
    checkedAt,
    blockers: [] as string[],
    warnings: [] as string[]
  };
  if (!plan.required) return { ...base, ok: true };
  if (!plan.expectedVersion && !plan.expectedState) {
    return {
      ...base,
      ok: false,
      blockers: ["Windchill preflight requires expectedVersion or expectedState before mutation."]
    };
  }
  if (!plan.lookupEndpoint) {
    return {
      ...base,
      ok: false,
      blockers: ["Windchill preflight requires a lookup endpoint before mutation."]
    };
  }
  if (!config.baseUrl) {
    return { ...base, ok: false, blockers: ["WINDCHILL_BASE_URL is not configured."] };
  }
  if (!config.username || !config.password) {
    return { ...base, ok: false, blockers: ["WINDCHILL_USERNAME and WINDCHILL_PASSWORD are not configured."] };
  }
  const controller = new AbortController();
  const abortFromCaller = () => controller.abort(options.signal?.reason);
  if (options.signal?.aborted) controller.abort(options.signal.reason);
  options.signal?.addEventListener("abort", abortFromCaller, { once: true });
  const timeout = setTimeout(() => controller.abort(), Math.max(config.timeoutMs, DEFAULT_MUTATION_TIMEOUT_MS));
  try {
    const response = await fetchImpl(windchillMutationUrl(config.baseUrl, plan.lookupEndpoint), {
      method: "GET",
      headers: {
        accept: "application/json, */*;q=0.5",
        authorization: `Basic ${Buffer.from(`${config.username}:${config.password}`).toString("base64")}`
      },
      signal: controller.signal
    });
    const responsePreview = await responsePreviewFromResponse(response);
    if (!response.ok) {
      return {
        ...base,
        ok: false,
        blockers: [`Windchill preflight lookup returned HTTP ${response.status}${response.statusText ? ` ${response.statusText}` : ""}.`],
        responsePreview
      };
    }
    const current = firstWindchillRecord(responsePreview);
    if (!current) {
      return {
        ...base,
        ok: false,
        blockers: ["Windchill preflight lookup did not return the target object."],
        responsePreview
      };
    }
    const currentVersion = firstStringField(current, "Version", "VersionID", "Revision", "iterationDisplayIdentifier");
    const currentState = firstStringField(current, "State", "LifeCycleState", "state");
    const objectId = firstStringField(current, "ID", "id");
    const blockers = [
      ...(plan.expectedVersion && !currentVersion
        ? ["Windchill preflight lookup did not return a current version field."]
        : []),
      ...(plan.expectedVersion && currentVersion && plan.expectedVersion !== currentVersion
        ? [`Windchill version conflict: expected ${plan.expectedVersion}, current ${currentVersion}.`]
        : []),
      ...(plan.expectedState && !currentState
        ? ["Windchill preflight lookup did not return a current state field."]
        : []),
      ...(plan.expectedState && currentState && plan.expectedState !== currentState
        ? [`Windchill state conflict: expected ${plan.expectedState}, current ${currentState}.`]
        : [])
    ];
    return {
      ...base,
      ok: blockers.length === 0,
      blockers,
      ...(objectId ? { objectId } : {}),
      ...(currentVersion ? { currentVersion } : {}),
      ...(currentState ? { currentState } : {}),
      responsePreview
    };
  } catch (error) {
    return {
      ...base,
      ok: false,
      blockers: [error instanceof Error ? error.message : "Windchill preflight lookup failed."],
      warnings: ["Preflight lookup failed before mutation submission."]
    };
  } finally {
    clearTimeout(timeout);
    options.signal?.removeEventListener("abort", abortFromCaller);
  }
}

function governedWindchillFetch(fetchImpl: typeof fetch, baseUrl: string | undefined): typeof fetch {
  return (async (input: string | URL | Request, init: RequestInit = {}) => {
    const target = windchillMutationUrl(baseUrl ?? "", input instanceof Request ? input.url : String(input));
    const response = await fetchImpl(target, { ...init, redirect: "manual" });
    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel().catch(() => undefined);
      throw new Error("Windchill WRS redirects are not allowed for governed mutations.");
    }
    return response;
  }) as typeof fetch;
}

async function responsePreviewFromResponse(response: Response): Promise<unknown> {
  const declaredLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > WINDCHILL_MUTATION_MAX_RESPONSE_BYTES) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error(`Windchill WRS response exceeded ${WINDCHILL_MUTATION_MAX_RESPONSE_BYTES} bytes.`);
  }
  if (!response.body) return { status: response.status, statusText: response.statusText };
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > WINDCHILL_MUTATION_MAX_RESPONSE_BYTES) {
        await reader.cancel().catch(() => undefined);
        throw new Error(`Windchill WRS response exceeded ${WINDCHILL_MUTATION_MAX_RESPONSE_BYTES} bytes.`);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  const text = new TextDecoder().decode(bytes);
  if (!text) return { status: response.status, statusText: response.statusText };
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text.slice(0, 1000);
  }
}

function previewSearchText(preview: unknown): string {
  if (preview === undefined || preview === null) return "";
  if (typeof preview === "string") return preview;
  try {
    return JSON.stringify(preview);
  } catch {
    return String(preview);
  }
}

function windchillMutationUrl(baseUrl: string, endpoint: string): string {
  const base = trimTrailingSlash(baseUrl);
  const configured = new URL(base);
  let candidate: string;
  if (/^https?:\/\//i.test(endpoint)) {
    candidate = endpoint;
  } else {
    const path = endpoint.startsWith("/") ? endpoint : `/${endpoint}`;
    candidate = /\/Windchill$/i.test(base) && path.startsWith("/Windchill/")
      ? `${base}${path.slice("/Windchill".length)}`
      : `${base}${path}`;
  }
  const target = new URL(candidate);
  if (target.origin !== configured.origin) {
    throw new Error("Windchill WRS mutation endpoint must remain on the configured origin.");
  }
  if (target.username || target.password) {
    throw new Error("Windchill WRS mutation endpoint must not contain URL credentials.");
  }
  return candidate;
}

function mutationEndpointForExecution(
  method: string,
  endpoint: string,
  preflight: WriteExecutorPreflightResult | undefined
): string {
  if (method.toUpperCase() !== "PATCH" || !preflight?.objectId || /\('[^']+'\)$/.test(endpoint)) {
    return endpoint;
  }
  return `${endpoint.replace(/\/+$/, "")}('${encodeURIComponent(preflight.objectId)}')`;
}

function trimTrailingSlash(value: string): string {
  return value.replace(/\/+$/, "");
}

function windchillExecutorSourceConfig(env: NodeJS.ProcessEnv = process.env): WindchillExecutorSourceConfig {
  return {
    baseUrl: normalizeBaseUrl(firstEnv(env, "PLATFORM_WINDCHILL_SOURCE_BASE_URL", "WINDCHILL_BASE_URL", "WINDCHILL_URL")),
    apiRoot: normalizePath(firstEnv(env, "PLATFORM_WINDCHILL_WRS_API_ROOT", "WINDCHILL_WRS_API_ROOT"), DEFAULT_WRS_API_ROOT),
    username: firstEnv(env, "PLATFORM_WINDCHILL_SOURCE_USERNAME", "WINDCHILL_USERNAME"),
    password: firstEnv(env, "PLATFORM_WINDCHILL_SOURCE_PASSWORD", "WINDCHILL_PASSWORD"),
    timeoutMs: positiveNumber(firstEnv(env, "PLATFORM_WINDCHILL_SOURCE_TIMEOUT_MS"), DEFAULT_MUTATION_TIMEOUT_MS),
    previewLimit: positiveNumber(firstEnv(env, "PLATFORM_WINDCHILL_SOURCE_PREVIEW_LIMIT"), DEFAULT_PREVIEW_LIMIT),
    domains: [],
    projectIds: [],
    healthPath: normalizePath(firstEnv(env, "PLATFORM_WINDCHILL_WRS_HEALTH_PATH", "WINDCHILL_WRS_HEALTH_PATH"), DEFAULT_HEALTH_PATH)
  };
}

function firstEnv(env: NodeJS.ProcessEnv, ...keys: string[]): string | undefined {
  for (const key of keys) {
    const value = env[key]?.trim();
    if (value) return value;
  }
  return undefined;
}

function positiveNumber(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function normalizeBaseUrl(value: string | undefined): string | undefined {
  return value ? trimTrailingSlash(value.trim()) : undefined;
}

function normalizePath(value: string | undefined, fallback: string): string {
  const path = value?.trim() || fallback;
  return path.startsWith("/") ? path : `/${path}`;
}

function methodForOperation(operation: WriteOperation): string | undefined {
  switch (operation) {
    case "create_part":
      return "POST";
    case "update_document":
    case "update_bom":
      return "PATCH";
    default:
      return undefined;
  }
}

function endpointForOperation(operation: WriteOperation): string | undefined {
  switch (operation) {
    case "create_part":
      return "/Windchill/servlet/odata/ProdMgmt/Parts";
    case "update_document":
      return "/Windchill/servlet/odata/DocMgmt/Documents";
    case "update_bom":
      return "/Windchill/servlet/odata/ProdMgmt/Parts";
    default:
      return undefined;
  }
}

function payloadForOperation(proposal: WriteProposalRecord): Record<string, unknown> {
  switch (proposal.operation) {
    case "create_part":
      return compactPayload({
        "@odata.type": "#PTC.ProdMgmt.Part",
        Number: stringParameter(proposal, "partNumber"),
        Name: stringParameter(proposal, "name"),
        "Context@odata.bind": windchillContainerBind(stringParameter(proposal, "contextBind") ?? stringParameter(proposal, "contextId")),
        "Folder@odata.bind": stringParameter(proposal, "folderBind"),
        Folder: stringParameter(proposal, "folderId"),
        EndItem: booleanParameter(proposal, "endItem") ?? true,
        GatheringPart: booleanParameter(proposal, "gatheringPart") ?? false,
        PhantomManufacturingPart: booleanParameter(proposal, "phantomManufacturingPart") ?? false,
        AssemblyMode: enumPayload(stringParameter(proposal, "assemblyMode") ?? "separable"),
        DefaultUnit: enumPayload(stringParameter(proposal, "defaultUnit") ?? "ea"),
        DefaultTraceCode: enumPayload(stringParameter(proposal, "defaultTraceCode") ?? "0"),
        Source: enumPayload(stringParameter(proposal, "source") ?? "make")
      });
    case "update_document":
      return compactPayload({
        [stringParameter(proposal, "propertyName") ?? "Property"]: proposal.parameters?.value
      });
    case "update_bom":
      return compactPayload({
        ParentNumber: windchillTargetString(proposal, "parentNumber", "parentNumber", "ParentNumber", "Number", "number", "objectId"),
        ChildNumber: windchillTargetString(proposal, "childNumber", "childNumber", "ChildNumber"),
        Quantity: proposal.parameters?.quantity ?? 1,
        Unit: stringParameter(proposal, "unit"),
        Action: stringParameter(proposal, "bomAction"),
        TraceCode: stringParameter(proposal, "traceCode"),
        TraceCodeValue: stringParameter(proposal, "traceCodeValue") ?? "0",
        FindNumber: stringParameter(proposal, "findNumber"),
        LineNumber: proposal.parameters?.lineNumber
      });
    default:
      return { parameters: proposal.parameters ?? {} };
  }
}

function preflightForOperation(
  proposal: WriteProposalRecord,
  endpoint: string | undefined
): WriteExecutorPreflightPlan | undefined {
  if (!endpoint || proposal.operation === "create_part") return undefined;
  const expectedVersion = windchillTargetString(proposal, "expectedVersion", "Version", "version", "Revision", "revision")
    ?? windchillTargetString(proposal, "expectedRevision", "Revision", "revision", "Version", "version");
  const expectedState = windchillTargetString(proposal, "expectedState", "State", "state", "LifeCycleState", "lifecycleState");
  const objectNumber = proposal.operation === "update_document"
    ? windchillTargetString(proposal, "documentNumber", "documentNumber", "Number", "number", "Document Number", "objectId")
    : windchillTargetString(proposal, "parentNumber", "parentNumber", "ParentNumber", "Number", "number", "objectId");
  return {
    required: true,
    ...(objectNumber ? { objectNumber } : {}),
    ...(expectedVersion ? { expectedVersion } : {}),
    ...(expectedState ? { expectedState } : {}),
    lookupEndpoint: objectNumber ? windchillLookupEndpoint(endpoint, objectNumber) : endpoint,
    checks: [
      "Lookup current Windchill object before mutation.",
      "Compare expected version/state with live Windchill values."
    ]
  };
}

function windchillLookupEndpoint(endpoint: string, objectNumber: string): string {
  const separator = endpoint.includes("?") ? "&" : "?";
  return `${endpoint}${separator}$filter=Number eq '${odataStringLiteral(objectNumber)}'&$top=1`;
}

function odataStringLiteral(value: string): string {
  return value.replace(/'/g, "''");
}

function firstWindchillRecord(payload: unknown): Record<string, unknown> | undefined {
  if (!payload || typeof payload !== "object") return undefined;
  const record = payload as Record<string, unknown>;
  const values = record.value;
  if (Array.isArray(values) && values[0] && typeof values[0] === "object") {
    return values[0] as Record<string, unknown>;
  }
  return record;
}

function firstStringField(record: Record<string, unknown>, ...keys: string[]): string | undefined {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) return value.trim();
    if (value && typeof value === "object") {
      const nested = value as Record<string, unknown>;
      for (const nestedKey of ["Display", "Value", "display", "value"]) {
        const nestedValue = nested[nestedKey];
        if (typeof nestedValue === "string" && nestedValue.trim()) return nestedValue.trim();
      }
    }
  }
  return undefined;
}

function windchillContainerBind(value: string | undefined): string | undefined {
  if (!value) return undefined;
  if (/^https?:\/\//i.test(value) || value.includes("/Containers(")) return value;
  return `/Windchill/servlet/odata/DataAdmin/Containers('${odataStringLiteral(value)}')`;
}

function stringField(payload: unknown, key: string): string | undefined {
  if (!payload || typeof payload !== "object") return undefined;
  const value = (payload as Record<string, unknown>)[key];
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function numberField(payload: unknown, key: string): number | undefined {
  if (!payload || typeof payload !== "object") return undefined;
  const value = (payload as Record<string, unknown>)[key];
  const parsed = typeof value === "number" ? value : typeof value === "string" ? Number(value) : Number.NaN;
  return Number.isFinite(parsed) ? parsed : undefined;
}

function objectPayload(payload: unknown): Record<string, unknown> {
  return payload && typeof payload === "object" ? payload as Record<string, unknown> : {};
}

function nestedStringField(record: Record<string, unknown>, ...paths: string[]): string | undefined {
  for (const path of paths) {
    const value = path.split(".").reduce<unknown>((current, key) => {
      return current && typeof current === "object" ? (current as Record<string, unknown>)[key] : undefined;
    }, record);
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return undefined;
}

function apiRootFromEndpoint(endpoint: string): string {
  const marker = "/servlet/odata";
  const index = endpoint.indexOf(marker);
  if (index < 0) return DEFAULT_WRS_API_ROOT;
  return endpoint.slice(0, index + marker.length);
}

function cookieHeaderFromResponse(response: Response): Record<string, string> {
  const setCookie = response.headers.get("set-cookie");
  if (!setCookie) return {};
  const cookie = setCookie
    .split(/,(?=\s*[^;,=\s]+=[^;,]+)/)
    .map((entry) => entry.split(";")[0]?.trim())
    .filter(Boolean)
    .join("; ");
  return cookie ? { cookie } : {};
}

function compactPayload(payload: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(payload).filter(([, value]) => value !== undefined && value !== null && value !== "")
  );
}

function enumPayload(value: string): { Value: string } {
  return { Value: value };
}

function enumPayloadIfPresent(value: string | undefined): { Value: string } | undefined {
  return value ? enumPayload(value) : undefined;
}

function booleanParameter(proposal: WriteProposalRecord, key: string): boolean | undefined {
  const value = proposal.parameters?.[key];
  return typeof value === "boolean" ? value : undefined;
}

function stringParameter(proposal: WriteProposalRecord, key: string): string | undefined {
  const value = proposal.parameters?.[key];
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function windchillTargetString(
  proposal: WriteProposalRecord,
  parameterKey: string,
  ...targetPropertyKeys: string[]
): string | undefined {
  return stringParameter(proposal, parameterKey)
    ?? firstSavedObjectTargetString(proposal, ...targetPropertyKeys);
}

function firstSavedObjectTargetString(
  proposal: WriteProposalRecord,
  ...propertyKeys: string[]
): string | undefined {
  if (proposal.executionTarget?.kind !== "saved_object_set") return undefined;
  for (const preview of proposal.executionTarget.objectPreview ?? []) {
    const value = savedObjectPreviewString(preview, ...propertyKeys);
    if (value) return value;
  }
  return undefined;
}

function savedObjectPreviewString(
  preview: ActionSavedObjectPreview,
  ...propertyKeys: string[]
): string | undefined {
  for (const key of propertyKeys) {
    if (key === "objectId" && typeof preview.objectId === "string" && preview.objectId.trim()) {
      return preview.objectId.trim();
    }
    const value = preview.properties?.[key];
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }
  return undefined;
}
