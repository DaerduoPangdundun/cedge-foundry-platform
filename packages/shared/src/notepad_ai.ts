import {
  isNotepadBulletListStyle,
  isNotepadDocumentTree,
  isNotepadNumberingStyle,
  isNotepadParagraphFormatAttributes,
  isNotepadParagraphStyle,
  isNotepadTableCellFormatAttributes,
  isNotepadTableFormatAttributes,
  type NotepadDocumentNode,
  type NotepadListStyle,
  type NotepadParagraphFormatAttributes,
  type NotepadParagraphStyle,
  type NotepadTableCellFormatAttributes,
  type NotepadTableFormatAttributes
} from "./notepad.js";

export const NOTEPAD_AI_PROTOCOL_VERSION = 1;
export const NOTEPAD_AI_REQUEST_KIND = "foundry.notepad.ai.request";
export const NOTEPAD_AI_PROPOSAL_KIND = "foundry.notepad.ai.proposal";
export const NOTEPAD_AI_JOB_KIND = "foundry.notepad.ai.job";
export const NOTEPAD_AI_SESSION_KIND = "foundry.notepad.ai.session";
export const NOTEPAD_AI_SESSION_MESSAGE_KIND = "foundry.notepad.ai.session-message";

export const NOTEPAD_AI_INTENTS = [
  "rewrite", "translate", "expand", "summarize", "changeTone", "draft", "research", "review"
] as const;

export const NOTEPAD_AI_OPERATION_TYPES = [
  "replaceText",
  "insertBlocks",
  "deleteBlocks",
  "setParagraphStyle",
  "setParagraphFormat",
  "setListStyle",
  "setTableFormat",
  "setTableCellFormat"
] as const;
export const NOTEPAD_AI_PROGRESS_PHASES = [
  "context", "model", "tool", "proposal", "complete", "error"
] as const;

export type NotepadAiIntent = typeof NOTEPAD_AI_INTENTS[number];
export type NotepadAiOperationType = typeof NOTEPAD_AI_OPERATION_TYPES[number];
export type NotepadAiProgressPhase = typeof NOTEPAD_AI_PROGRESS_PHASES[number];
export type NotepadAiRunMode = "quick" | "session" | "job";
export type NotepadAiJobStatus = "queued" | "running" | "succeeded" | "failed" | "canceled";
export type NotepadAiSessionStatus = "active" | "archived";
export type NotepadAiSessionMessageRole = "user" | "assistant";

export interface NotepadAiProgressEvent {
  phase: NotepadAiProgressPhase;
  status: "running" | "completed" | "failed" | "skipped";
  message: string;
  toolName?: string;
  metadata?: Record<string, unknown>;
}

export interface NotepadAiJobRecord {
  kind: typeof NOTEPAD_AI_JOB_KIND;
  protocolVersion: typeof NOTEPAD_AI_PROTOCOL_VERSION;
  jobId: string;
  projectId: string;
  documentId: string;
  status: NotepadAiJobStatus;
  attempt: number;
  maxAttempts?: number;
  nextAttemptAt?: string;
  request: NotepadAiRequest;
  requestedBy: string;
  requestedAt: string;
  updatedAt: string;
  startedAt?: string;
  finishedAt?: string;
  progress?: NotepadAiProgressEvent;
  proposalId?: string;
  error?: string;
  cancellationRequestedAt?: string;
  workerId?: string;
  leaseToken?: string;
  leaseUntil?: string;
}

export interface NotepadAiSessionSummary {
  text: string;
  throughSequence: number;
  messageCount: number;
  proposalIds: string[];
  updatedAt: string;
}

export interface NotepadAiSessionRecord {
  kind: typeof NOTEPAD_AI_SESSION_KIND;
  protocolVersion: typeof NOTEPAD_AI_PROTOCOL_VERSION;
  sessionId: string;
  projectId: string;
  documentId: string;
  title: string;
  status: NotepadAiSessionStatus;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  nextSequence: number;
  summary?: NotepadAiSessionSummary;
}

export interface NotepadAiSessionMessageRecord {
  kind: typeof NOTEPAD_AI_SESSION_MESSAGE_KIND;
  protocolVersion: typeof NOTEPAD_AI_PROTOCOL_VERSION;
  sessionId: string;
  projectId: string;
  documentId: string;
  sequence: number;
  role: NotepadAiSessionMessageRole;
  actorId: string;
  text: string;
  createdAt: string;
  proposalId?: string;
}

