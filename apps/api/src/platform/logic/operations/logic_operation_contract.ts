import type { PlatformRuntimeServices } from "../../../core/runtime/platform_runtime_services.js";
import type { PlatformAuthService } from "../../identity/platform_auth.js";

export const LOGIC_OPERATION_OWNER = { kind: "platform" as const, id: "logic", version: "1.0.0" };
export const LOGIC_OPERATIONS = {
  versions: "platform.logic.function.versions.list.v1",
  publication: "platform.logic.function.publication.inspect.v1",
  validate: "platform.logic.function.input.validate.v1",
  preview: "platform.logic.function.preview.v1",
  runs: "platform.logic.function.runs.list.v1",
  run: "platform.logic.function.run.get.v1",
  status: "platform.logic.function.run.status.v1"
} as const;
export type LogicOperationAction = keyof typeof LOGIC_OPERATIONS;
export interface LogicOperationServices {
  logic: () => PlatformRuntimeServices["logic"];
  projects: () => PlatformRuntimeServices["projects"];
  auth: () => PlatformAuthService | undefined;
  objects?: () => PlatformRuntimeServices["objects"];
}
const text = { type: "string", minLength: 1, maxLength: 512 };
const sha = { type: "string", pattern: "^[a-f0-9]{64}$" };
const pin = { functionId: text, version: text, definitionSha256: sha };
export function logicOperationInputSchema(action: LogicOperationAction): Record<string, unknown> {
  const properties = action === "versions" ? { functionId: text }
    : { ...pin, ...(["validate", "preview"].includes(action) ? { input: { type: "object", maxProperties: 100, additionalProperties: true } }
      : ["run", "status"].includes(action) ? { runId: text } : action === "runs" ? { limit: { type: "integer", minimum: 1, maximum: 50 } } : {}) };
  return { type: "object", properties, required: action === "versions" ? ["functionId"] : [...Object.keys(pin), ...(["run", "status"].includes(action) ? ["runId"] : [])], additionalProperties: false };
}
const publication = { type: "object", additionalProperties: false, required: ["functionId", "version", "definitionSha256", "supportsPreview"],
  properties: { ...pin, supportsPreview: { type: "boolean" }, previewUnavailableReason: text } };
const runSummary = { type: "object", additionalProperties: false, required: ["runId", "functionId", "functionVersion", "status", "mode", "startedAt"],
  properties: { runId: text, functionId: text, functionVersion: text, status: text, mode: text, startedAt: text, completedAt: text } };
export function logicOperationOutputSchema(action: LogicOperationAction): Record<string, unknown> {
  const data = action === "versions" ? { versions: { type: "array", maxItems: 200, items: publication } }
    : action === "publication" ? { publication, inputs: { type: "array", maxItems: 100, items: { type: "object", additionalProperties: true } }, outputs: { type: "array", maxItems: 100, items: { type: "object", additionalProperties: true } } }
      : action === "validate" ? { publication, validation: { type: "object", additionalProperties: false, required: ["valid", "issueCount"], properties: { valid: { type: "boolean" }, issueCount: { type: "integer", minimum: 0 } } } }
        : action === "status" ? { publication, run: runSummary } : action === "runs" ? { publication, runs: { type: "array", maxItems: 50, items: runSummary } }
          : { publication, run: runSummary, outputs: { type: "object", maxProperties: 100, additionalProperties: true }, outputsSha256: sha,
            ...(action === "preview" ? { governance: { type: "object", required: ["provider", "action", "receiptId", "status", "occurredAt"], additionalProperties: false,
              properties: { provider: { const: "platform.logic.v1" }, action: { const: "preview" }, receiptId: text, status: { const: "previewed" }, occurredAt: text } } } : {}) };
  return { type: "object", additionalProperties: false, required: ["authorityFingerprint", ...Object.keys(data)], properties: { authorityFingerprint: sha, ...data } };
}
