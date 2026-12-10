import type {PlatformApplicationLaunchResponse} from "#shared/applications";
import {validateDrawingDocumentDerivedRequest} from "./freeApplicationDrawingDocumentDerived";
import {readDrawingDocumentRevisionRequest} from "./freeApplicationDrawingDocumentRevisionContract";
import {FreeApplicationOperationError} from "../bridge/freeApplicationErrors";

const PUBLIC_REQUEST_KEYS = ["operation", "sourceResourceId", "fileId", "expectedSourceSha256", "pageNumber", "indexResultId", "indexResultSha256", "comparison"] as const;
const FAILURE_KEYS = ["ok", "kind", "operation", "error", "capabilityStatus", "artifacts", "quantityEligible", "requiresHumanReview", "engineeringChangeProven"] as const;
const CAPACITY_FAILURES = new Set([
  "PDF comparison exceeded its fixed time budget. Select a smaller explicit ROI.",
  "PDF comparison exceeds its native scan budget.",
  "PDF comparison exceeds its native context budget; select a smaller source.",
  "PDF comparison exceeds its selected-record budget. Select a smaller explicit ROI; a limited result cannot claim completeness.",
  "PDF comparison exceeds its bounded signature/reference memory budget. Select a smaller explicit ROI.",
  "A native comparison row exceeds the bounded response budget.",
  "The native comparison response exceeds its fixed byte budget."
]);
const object = (value: unknown): Record<string, unknown> | undefined => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
const own = (value: Record<string, unknown>, names: readonly string[]) => names.every(name => Object.hasOwn(value, name));
const sha = (value: unknown) => typeof value === "string" && /^[a-f0-9]{64}$/u.test(value);
const uuid = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/iu.test(value);

function same(actual: unknown, expected: unknown): boolean {
  if (actual === expected) return true;
  if (Array.isArray(expected)) return Array.isArray(actual) && actual.length === expected.length
    && Array.from({length: expected.length}, (_, i) => i).every(i => Object.hasOwn(actual, i) && Object.hasOwn(expected, i) && same(actual[i], expected[i]));
  const a = object(actual), b = object(expected);
  return !!a && !!b && Object.keys(a).length === Object.keys(b).length && Object.entries(b).every(([key, value]) => Object.hasOwn(a, key) && same(a[key], value));
}

function validRequest(input: Record<string, unknown>, launch: PlatformApplicationLaunchResponse): boolean {
  if (!own(input, PUBLIC_REQUEST_KEYS) || Object.keys(input).some(key => ![...PUBLIC_REQUEST_KEYS, "rotation"].includes(key))
    || input.rotation !== undefined && input.rotation !== 0) return false;
  const comparison = object(input.comparison);
  if (!comparison) return false;
  try {
    // Caller scope never becomes authorization. The capability receives the
    // host-resolved primary resource after its two sealed index checks.
    validateDrawingDocumentDerivedRequest(input, launch.bridge.resourceIds);
    readDrawingDocumentRevisionRequest({...Object.fromEntries(PUBLIC_REQUEST_KEYS.map(key => [key, input[key]])),
      comparison: {...comparison, limit: comparison.limit === undefined ? 64 : comparison.limit}});
    return true;
  } catch {return false;}
}

/** A content-free comparison capacity classification, independent of error
 * prose outside the fixed engine allowlist. No failed-result fetch is needed. */
export function drawingDocumentComparisonCapacityFailure(input: Record<string, unknown>, result: unknown,
  launch: PlatformApplicationLaunchResponse): FreeApplicationOperationError | undefined {
  if (!validRequest(input, launch)) return undefined;
  let failure = object(result);
  if (!failure) return undefined;
  if (["compact", "tool", "toolCall", "resultRef", "resultPreview"].some(key => Object.hasOwn(failure!, key))) {
    const tool = object(failure.tool), call = object(failure.toolCall), calledInput = object(call?.input), ref = object(failure.resultRef), preview = object(failure.resultPreview);
    if (!own(failure, ["ok", "compact", "tool", "toolCall", "resultRef", "resultPreview", "error"])
      || failure.ok !== false || failure.compact !== true || !tool || !call || !calledInput || !ref || !preview
      || !own(tool, ["name", "permission"]) || tool.name !== "agent.inspect_drawing_document" || tool.permission !== "read"
      || !own(call, ["name", "permission", "input"]) || call.name !== tool.name || call.permission !== "read"
      || !Object.entries(input).every(([key, value]) => Object.hasOwn(calledInput, key) && same(calledInput[key], value))
      || !own(ref, ["resultId", "sha256", "path", "bytes"]) || !uuid(ref.resultId) || !sha(ref.sha256)
      || ref.path !== `platform://foundry-platform/tool-results/${ref.resultId}`
      || !Number.isSafeInteger(ref.bytes) || Number(ref.bytes) < 1 || Number(ref.bytes) > 128 * 1024
      || failure.error !== preview.error) return undefined;
    failure = preview;
  }
  if (!own(failure, FAILURE_KEYS) || Object.keys(failure).some(key => !FAILURE_KEYS.includes(key as typeof FAILURE_KEYS[number]))
    || failure.ok !== false || failure.kind !== "drawing_document" || failure.operation !== "compare" || failure.capabilityStatus !== "requires_capacity"
    || failure.quantityEligible !== false || failure.requiresHumanReview !== true || failure.engineeringChangeProven !== false
    || !Array.isArray(failure.artifacts) || failure.artifacts.length !== 0 || typeof failure.error !== "string" || !CAPACITY_FAILURES.has(failure.error)) return undefined;
  return new FreeApplicationOperationError("PDF_COMPARE_CAPACITY", "tool");
}