export function isNotepadAiSessionRecord(value: unknown): value is NotepadAiSessionRecord {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    "kind", "protocolVersion", "sessionId", "projectId", "documentId", "title", "status",
    "createdBy", "createdAt", "updatedAt", "nextSequence", "summary"
  ])) return false;
  return value.kind === NOTEPAD_AI_SESSION_KIND
    && value.protocolVersion === NOTEPAD_AI_PROTOCOL_VERSION
    && isText(value.sessionId, 200)
    && isText(value.projectId, 200)
    && isText(value.documentId, 200)
    && isText(value.title, 500)
    && ["active", "archived"].includes(String(value.status))
    && isText(value.createdBy, 200)
    && isIsoDate(value.createdAt)
    && isIsoDate(value.updatedAt)
    && Number.isInteger(value.nextSequence)
    && Number(value.nextSequence) >= 1
    && (value.summary === undefined || isNotepadAiSessionSummary(value.summary));
}

export function isNotepadAiSessionMessageRecord(value: unknown): value is NotepadAiSessionMessageRecord {
  return isRecord(value)
    && hasOnlyKeys(value, [
      "kind", "protocolVersion", "sessionId", "projectId", "documentId", "sequence",
      "role", "actorId", "text", "createdAt", "proposalId"
    ])
    && value.kind === NOTEPAD_AI_SESSION_MESSAGE_KIND
    && value.protocolVersion === NOTEPAD_AI_PROTOCOL_VERSION
    && isText(value.sessionId, 200)
    && isText(value.projectId, 200)
    && isText(value.documentId, 200)
    && Number.isInteger(value.sequence)
    && Number(value.sequence) >= 1
    && ["user", "assistant"].includes(String(value.role))
    && isText(value.actorId, 200)
    && isText(value.text, 20_000)
    && isIsoDate(value.createdAt)
    && isOptionalText(value.proposalId, 200)
    && (value.role === "assistant" || value.proposalId === undefined);
}

function isNotepadAiSessionSummary(value: unknown): value is NotepadAiSessionSummary {
  return isRecord(value)
    && hasOnlyKeys(value, ["text", "throughSequence", "messageCount", "proposalIds", "updatedAt"])
    && isText(value.text, 20_000)
    && Number.isInteger(value.throughSequence)
    && Number(value.throughSequence) >= 1
    && Number.isInteger(value.messageCount)
    && Number(value.messageCount) >= 1
    && isNodeIdArray(value.proposalIds, true)
    && isIsoDate(value.updatedAt);
}

export function isNotepadAiProgressEvent(value: unknown): value is NotepadAiProgressEvent {
  if (!isRecord(value) || !hasOnlyKeys(value, ["phase", "status", "message", "toolName", "metadata"])) return false;
  return (NOTEPAD_AI_PROGRESS_PHASES as readonly unknown[]).includes(value.phase)
    && ["running", "completed", "failed", "skipped"].includes(String(value.status))
    && isText(value.message, 2_000)
    && isOptionalText(value.toolName, 200)
    && (value.metadata === undefined || isRecord(value.metadata));
}

