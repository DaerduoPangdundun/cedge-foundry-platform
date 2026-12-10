import { createHash } from "node:crypto";
import type {
  LogicBlockDefinition,
  LogicFunctionRunRequest,
  LogicGovernedMutationProposalConfiguration
} from "#shared/logic";
import { resolveLogicValueRef } from "../models/platform_logic_block_input_model.js";
import { LogicServiceError } from "../models/platform_logic_errors.js";

type JsonRecord = Record<string, unknown>;

interface GovernedChange {
  targetField: string;
  proposedValue: unknown;
  evidenceText: string;
  confidence: number;
  sensitivity: string;
  approvalRequired: true;
  writebackEnabled: false;
}

export function createGovernedMutationProposalOutput(
  block: LogicBlockDefinition,
  request: LogicFunctionRunRequest,
  executionContext: Record<string, unknown>
): Record<string, unknown> {
  const configuration = block.governedMutationProposal;
  if (!configuration) throw new LogicServiceError("Governed mutation proposal configuration is required.", 400);
  const identity = recordValue(resolve(configuration.identityRef, request, executionContext));
  const rawChanges = resolve(configuration.changesRef, request, executionContext);
  const evidenceId = textValue(resolve(configuration.evidenceIdRef, request, executionContext));
  const evidenceDigest = textValue(resolve(configuration.evidenceDigestRef, request, executionContext)).toLowerCase();
  const sourceUri = textValue(resolve(configuration.sourceUriRef, request, executionContext));
  const blockers: string[] = [];

  const identityStatus = textValue(identity?.status);
  const selectedObject = recordValue(identity?.selectedObject);
  const targetObjectId = textValue(selectedObject?.objectId);
  if (configuration.requireMatchedIdentity && identityStatus !== "matched") {
    blockers.push("A uniquely matched governed identity is required before creating a review-ready mutation proposal.");
  }
  if (!targetObjectId) blockers.push("The identity result does not contain a selected governed target object.");
  if (!evidenceId) blockers.push("An immutable evidence identifier is required.");
  if (!/^[a-f0-9]{64}$/.test(evidenceDigest)) blockers.push("The evidence digest must be a SHA-256 hexadecimal value.");
  if (!isHttpsUri(sourceUri)) blockers.push("The evidence source URI must use HTTPS.");

  const allowedFields = new Set(configuration.allowedTargetFieldIds.map((field) => field.trim()).filter(Boolean));
  const changes = Array.isArray(rawChanges)
    ? rawChanges.slice(0, configuration.maximumChanges).flatMap((value, index) => {
        const parsed = governedChange(value, configuration, allowedFields, index, blockers);
        return parsed ? [parsed] : [];
      })
    : [];
  if (!Array.isArray(rawChanges)) blockers.push("Configured changesRef must resolve to a list of proposed field changes.");
  if (Array.isArray(rawChanges) && rawChanges.length > configuration.maximumChanges) {
    blockers.push(`The proposal exceeds the configured maximum of ${configuration.maximumChanges} field changes.`);
  }
  if (!changes.length) blockers.push("At least one valid, allowlisted field change is required.");

  const ready = blockers.length === 0;
  const proposalKey = ready
    ? digest({
        actionTypeId: configuration.actionTypeId ?? null,
        targetObjectId,
        evidenceId,
        evidenceDigest,
        changes
      })
    : null;
  return {
    status: ready ? "ready_for_review" : "blocked",
    proposalKey,
    ...(configuration.actionTypeId?.trim() ? { actionTypeId: configuration.actionTypeId.trim() } : {}),
    targetObjectId: targetObjectId || null,
    identityStatus: identityStatus || "unknown",
    changes,
    evidence: {
      evidenceId: evidenceId || null,
      contentSha256: evidenceDigest || null,
      sourceUri: sourceUri || null
    },
    blockers,
    governance: {
      approvalRequired: true,
      humanReviewRequired: true,
      autoWriteAllowed: false,
      persistedWriteProposal: false,
      outboxCreated: false,
      executionRequiresActionService: true,
      allowedTargetFieldCount: allowedFields.size
    }
  };
}

function governedChange(
  value: unknown,
  configuration: LogicGovernedMutationProposalConfiguration,
  allowedFields: Set<string>,
  index: number,
  blockers: string[]
): GovernedChange | null {
  const change = recordValue(value);
  if (!change) {
    blockers.push(`Field change ${index + 1} must be an object.`);
    return null;
  }
  const targetField = textValue(change.targetField);
  const evidenceText = textValue(change.evidenceText).slice(0, 1_000);
  const sensitivity = textValue(change.sensitivity);
  const confidence = numberValue(change.confidence);
  if (!targetField || !allowedFields.has(targetField)) {
    blockers.push(`Field change ${index + 1} targets a property outside the configured allowlist.`);
    return null;
  }
  if (!Object.prototype.hasOwnProperty.call(change, "proposedValue")) {
    blockers.push(`Field change ${index + 1} does not contain proposedValue.`);
    return null;
  }
  if (!evidenceText) blockers.push(`Field change ${index + 1} requires a bounded evidence excerpt.`);
  if (!sensitivity) blockers.push(`Field change ${index + 1} requires a sensitivity label.`);
  if (confidence === null || confidence < configuration.minimumChangeConfidence || confidence > 1) {
    blockers.push(`Field change ${index + 1} does not meet the configured confidence threshold.`);
  }
  if (change.approvalRequired !== true || change.writebackEnabled !== false) {
    blockers.push(`Field change ${index + 1} must remain approval-required with writeback disabled.`);
  }
  if (
    !evidenceText
    || !sensitivity
    || confidence === null
    || confidence < configuration.minimumChangeConfidence
    || confidence > 1
    || change.approvalRequired !== true
    || change.writebackEnabled !== false
  ) return null;
  return {
    targetField,
    proposedValue: change.proposedValue,
    evidenceText,
    confidence,
    sensitivity,
    approvalRequired: true,
    writebackEnabled: false
  };
}

function resolve(
  ref: string,
  request: LogicFunctionRunRequest,
  executionContext: Record<string, unknown>
): unknown {
  return resolveLogicValueRef(executionContext, ref) ?? resolveLogicValueRef(request.input, ref);
}

function recordValue(value: unknown): JsonRecord | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as JsonRecord : null;
}

function textValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function numberValue(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function isHttpsUri(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password;
  } catch {
    return false;
  }
}

function digest(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value), "utf8").digest("hex");
}
