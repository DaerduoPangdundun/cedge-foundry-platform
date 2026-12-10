import type { PlatformOperationOwner } from "#shared/platform-operations";
import type { PlatformRuntimeServices, PlatformWriteProposalService } from "../../core/runtime/platform_runtime_services.js";
import type { PlatformAuthService } from "../../platform/identity/platform_auth.js";

export const WORKSHOP_OPERATION_OWNER: PlatformOperationOwner = { kind: "application", id: "workshop", version: "1.0.0" };
export const WORKSHOP_OPERATIONS = {
  publication: "application.workshop.publication.inspect.v1",
  widgets: "application.workshop.widgets.list.v1",
  query: "application.workshop.widget.objects.query.v1",
  validate: "application.workshop.widget.action.validate.v1",
  preview: "application.workshop.widget.action.preview.v1",
  propose: "application.workshop.proposal.create.v1",
  proposal: "application.workshop.proposal.status.v1"
} as const;
export type WorkshopOperationAction = keyof typeof WORKSHOP_OPERATIONS;

export interface WorkshopOperationServices {
  workshop: () => PlatformRuntimeServices["workshop"];
  projects: () => PlatformRuntimeServices["projects"];
  auth: () => PlatformAuthService | undefined;
  objects?: () => PlatformRuntimeServices["objects"];
  actions?: () => PlatformRuntimeServices["actions"];
  logic?: () => PlatformRuntimeServices["logic"];
  proposals?: () => PlatformWriteProposalService | undefined;
  persistence?: () => PlatformRuntimeServices["persistence"];
  ontology?: () => PlatformRuntimeServices["ontology"];
  foundryConfig?: () => PlatformRuntimeServices["foundryConfig"];
}

export const workshopText = { type: "string", minLength: 1, maxLength: 512 };
export const workshopSha = { type: "string", pattern: "^[a-f0-9]{64}$" };
export const workshopPinProperties = { draftId: workshopText, version: { type: "integer", minimum: 1 }, payloadSha256: workshopSha };
export const workshopPinKeys = ["draftId", "version", "payloadSha256"];
const widget = { widgetId: workshopText };
const objectReference = { type: "object", properties: { objectTypeId: workshopText, objectId: workshopText },
  required: ["objectTypeId", "objectId"], additionalProperties: false };
const actionInput = { ...widget, input: { type: "object", maxProperties: 100, additionalProperties: true }, currentObject: objectReference };
const idempotencyKey = { type: "string", pattern: "^[A-Za-z0-9_-]{16,160}$" };

export function workshopOperationInputSchema(action: WorkshopOperationAction): Record<string, unknown> {
  const properties = action === "publication" || action === "widgets" ? {} : action === "query"
    ? { ...widget, variableId: workshopText, limit: { type: "integer", minimum: 1, maximum: 100 } }
    : action === "proposal" ? { ...widget, proposalId: workshopText, idempotencyKey }
      : action === "propose" ? { ...actionInput, idempotencyKey } : actionInput;
  const required = [...workshopPinKeys, ...(["publication", "widgets"].includes(action) ? [] : ["widgetId"]),
    ...(action === "propose" ? ["idempotencyKey"] : action === "proposal" ? ["proposalId", "idempotencyKey"] : [])];
  return { type: "object", properties: { ...workshopPinProperties, ...properties }, required, additionalProperties: false };
}

export const workshopPublicationSchema = { type: "object", additionalProperties: false,
  required: ["draftId", "appId", "projectId", "resourceId", "resourceType", "version", "payloadSha256"],
  properties: { draftId: workshopText, appId: workshopText, projectId: workshopText, resourceId: workshopText,
    resourceType: { const: "runtime-workshop" }, version: { type: "integer", minimum: 1 }, payloadSha256: workshopSha } };
export const workshopProposalSchema = { type: "object", additionalProperties: false,
  required: ["proposalId", "actionTypeId", "status", "createdAt"], properties: { proposalId: workshopText, actionTypeId: workshopText,
    actionTypeVersion: workshopText, status: { enum: ["draft", "approved", "rejected", "withdrawn", "executed", "failed", "reverted"] }, createdAt: workshopText } };
export const workshopGovernanceSchema = { type: "object", additionalProperties: false,
  required: ["provider", "action", "receiptId", "status", "occurredAt"], properties: { provider: workshopText,
    action: { enum: ["propose", "preview"] }, receiptId: workshopText, status: { enum: ["proposed", "previewed"] }, occurredAt: workshopText } };

export function workshopOperationOutputSchema(action: WorkshopOperationAction): Record<string, unknown> {
  const result = action === "publication" ? {} : action === "widgets" ? {
    widgets: { type: "array", maxItems: 1000, items: { type: "object", required: ["id", "kind", "name"], additionalProperties: false,
      properties: { id: workshopText, kind: workshopText, name: { type: "string", maxLength: 4096 } } } }
  } : action === "query" ? { objects: { type: "array", maxItems: 100, items: { type: "object", required: ["objectTypeId", "objectId", "properties"], additionalProperties: false,
    properties: { objectTypeId: workshopText, objectId: workshopText, properties: { type: "object", maxProperties: 256, additionalProperties: true } } } } }
    : action === "validate" ? { validation: { type: "object", required: ["valid"], additionalProperties: false,
      properties: { valid: { type: "boolean" }, issueCount: { type: "integer", minimum: 0 } } } }
      : action === "preview" ? { preview: { type: "object", required: ["runId", "functionId", "status"], additionalProperties: false,
        properties: { runId: workshopText, functionId: workshopText, functionVersion: workshopText, status: workshopText } }, governance: workshopGovernanceSchema }
        : { proposal: workshopProposalSchema, ...(action === "propose" ? { governance: workshopGovernanceSchema } : {}) };
  return { type: "object", additionalProperties: false,
    required: ["publication", "authorityFingerprint", "requestFingerprint", "sourceSeal", ...Object.keys(result)],
    properties: { publication: workshopPublicationSchema, authorityFingerprint: workshopSha, requestFingerprint: workshopSha, sourceSeal: workshopSha, ...result } };
}