export function isNotepadAiJobRecord(value: unknown): value is NotepadAiJobRecord {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    "kind", "protocolVersion", "jobId", "projectId", "documentId", "status", "attempt", "request",
    "maxAttempts", "nextAttemptAt",
    "requestedBy", "requestedAt", "updatedAt", "startedAt", "finishedAt", "progress",
    "proposalId", "error", "cancellationRequestedAt", "workerId", "leaseToken", "leaseUntil"
  ])) return false;
  const status = String(value.status) as NotepadAiJobStatus;
  if (value.kind !== NOTEPAD_AI_JOB_KIND
    || value.protocolVersion !== NOTEPAD_AI_PROTOCOL_VERSION
    || !["queued", "running", "succeeded", "failed", "canceled"].includes(status)
    || !Number.isInteger(value.attempt) || Number(value.attempt) < 0 || Number(value.attempt) > 100
    || (value.maxAttempts !== undefined
      && (!Number.isInteger(value.maxAttempts) || Number(value.maxAttempts) < 1 || Number(value.maxAttempts) > 100))
    || (value.maxAttempts !== undefined && Number(value.attempt) > Number(value.maxAttempts))
    || !isOptionalText(value.nextAttemptAt, 100)
    || !isText(value.jobId, 200)
    || !isText(value.projectId, 200)
    || !isText(value.documentId, 200)
    || !isNotepadAiRequest(value.request)
    || value.request.runMode !== "job"
    || value.request.projectId !== value.projectId
    || value.request.documentId !== value.documentId
    || !isText(value.requestedBy, 200)
    || !isText(value.requestedAt, 100)
    || !isText(value.updatedAt, 100)
    || !isOptionalText(value.startedAt, 100)
    || !isOptionalText(value.finishedAt, 100)
    || (value.progress !== undefined && !isNotepadAiProgressEvent(value.progress))
    || !isOptionalText(value.proposalId, 200)
    || !isOptionalText(value.error, 4_000)
    || !isOptionalText(value.cancellationRequestedAt, 100)
    || !isOptionalText(value.workerId, 200)
    || !isOptionalText(value.leaseToken, 300)
    || !isOptionalText(value.leaseUntil, 100)) return false;
  if (status === "running" && (!value.startedAt || !value.workerId || !value.leaseToken || !value.leaseUntil || Number(value.attempt) < 1)) return false;
  if (status !== "queued" && value.nextAttemptAt !== undefined) return false;
  if (["succeeded", "failed", "canceled"].includes(status) && !value.finishedAt) return false;
  if (status === "succeeded" && !value.proposalId) return false;
  if (status === "failed" && !value.error) return false;
  if (status === "canceled" && !value.cancellationRequestedAt) return false;
  return true;
}

export interface NotepadAiDocumentRevision {
  editorSchemaVersion: number;
  collaborationProtocolVersion: number;
  yjsStateVector: string;
  capturedAt: string;
}

export interface NotepadAiSelectionContext {
  yjsField: string;
  sectionId: string;
  from: number;
  to: number;
  nodeIds: string[];
  selectedText: string;
  truncated: boolean;
}

export interface NotepadAiOutlineItem {
  nodeId: string;
  level: 1 | 2 | 3;
  title: string;
}

export interface NotepadAiNodeContext {
  nodeId: string;
  text: string;
  truncated: boolean;
}

export interface NotepadAiCursorInsertionTarget {
  nodeId: string;
  textOffset: number;
}

export type NotepadAiTextBoundaryAffinity = "before" | "after";

export interface NotepadAiSelectionReplacementTarget {
  nodeId: string;
  fromOffset: number;
  toOffset: number;
  fromAffinity?: NotepadAiTextBoundaryAffinity;
  toAffinity?: NotepadAiTextBoundaryAffinity;
}

export interface NotepadAiReferencedResource {
  projectId: string;
  resourceId: string;
  resourceType: string;
  title?: string;
}

export interface NotepadAiRequest {
  kind: typeof NOTEPAD_AI_REQUEST_KIND;
  protocolVersion: typeof NOTEPAD_AI_PROTOCOL_VERSION;
  requestId: string;
  projectId: string;
  documentId: string;
  runMode: NotepadAiRunMode;
  sessionId?: string;
  intent: NotepadAiIntent;
  instruction: string;
  locale: string;
  revision: NotepadAiDocumentRevision;
  selection: NotepadAiSelectionContext;
  nearbyText?: string;
  outline?: NotepadAiOutlineItem[];
  targetNodes?: NotepadAiNodeContext[];
  cursorInsertion?: NotepadAiCursorInsertionTarget;
  selectionReplacements?: NotepadAiSelectionReplacementTarget[];
  previousSuggestionTexts?: string[];
  referencedResources?: NotepadAiReferencedResource[];
  allowedOperations: NotepadAiOperationType[];
  allowPlatformTools: boolean;
  maxProposalOperations: number;
}

interface NotepadAiOperationBase {
  operationId: string;
  type: NotepadAiOperationType;
  yjsField: string;
  rationale?: string;
}

export interface NotepadAiReplaceTextOperation extends NotepadAiOperationBase {
  type: "replaceText";
  targetNodeId: string;
  fromOffset: number;
  toOffset: number;
  fromAffinity?: NotepadAiTextBoundaryAffinity;
  toAffinity?: NotepadAiTextBoundaryAffinity;
  text: string;
  expectedTextSha256: string;
}

export interface NotepadAiInsertBlocksOperation extends NotepadAiOperationBase {
  type: "insertBlocks";
  anchorNodeId: string;
  placement: "before" | "after";
  blocks: NotepadDocumentNode[];
}

