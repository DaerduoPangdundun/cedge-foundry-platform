import { z } from "zod";
import {
  requestHttpUrlSchema,
  requestIdSchema,
  requestIsoTimestampSchema,
  requestJsonObjectSchema,
  requestLongTextSchema,
  requestNonNegativeIntegerSchema,
  requestStrictObject,
  requestStringListSchema,
  requestTextSchema
} from "../../http/request_schema.js";

const resourceReadAccessSchema = z.array(requestStrictObject({
  resourceId: requestIdSchema,
  principalIds: z.array(requestIdSchema).max(200)
})).max(1_000);
const cadUnitPolicySchema = requestStrictObject({
  defaultUnitsCode: z.number().int().min(1).max(24).nullable(),
  drawingOverrides: z.array(requestStrictObject({
    sourceSha256: z.string().regex(/^[a-fA-F0-9]{64}$/u),
    unitsCode: z.number().int().min(1).max(24),
    reason: requestLongTextSchema
  })).max(200),
  reason: requestLongTextSchema
});

export const projectCreateRequestBodySchema = requestStrictObject({
  idempotencyKey: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u).optional(),
  name: requestTextSchema.optional(),
  description: requestLongTextSchema.optional(),
  actor: requestIdSchema.optional(),
  tags: requestStringListSchema.optional(),
  members: z.array(requestJsonObjectSchema).max(10_000).optional(),
  resourceReadAccess: resourceReadAccessSchema.optional(),
  ontologyResourceAccess: z.array(requestJsonObjectSchema).max(10_000).optional(),
  metadata: requestJsonObjectSchema.optional()
});

export const projectOntologyResourceAccessUpdateRequestBodySchema = requestStrictObject({
  inheritance: z.enum(["project", "restricted"]),
  grants: z.array(requestJsonObjectSchema).max(10_000).optional(),
  expectedPolicyRevision: requestNonNegativeIntegerSchema.nullable().optional(),
  expectedProjectUpdatedAt: requestIsoTimestampSchema.optional()
});

export const projectMemberUpdateRequestBodySchema = requestStrictObject({
  displayName: requestTextSchema.nullable().optional(),
  role: requestIdSchema.optional(),
  capabilities: requestStringListSchema.optional(),
  actor: requestIdSchema.optional()
});
export const projectMemberDeleteRequestBodySchema = requestStrictObject({ actor: requestIdSchema.optional() });

const projectResourceCommonShape = {
  name: requestTextSchema.optional(),
  kind: requestIdSchema.optional(),
  resourceType: requestIdSchema.optional(),
  icon: requestTextSchema.optional(),
  status: requestIdSchema.optional(),
  actor: requestIdSchema.optional(),
  tags: requestStringListSchema.optional(),
  placement: requestTextSchema.optional(),
  reference: requestJsonObjectSchema.optional(),
  metadata: requestJsonObjectSchema.optional()
};

export const projectResourceCreateRequestBodySchema = requestStrictObject({
  resourceId: requestIdSchema.optional(),
  ...projectResourceCommonShape,
  section: requestTextSchema.optional(),
  sourceUrl: requestHttpUrlSchema.optional(),
  fileCount: requestNonNegativeIntegerSchema.optional(),
  fileNames: requestStringListSchema.optional(),
  files: z.array(requestJsonObjectSchema).max(10_000).optional()
});

export const projectResourceUpdateRequestBodySchema = requestStrictObject({
  expectedUpdatedAt: requestIsoTimestampSchema.optional(),
  ...projectResourceCommonShape,
  section: requestTextSchema.nullable().optional(),
  sourceUrl: requestHttpUrlSchema.nullable().optional(),
  fileCount: requestNonNegativeIntegerSchema.nullable().optional(),
  fileNames: requestStringListSchema.optional(),
  metadataPatch: requestJsonObjectSchema.optional()
});

export const projectMapCopyRequestBodySchema = requestStrictObject({
  name: requestTextSchema,
  mapState: requestJsonObjectSchema
});

export const projectResourceArchiveRequestBodySchema = requestStrictObject({ actor: requestIdSchema.optional() });

export const projectUpdateRequestBodySchema = requestStrictObject({
  expectedUpdatedAt: requestIsoTimestampSchema.optional(),
  cadUnitPolicy: cadUnitPolicySchema.nullable().optional(),
  resourceReadAccess: resourceReadAccessSchema.optional(),
  name: requestTextSchema.optional(),
  description: requestLongTextSchema.nullable().optional(),
  status: z.enum(["active", "archived"]).optional(),
  actor: requestIdSchema.optional(),
  tags: requestStringListSchema.optional(),
  ontologyResourceAccess: z.array(requestJsonObjectSchema).max(10_000).optional(),
  metadata: requestJsonObjectSchema.optional()
});
