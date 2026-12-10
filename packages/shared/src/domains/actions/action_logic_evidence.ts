export type ActionLogicEvidenceScalar = string | number | boolean | null;

/** A published Action may require one completed, immutable, project-scoped Logic run. */
export interface ActionLogicEvidencePolicy {
  version: "1";
  functionId: string;
  functionVersion: string;
  resourceId: string;
  outputId: string;
  maxAgeSeconds: number;
  inputBindings: Array<{ parameterId: string; path: string[] }>;
  assertions: Array<{ path: string[]; equals: ActionLogicEvidenceScalar }>;
}

/** Public requests contain references only; evidence values come from the retained run. */
export interface ActionLogicEvidenceReference {
  runId: string;
  inputVersion: string;
  resultVersion: string;
}

export interface ActionLogicEvidenceCheckRequest {
  definitionVersion: string;
  logicEvidence: ActionLogicEvidenceReference;
  parameters?: Record<string, unknown>;
}

export interface ActionLogicEvidenceCheckResponse {
  kind: "action_logic_evidence_check";
  actionTypeId: string;
  actionTypeVersion: string;
  definitionSource: "saved-draft" | "published-action";
  verified: true;
  receipt: ActionLogicEvidenceReceipt;
  approvalPerformed: false;
  canExecute: false;
}

export interface ActionLogicEvidenceReceipt extends ActionLogicEvidenceReference {
  functionId: string;
  functionVersion: string;
  resourceId: string;
  outputId: string;
  projectId: string;
  organizationId: string;
  spaceId: string;
  policyDigest: string;
  inputDigest: string;
  outputDigest: string;
  completedAt: string;
  historyVisibility: "author" | "project";
  verifiedAt: string;
}

const object = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value)
  ? value as Record<string, unknown> : {};
const text = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= 240 && value.trim() === value;
const fail = (): never => { throw new Error("Invalid Action Logic evidence policy"); };
function path(value: unknown): string[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 12
    || value.some(key => !text(key) || ["__proto__", "constructor", "prototype"].includes(key))) return fail();
  return [...value] as string[];
}
function keys(value: Record<string, unknown>, expected: string[]): void {
  if (Object.keys(value).some(key => !expected.includes(key)) || expected.some(key => !Object.hasOwn(value, key))) fail();
}

export function parseActionLogicEvidencePolicy(value: unknown, parameterIds: string[]): ActionLogicEvidencePolicy {
  const input = object(value);
  keys(input, ["version", "functionId", "functionVersion", "resourceId", "outputId", "maxAgeSeconds", "inputBindings", "assertions"]);
  if (input.version !== "1" || !text(input.functionId) || !text(input.functionVersion) || !text(input.resourceId)
    || !text(input.outputId) || !Number.isSafeInteger(input.maxAgeSeconds) || Number(input.maxAgeSeconds) < 30
    || Number(input.maxAgeSeconds) > 86400 || !Array.isArray(input.inputBindings) || input.inputBindings.length > 32
    || !Array.isArray(input.assertions) || input.assertions.length < 1 || input.assertions.length > 32) return fail();
  const inputBindings = input.inputBindings.map(raw => {
    const binding = object(raw); keys(binding, ["parameterId", "path"]);
    if (!text(binding.parameterId) || !parameterIds.includes(binding.parameterId)) return fail();
    return { parameterId: binding.parameterId, path: path(binding.path) };
  });
  if (new Set(inputBindings.map(binding => binding.parameterId)).size !== inputBindings.length) return fail();
  const assertions = input.assertions.map(raw => {
    const assertion = object(raw); keys(assertion, ["path", "equals"]);
    if (assertion.equals !== null && typeof assertion.equals !== "string" && typeof assertion.equals !== "boolean"
      && !(typeof assertion.equals === "number" && Number.isFinite(assertion.equals))) return fail();
    return { path: path(assertion.path), equals: assertion.equals as ActionLogicEvidenceScalar };
  });
  return { version: "1", functionId: input.functionId, functionVersion: input.functionVersion,
    resourceId: input.resourceId, outputId: input.outputId, maxAgeSeconds: Number(input.maxAgeSeconds), inputBindings, assertions };
}