export interface NotepadAiDeleteBlocksOperation extends NotepadAiOperationBase {
  type: "deleteBlocks";
  nodeIds: string[];
}

export interface NotepadAiSetParagraphStyleOperation extends NotepadAiOperationBase {
  type: "setParagraphStyle";
  nodeIds: string[];
  style: NotepadParagraphStyle;
}

export interface NotepadAiSetParagraphFormatOperation extends NotepadAiOperationBase {
  type: "setParagraphFormat";
  nodeIds: string[];
  attributes: NotepadParagraphFormatAttributes;
}

export interface NotepadAiSetListStyleOperation extends NotepadAiOperationBase {
  type: "setListStyle";
  nodeIds: string[];
  style: NotepadListStyle;
}

export interface NotepadAiSetTableFormatOperation extends NotepadAiOperationBase {
  type: "setTableFormat";
  tableNodeId: string;
  attributes: NotepadTableFormatAttributes;
}

export interface NotepadAiSetTableCellFormatOperation extends NotepadAiOperationBase {
  type: "setTableCellFormat";
  cellNodeIds: string[];
  attributes: NotepadTableCellFormatAttributes;
}

export type NotepadAiOperation =
  | NotepadAiReplaceTextOperation
  | NotepadAiInsertBlocksOperation
  | NotepadAiDeleteBlocksOperation
  | NotepadAiSetParagraphStyleOperation
  | NotepadAiSetParagraphFormatOperation
  | NotepadAiSetListStyleOperation
  | NotepadAiSetTableFormatOperation
  | NotepadAiSetTableCellFormatOperation;

export interface NotepadAiEvidence {
  evidenceId: string;
  sourceType: "document" | "platformResource" | "toolResult";
  title: string;
  sourceRef: string;
  excerpt?: string;
}

export interface NotepadAiProposal {
  kind: typeof NOTEPAD_AI_PROPOSAL_KIND;
  protocolVersion: typeof NOTEPAD_AI_PROTOCOL_VERSION;
  proposalId: string;
  requestId: string;
  projectId: string;
  documentId: string;
  createdAt: string;
  summary: string;
  baseRevision: NotepadAiDocumentRevision;
  operations: NotepadAiOperation[];
  evidence: NotepadAiEvidence[];
  warnings: string[];
  requiresReview: true;
}

export const NOTEPAD_AI_APPLICATION_AUDIT_KIND = "foundry.notepad.ai.application-audit";
export const NOTEPAD_AI_APPLICATION_PREPARATION_KIND = "foundry.notepad.ai.application-preparation";

export interface NotepadAiProviderAudit {
  modelId?: string;
  provider?: string;
  toolNames: string[];
  inputTokens?: number;
  outputTokens?: number;
  estimatedCostUsd?: number;
}

export interface NotepadAiProposalAuditRecord {
  proposal: NotepadAiProposal;
  actorId: string;
  intent: NotepadAiIntent;
  instruction: string;
  allowPlatformTools: boolean;
  referencedResources: NotepadAiReferencedResource[];
  provider: NotepadAiProviderAudit;
  recordedAt: string;
}

export interface NotepadAiApplicationAuditRequest {
  kind: typeof NOTEPAD_AI_APPLICATION_AUDIT_KIND;
  protocolVersion: typeof NOTEPAD_AI_PROTOCOL_VERSION;
  applicationId: string;
  proposalId: string;
  projectId: string;
  documentId: string;
  acceptedOperationIds: string[];
  baseRevision: NotepadAiDocumentRevision;
  appliedRevision: NotepadAiDocumentRevision;
  appliedAt: string;
}

/**
 * Immutable acceptance intent written before an AI proposal mutates the
 * collaborative document. A matching application audit completes the pair
 * after the document transaction has produced its applied revision.
 */
export interface NotepadAiApplicationPreparationRequest {
  kind: typeof NOTEPAD_AI_APPLICATION_PREPARATION_KIND;
  protocolVersion: typeof NOTEPAD_AI_PROTOCOL_VERSION;
  applicationId: string;
  proposalId: string;
  projectId: string;
  documentId: string;
  acceptedOperationIds: string[];
  baseRevision: NotepadAiDocumentRevision;
  preparedAt: string;
}

