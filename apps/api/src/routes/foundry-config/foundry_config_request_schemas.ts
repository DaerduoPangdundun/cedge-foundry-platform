import { z } from "zod";
import {
  requestIdSchema,
  requestIsoTimestampSchema,
  requestJsonObjectSchema,
  requestNonNegativeIntegerSchema,
  requestPositiveIntegerSchema,
  requestStrictObject,
  requestStringListSchema,
  requestTextSchema
} from "../../http/request_schema.js";

const foundryConfigProjectBindingSchema = requestStrictObject({
  projectId: requestIdSchema,
  resourceId: requestIdSchema,
  resourceType: requestIdSchema,
  resourceName: requestTextSchema.optional()
});

const foundryConfigDraftCreateShape = {
  kind: z.enum(["ontology_object_type", "ontology", "action_type", "governance", "workspace"]).optional(),
  title: requestTextSchema.optional(),
  payload: z.json().optional(),
  objectType: z.json().optional(),
  createdBy: requestIdSchema.optional(),
  projectId: requestIdSchema.optional(),
  branchId: requestIdSchema.optional(),
  resourceId: requestIdSchema.optional(),
  resourceType: requestIdSchema.optional(),
  resourceName: requestTextSchema.optional(),
  projectBinding: foundryConfigProjectBindingSchema.optional(),
  notes: z.array(requestTextSchema).max(10_000).optional(),
  impact: z.json().optional(),
  deletionImpact: z.json().optional()
};

export const foundryConfigDraftCreateRequestBodySchema = requestStrictObject(foundryConfigDraftCreateShape);
export const foundryConfigObjectTypeDraftCreateRequestBodySchema = z.union([
  foundryConfigDraftCreateRequestBodySchema,
  requestStrictObject({ drafts: z.array(foundryConfigDraftCreateRequestBodySchema).min(1).max(100) })
]);

const foundryConfigTransitionShape = {
  actor: requestIdSchema.optional(),
  reviewer: requestIdSchema.optional(),
  approvedBy: requestIdSchema.optional(),
  changeTicket: requestTextSchema.optional(),
  notes: z.array(requestTextSchema).max(10_000).optional(),
  expectedStatus: z.enum(["draft", "validated", "in_review", "published", "rejected"]).optional(),
  expectedUpdatedAt: requestIsoTimestampSchema.optional(),
  expectedRevision: requestNonNegativeIntegerSchema.optional()
};

export const foundryConfigDraftCreateTransitionRequestBodySchema = requestStrictObject({
  ...foundryConfigDraftCreateShape,
  ...foundryConfigTransitionShape
});
export const foundryConfigTransitionRequestBodySchema = requestStrictObject(foundryConfigTransitionShape);

const objectTypeDeleteBindingsSchema = z.array(requestStrictObject({
  objectTypeId: requestIdSchema,
  resourceId: requestIdSchema.optional(),
  resourceType: requestIdSchema.optional()
})).max(100).optional();

export const foundryConfigObjectTypesDeleteRequestBodySchema = requestStrictObject({
  ...foundryConfigDraftCreateShape,
  objectTypeIds: requestStringListSchema.min(1),
  objectTypeBindings: objectTypeDeleteBindingsSchema
});
export const foundryConfigOntologyResourcesDeleteRequestBodySchema = requestStrictObject({
  ...foundryConfigDraftCreateShape,
  objectTypeIds: requestStringListSchema,
  objectTypeBindings: objectTypeDeleteBindingsSchema,
  actionTypeIds: requestStringListSchema,
  linkTypeIds: requestStringListSchema.optional()
});

export const foundryConfigOntologyOverlayImportRequestBodySchema = requestStrictObject({
  bundle: requestJsonObjectSchema.optional(),
  actor: requestIdSchema.optional(),
  approvedBy: requestIdSchema.optional(),
  approvalId: requestIdSchema.optional(),
  changeTicket: requestTextSchema.optional(),
  notes: z.array(requestTextSchema).max(10_000).optional(),
  requireSignature: z.boolean().optional(),
  requireApproval: z.boolean().optional(),
  requireChangeTicket: z.boolean().optional(),
  requireSeparateImporter: z.boolean().optional(),
  approvalTtlSeconds: requestPositiveIntegerSchema.optional(),
  expiresAt: requestIsoTimestampSchema.optional(),
  approvalExpiresAt: requestIsoTimestampSchema.optional(),
  sourceRuntimeId: requestIdSchema.optional(),
  targetRuntimeId: requestIdSchema.optional(),
  environment: requestIdSchema.optional()
});

export const openApplyActionDraftGenerationRequestBodySchema = requestStrictObject({
  projectId: requestIdSchema,
  sourceResourceId: requestIdSchema,
  notes: z.array(requestTextSchema).max(10_000).optional()
});