export interface NotepadAiApplicationPreparationRecord extends NotepadAiApplicationPreparationRequest {
  actorId: string;
  recordedAt: string;
}

export interface NotepadAiApplicationAuditRecord extends NotepadAiApplicationAuditRequest {
  actorId: string;
  recordedAt: string;
}

export interface NotepadAiAuditListResponse {
  ok: true;
  kind: "foundry.notepad.ai.audit-list";
  projectId: string;
  documentId: string;
  proposals: NotepadAiProposalAuditRecord[];
  applicationPreparations: NotepadAiApplicationPreparationRecord[];
  applications: NotepadAiApplicationAuditRecord[];
}

export type NotepadAiProposalApplicationStatus =
  | "applicable"
  | "partiallyApplicable"
  | "rebaseRequired"
  | "stale"
  | "invalid";

export interface NotepadAiProposalApplicationCheck {
  status: NotepadAiProposalApplicationStatus;
  applicableOperationIds: string[];
  rejectedOperationIds: string[];
  reasons: string[];
}

export function isNotepadAiRequest(value: unknown): value is NotepadAiRequest {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    "kind", "protocolVersion", "requestId", "projectId", "documentId", "runMode", "sessionId", "intent",
    "instruction", "locale", "revision", "selection", "nearbyText", "outline", "targetNodes", "cursorInsertion", "selectionReplacements", "previousSuggestionTexts", "referencedResources",
    "allowedOperations", "allowPlatformTools", "maxProposalOperations"
  ])) return false;
  return value.kind === NOTEPAD_AI_REQUEST_KIND
    && value.protocolVersion === NOTEPAD_AI_PROTOCOL_VERSION
    && isText(value.requestId, 200)
    && isText(value.projectId, 200)
    && isText(value.documentId, 200)
    && ["quick", "session", "job"].includes(String(value.runMode))
    && (value.runMode === "session" ? isText(value.sessionId, 200) : value.sessionId === undefined)
    && (NOTEPAD_AI_INTENTS as readonly unknown[]).includes(value.intent)
    && isText(value.instruction, 20_000)
    && isText(value.locale, 40)
    && isNotepadAiRevision(value.revision)
    && isNotepadAiSelection(value.selection)
    && isOptionalText(value.nearbyText, 40_000)
    && (value.outline === undefined || isArrayOf(value.outline, 500, isNotepadAiOutlineItem))
    && (value.targetNodes === undefined || isArrayOf(value.targetNodes, 100, isNotepadAiNodeContext))
    && (value.cursorInsertion === undefined || isNotepadAiCursorInsertionTarget(value.cursorInsertion))
    && (value.selectionReplacements === undefined
      || (isArrayOf(value.selectionReplacements, 100, isNotepadAiSelectionReplacementTarget)
        && isNotepadAiSelectionReplacementRequest(value)))
    && (value.previousSuggestionTexts === undefined || isNotepadAiPreviousSuggestionRequest(value))
    && (value.referencedResources === undefined
      || isArrayOf(value.referencedResources, 100, isNotepadAiReferencedResource))
    && isUniqueEnumArray(value.allowedOperations, NOTEPAD_AI_OPERATION_TYPES, 1, NOTEPAD_AI_OPERATION_TYPES.length)
    && typeof value.allowPlatformTools === "boolean"
    && Number.isInteger(value.maxProposalOperations)
    && Number(value.maxProposalOperations) >= 1
    && Number(value.maxProposalOperations) <= 200;
}

function isNotepadAiSelectionReplacementTarget(value: unknown): value is NotepadAiSelectionReplacementTarget {
  return isRecord(value)
    && hasOnlyKeys(value, ["nodeId", "fromOffset", "toOffset", "fromAffinity", "toAffinity"])
    && isText(value.nodeId, 200)
    && isNonNegativeInteger(value.fromOffset)
    && isNonNegativeInteger(value.toOffset)
    && isOptionalNotepadAiTextBoundaryAffinity(value.fromAffinity)
    && isOptionalNotepadAiTextBoundaryAffinity(value.toAffinity)
    && Number(value.toOffset) > Number(value.fromOffset);
}

function isOptionalNotepadAiTextBoundaryAffinity(value: unknown): boolean {
  return value === undefined || value === "before" || value === "after";
}

function isNotepadAiSelectionReplacementRequest(value: Record<string, unknown>): boolean {
  const targets = value.selectionReplacements as NotepadAiSelectionReplacementTarget[];
  const selection = value.selection as NotepadAiSelectionContext;
  const targetNodes = value.targetNodes as NotepadAiNodeContext[] | undefined;
  const previousSuggestionTexts = value.previousSuggestionTexts;
  const targetNodeMap = new Map((targetNodes ?? []).map((node) => [node.nodeId, node]));
  const selectedSegments = targets.map((target) => {
    const node = targetNodeMap.get(target.nodeId);
    return node && !node.truncated && target.toOffset <= node.text.length
      ? node.text.slice(target.fromOffset, target.toOffset)
      : null;
  });
  return targets.length > 0
    && value.intent === "rewrite"
    && Array.isArray(value.allowedOperations)
    && value.allowedOperations.length === 1
    && value.allowedOperations[0] === "replaceText"
    && value.maxProposalOperations === targets.length
    && value.allowPlatformTools === false
    && selection.selectedText.length > 0
    && selection.truncated === false
    && new Set(targets.map((target) => target.nodeId)).size === targets.length
    && targets.every((target) => selection.nodeIds.includes(target.nodeId))
    && selectedSegments.every((segment): segment is string => segment !== null)
    && selectedSegments.join("\n") === selection.selectedText
    && (previousSuggestionTexts === undefined
      || (Array.isArray(previousSuggestionTexts)
        && previousSuggestionTexts.length === targets.length
        && previousSuggestionTexts.every((text) => isText(text, 40_000))));
}

function isNotepadAiPreviousSuggestionRequest(value: Record<string, unknown>): boolean {
  const previousSuggestionTexts = value.previousSuggestionTexts;
  if (!Array.isArray(previousSuggestionTexts)
    || previousSuggestionTexts.some((text) => !isText(text, 40_000))) return false;
  if (Array.isArray(value.selectionReplacements)) {
    return previousSuggestionTexts.length === value.selectionReplacements.length;
  }
  return isRecord(value.cursorInsertion)
    && value.intent === "draft"
    && Array.isArray(value.allowedOperations)
    && value.allowedOperations.length === 1
    && value.allowedOperations[0] === "replaceText"
    && value.allowPlatformTools === false
    && value.maxProposalOperations === 1
    && previousSuggestionTexts.length === 1;
}

function isNotepadAiCursorInsertionTarget(value: unknown): value is NotepadAiCursorInsertionTarget {
  return isRecord(value)
    && hasOnlyKeys(value, ["nodeId", "textOffset"])
    && isText(value.nodeId, 200)
    && isNonNegativeInteger(value.textOffset);
}

function isNotepadAiNodeContext(value: unknown): value is NotepadAiNodeContext {
  return isRecord(value)
    && hasOnlyKeys(value, ["nodeId", "text", "truncated"])
    && isText(value.nodeId, 200)
    && typeof value.text === "string"
    && value.text.length <= 100_000
    && typeof value.truncated === "boolean";
}

export function isNotepadAiProposal(value: unknown): value is NotepadAiProposal {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    "kind", "protocolVersion", "proposalId", "requestId", "projectId", "documentId", "createdAt",
    "summary", "baseRevision", "operations", "evidence", "warnings", "requiresReview"
  ])) return false;
  if (value.kind !== NOTEPAD_AI_PROPOSAL_KIND
    || value.protocolVersion !== NOTEPAD_AI_PROTOCOL_VERSION
    || !isText(value.proposalId, 200)
    || !isText(value.requestId, 200)
    || !isText(value.projectId, 200)
    || !isText(value.documentId, 200)
    || !isIsoDate(value.createdAt)
    || !isText(value.summary, 4_000)
    || !isNotepadAiRevision(value.baseRevision)
    || !isArrayOf(value.operations, 200, isNotepadAiOperation)
    || !isArrayOf(value.evidence, 200, isNotepadAiEvidence)
    || !isArrayOf(value.warnings, 100, (item): item is string => typeof item === "string" && item.length <= 2_000)
    || value.requiresReview !== true) return false;
  const ids = value.operations.map((operation) => operation.operationId);
  return new Set(ids).size === ids.length;
}

export function isNotepadAiApplicationAuditRequest(value: unknown): value is NotepadAiApplicationAuditRequest {
  return isRecord(value)
    && hasOnlyKeys(value, [
      "kind", "protocolVersion", "applicationId", "proposalId", "projectId", "documentId",
      "acceptedOperationIds", "baseRevision", "appliedRevision", "appliedAt"
    ])
    && value.kind === NOTEPAD_AI_APPLICATION_AUDIT_KIND
    && value.protocolVersion === NOTEPAD_AI_PROTOCOL_VERSION
    && isText(value.applicationId, 200)
    && isText(value.proposalId, 200)
    && isText(value.projectId, 200)
    && isText(value.documentId, 200)
    && isNodeIdArray(value.acceptedOperationIds)
    && isNotepadAiRevision(value.baseRevision)
    && isNotepadAiRevision(value.appliedRevision)
    && isIsoDate(value.appliedAt);
}

export function isNotepadAiApplicationPreparationRequest(
  value: unknown
): value is NotepadAiApplicationPreparationRequest {
  return isRecord(value)
    && hasOnlyKeys(value, [
      "kind", "protocolVersion", "applicationId", "proposalId", "projectId", "documentId",
      "acceptedOperationIds", "baseRevision", "preparedAt"
    ])
    && value.kind === NOTEPAD_AI_APPLICATION_PREPARATION_KIND
    && value.protocolVersion === NOTEPAD_AI_PROTOCOL_VERSION
    && isText(value.applicationId, 200)
    && isText(value.proposalId, 200)
    && isText(value.projectId, 200)
    && isText(value.documentId, 200)
    && isNodeIdArray(value.acceptedOperationIds)
    && isNotepadAiRevision(value.baseRevision)
    && isIsoDate(value.preparedAt);
}

export function isNotepadAiOperation(value: unknown): value is NotepadAiOperation {
  if (!isRecord(value)
    || !isText(value.operationId, 200)
    || !(NOTEPAD_AI_OPERATION_TYPES as readonly unknown[]).includes(value.type)
    || !isYjsField(value.yjsField)
    || !isOptionalText(value.rationale, 2_000)) return false;
  const base = ["operationId", "type", "yjsField", "rationale"];
  if (value.type === "replaceText") {
    return hasOnlyKeys(value, [
      ...base,
      "targetNodeId",
      "fromOffset",
      "toOffset",
      "fromAffinity",
      "toAffinity",
      "text",
      "expectedTextSha256"
    ])
      && isText(value.targetNodeId, 200)
      && isNonNegativeInteger(value.fromOffset)
      && isNonNegativeInteger(value.toOffset)
      && Number(value.fromOffset) <= Number(value.toOffset)
      && isOptionalNotepadAiTextBoundaryAffinity(value.fromAffinity)
      && isOptionalNotepadAiTextBoundaryAffinity(value.toAffinity)
      && typeof value.text === "string" && value.text.length <= 100_000
      && typeof value.expectedTextSha256 === "string" && /^[a-f0-9]{64}$/u.test(value.expectedTextSha256);
  }
  if (value.type === "insertBlocks") {
    return hasOnlyKeys(value, [...base, "anchorNodeId", "placement", "blocks"])
      && isText(value.anchorNodeId, 200)
      && (value.placement === "before" || value.placement === "after")
      && Array.isArray(value.blocks) && value.blocks.length >= 1 && value.blocks.length <= 100
      && isNotepadDocumentTree({ type: "doc", content: value.blocks });
  }
  if (value.type === "deleteBlocks") {
    return hasOnlyKeys(value, [...base, "nodeIds"]) && isNodeIdArray(value.nodeIds);
  }
  if (value.type === "setParagraphStyle") {
    return hasOnlyKeys(value, [...base, "nodeIds", "style"])
      && isNodeIdArray(value.nodeIds) && isNotepadParagraphStyle(value.style);
  }
  if (value.type === "setParagraphFormat") {
    return hasOnlyKeys(value, [...base, "nodeIds", "attributes"])
      && isNodeIdArray(value.nodeIds) && isNotepadParagraphFormatAttributes(value.attributes);
  }
  if (value.type === "setListStyle") {
    return hasOnlyKeys(value, [...base, "nodeIds", "style"])
      && isNodeIdArray(value.nodeIds)
      && (isNotepadBulletListStyle(value.style) || isNotepadNumberingStyle(value.style));
  }
  if (value.type === "setTableFormat") {
    return hasOnlyKeys(value, [...base, "tableNodeId", "attributes"])
      && isText(value.tableNodeId, 200) && isNotepadTableFormatAttributes(value.attributes);
  }
  return hasOnlyKeys(value, [...base, "cellNodeIds", "attributes"])
    && isNodeIdArray(value.cellNodeIds) && isNotepadTableCellFormatAttributes(value.attributes);
}

function isNotepadAiRevision(value: unknown): value is NotepadAiDocumentRevision {
  return isRecord(value)
    && hasOnlyKeys(value, ["editorSchemaVersion", "collaborationProtocolVersion", "yjsStateVector", "capturedAt"])
    && Number.isInteger(value.editorSchemaVersion) && Number(value.editorSchemaVersion) > 0
    && Number.isInteger(value.collaborationProtocolVersion) && Number(value.collaborationProtocolVersion) > 0
    && typeof value.yjsStateVector === "string" && value.yjsStateVector.length >= 1 && value.yjsStateVector.length <= 65_536
    && isIsoDate(value.capturedAt);
}

function isNotepadAiSelection(value: unknown): value is NotepadAiSelectionContext {
  return isRecord(value)
    && hasOnlyKeys(value, ["yjsField", "sectionId", "from", "to", "nodeIds", "selectedText", "truncated"])
    && isYjsField(value.yjsField)
    && isText(value.sectionId, 200)
    && isNonNegativeInteger(value.from)
    && isNonNegativeInteger(value.to)
    && Number(value.from) <= Number(value.to)
    && isNodeIdArray(value.nodeIds, true)
    && typeof value.selectedText === "string" && value.selectedText.length <= 40_000
    && typeof value.truncated === "boolean";
}

function isNotepadAiOutlineItem(value: unknown): value is NotepadAiOutlineItem {
  return isRecord(value)
    && hasOnlyKeys(value, ["nodeId", "level", "title"])
    && isText(value.nodeId, 200)
    && [1, 2, 3].includes(Number(value.level))
    && isText(value.title, 1_000);
}

function isNotepadAiReferencedResource(value: unknown): value is NotepadAiReferencedResource {
  return isRecord(value)
    && hasOnlyKeys(value, ["projectId", "resourceId", "resourceType", "title"])
    && isText(value.projectId, 200)
    && isText(value.resourceId, 500)
    && isText(value.resourceType, 100)
    && isOptionalText(value.title, 1_000);
}

function isNotepadAiEvidence(value: unknown): value is NotepadAiEvidence {
  return isRecord(value)
    && hasOnlyKeys(value, ["evidenceId", "sourceType", "title", "sourceRef", "excerpt"])
    && isText(value.evidenceId, 200)
    && ["document", "platformResource", "toolResult"].includes(String(value.sourceType))
    && isText(value.title, 1_000)
    && isText(value.sourceRef, 2_000)
    && isOptionalText(value.excerpt, 4_000);
}

function isNodeIdArray(value: unknown, allowEmpty = false): value is string[] {
  return Array.isArray(value)
    && (allowEmpty || value.length >= 1)
    && value.length <= 500
    && value.every((item) => isText(item, 200))
    && new Set(value).size === value.length;
}

function isYjsField(value: unknown): value is string {
  return typeof value === "string" && value.length >= 1 && value.length <= 300 && !/[\u0000-\u001f\u007f]/u.test(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function hasOnlyKeys(value: Record<string, unknown>, allowed: readonly string[]): boolean {
  const keys = new Set(allowed);
  return Object.keys(value).every((key) => keys.has(key));
}

function isText(value: unknown, maxLength: number): value is string {
  return typeof value === "string" && Boolean(value.trim()) && value.length <= maxLength;
}

function isOptionalText(value: unknown, maxLength: number): boolean {
  return value === undefined || (typeof value === "string" && value.length <= maxLength);
}

function isIsoDate(value: unknown): value is string {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

function isNonNegativeInteger(value: unknown): boolean {
  return Number.isInteger(value) && Number(value) >= 0;
}

function isArrayOf<T>(
  value: unknown,
  maxLength: number,
  validator: (item: unknown) => item is T
): value is T[] {
  return Array.isArray(value) && value.length <= maxLength && value.every(validator);
}

function isUniqueEnumArray(
  value: unknown,
  allowed: readonly string[],
  minLength: number,
  maxLength: number
): value is string[] {
  return Array.isArray(value)
    && value.length >= minLength
    && value.length <= maxLength
    && value.every((item) => typeof item === "string" && allowed.includes(item))
    && new Set(value).size === value.length;
}
