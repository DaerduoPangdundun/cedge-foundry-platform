import { z } from "zod";
import {
  requestIdSchema,
  requestIsoTimestampSchema,
  requestJsonObjectSchema,
  requestLongTextSchema,
  requestPositiveIntegerSchema,
  requestRequiredTextSchema,
  requestStrictObject,
  requestStringListSchema,
  requestTextSchema
} from "../../http/request_schema.js";

export const codeProjectContextSchema = requestStrictObject({
  projectId: requestIdSchema,
  name: requestRequiredTextSchema,
  location: requestRequiredTextSchema,
  pathSegments: requestStringListSchema
});

const codeProjectBindingSchema = requestStrictObject({
  projectId: requestIdSchema,
  resourceId: requestIdSchema,
  resourceType: requestIdSchema
});

export const codeRepositoryCreateRequestBodySchema = requestStrictObject({
  repoId: requestIdSchema.optional(),
  name: requestTextSchema.optional(),
  templateId: requestIdSchema.optional(),
  kind: requestIdSchema.optional(),
  actor: requestIdSchema.optional(),
  projectContext: codeProjectContextSchema.optional(),
  resourceId: requestIdSchema.optional(),
  projectBinding: codeProjectBindingSchema.optional(),
  projectId: requestIdSchema.optional(),
  resourceType: requestIdSchema.optional(),
  projectAccess: requestJsonObjectSchema.optional()
});

export const codeRepositoryUpdateRequestBodySchema = requestStrictObject({
  name: requestTextSchema.optional(),
  description: requestLongTextSchema.optional(),
  archived: z.boolean().optional(),
  actor: requestIdSchema.optional(),
  projectContext: codeProjectContextSchema.optional(),
  resourceId: requestIdSchema.optional(),
  projectBinding: codeProjectBindingSchema.optional(),
  settings: requestJsonObjectSchema.optional(),
  projectId: requestIdSchema.optional(),
  resourceType: requestIdSchema.optional(),
  projectAccess: requestJsonObjectSchema.optional()
});

export const codeRepositoryDeleteRequestBodySchema = requestStrictObject({
  actor: requestIdSchema.optional(),
  projectContext: codeProjectContextSchema.optional(),
  projectId: requestIdSchema.optional(),
  projectBinding: codeProjectBindingSchema.optional(),
  resourceId: requestIdSchema.optional(),
  resourceType: requestIdSchema.optional(),
  projectAccess: requestJsonObjectSchema.optional()
});

export const codeBranchCheckoutRequestBodySchema = requestStrictObject({ name: requestIdSchema.optional() });
export const codeBranchCreateRequestBodySchema = requestStrictObject({
  name: requestIdSchema.optional(),
  checkout: z.boolean().optional(),
  startPoint: requestIdSchema.optional(),
  actor: requestIdSchema.optional()
});
export const codeBranchDeleteRequestBodySchema = requestStrictObject({
  name: requestIdSchema.optional(),
  actor: requestIdSchema.optional()
});
export const codeBranchMergeRequestBodySchema = requestStrictObject({
  source: requestIdSchema.optional(),
  target: requestIdSchema.optional(),
  message: requestLongTextSchema.optional(),
  actor: requestIdSchema.optional(),
  dryRun: z.boolean().optional()
});
export const codeTagCreateRequestBodySchema = requestStrictObject({
  name: requestIdSchema.optional(),
  sourceBranch: requestIdSchema.optional(),
  commitHash: requestIdSchema.optional(),
  actor: requestIdSchema.optional()
});
export const codeTagDeleteRequestBodySchema = requestStrictObject({
  name: requestIdSchema.optional(),
  actor: requestIdSchema.optional()
});
export const codeCommitRequestBodySchema = requestStrictObject({
  message: requestLongTextSchema.optional(),
  actor: requestIdSchema.optional(),
  files: requestStringListSchema.optional()
});
export const codePreviewRequestBodySchema = requestStrictObject({
  buildId: requestIdSchema.optional(),
  input: requestJsonObjectSchema.optional()
});
export const codeNpmDependencyInstallRequestBodySchema = requestStrictObject({
  name: z.string().trim().min(1).max(214),
  spec: z.string().trim().min(1).max(128),
  expectedManifestModifiedAt: requestIsoTimestampSchema.optional(),
  expectedLockModifiedAt: requestIsoTimestampSchema.optional()
});

export const codeFileSaveRequestBodySchema = requestStrictObject({
  path: requestRequiredTextSchema.optional(),
  content: z.json().optional(),
  actor: requestIdSchema.optional(),
  createOnly: z.boolean().optional(),
  expectedModifiedAt: requestIsoTimestampSchema.optional()
});
export const codeFileDiscardRequestBodySchema = requestStrictObject({
  path: requestRequiredTextSchema.optional(),
  actor: requestIdSchema.optional()
});
export const codeFileRenameRequestBodySchema = requestStrictObject({
  path: requestRequiredTextSchema.optional(),
  newPath: requestRequiredTextSchema.optional(),
  actor: requestIdSchema.optional()
});
export const codeFileDeleteRequestBodySchema = codeFileDiscardRequestBodySchema;
export const codeDirectoryDeleteRequestBodySchema = requestStrictObject({
  path: requestRequiredTextSchema,
  expectedUpdatedAt: requestIsoTimestampSchema
});
export const codeDirectoryRenameRequestBodySchema = codeDirectoryDeleteRequestBodySchema.extend({ newPath: requestRequiredTextSchema });

const codeResourceImportChangeSchema = z.union([
  requestStrictObject({
    action: z.enum(["add", "remove"]),
    collection: requestIdSchema,
    rid: requestIdSchema,
    version: requestIdSchema.optional()
  }),
  requestStrictObject({
    action: z.enum(["add", "remove"]),
    model: z.literal(true),
    rid: requestIdSchema,
    apiName: requestIdSchema.optional()
  }),
  requestStrictObject({
    action: z.enum(["create", "upsert", "remove"]),
    customAlias: z.literal(true),
    key: requestIdSchema,
    newKey: requestIdSchema.optional(),
    value: requestLongTextSchema.optional(),
    description: requestLongTextSchema.optional(),
    presets: requestStringListSchema.optional()
  })
]);
export const codeResourceImportsUpdateRequestBodySchema = requestStrictObject({
  ontologyId: requestIdSchema.optional(),
  changes: z.array(codeResourceImportChangeSchema).max(10_000).optional(),
  expectedModifiedAt: requestIsoTimestampSchema.optional(),
  expectedModelImportsModifiedAt: requestIsoTimestampSchema.optional(),
  actor: requestIdSchema.optional()
});

export const codeBuildCreateRequestBodySchema = requestStrictObject({ actor: requestIdSchema.optional() });
export const codeBuildExecuteRequestBodySchema = requestStrictObject({
  entrypoint: requestRequiredTextSchema.optional(),
  functionName: requestIdSchema.optional(),
  input: z.json().optional(),
  arguments: z.array(z.json()).max(10_000).optional(),
  timeoutMs: requestPositiveIntegerSchema.optional(),
  streaming: z.boolean().optional()
});
export const codeChecksRunRequestBodySchema = requestStrictObject({
  actor: requestIdSchema.optional(),
  testPath: requestRequiredTextSchema.optional(),
  testName: requestTextSchema.optional()
});

const codeDebugBreakpointSchema = requestStrictObject({
  path: requestRequiredTextSchema,
  line: requestPositiveIntegerSchema
});
export const codeDebugStartRequestBodySchema = z.union([
  requestStrictObject({
    mode: z.literal("test").optional(),
    testPath: requestRequiredTextSchema,
    testName: requestTextSchema.optional(),
    breakpoints: z.array(codeDebugBreakpointSchema).max(10_000)
  }),
  requestStrictObject({
    mode: z.literal("function"),
    entrypoint: requestRequiredTextSchema.optional(),
    functionName: requestIdSchema.optional(),
    input: z.json().optional(),
    breakpoints: z.array(codeDebugBreakpointSchema).max(10_000)
  })
]);
export const codeDebugCommandRequestBodySchema = requestStrictObject({
  command: z.enum(["resume", "stepOver", "stepInto", "stepOut", "stop", "removeBreakpoints"])
});
export const codeDebugEvaluateRequestBodySchema = requestStrictObject({
  expression: requestRequiredTextSchema,
  frameId: requestIdSchema.optional()
});

const codeProposalCommonShape = {
  actor: requestIdSchema.optional()
};
export const codeProposalCreateRequestBodySchema = requestStrictObject({
  title: requestTextSchema.optional(),
  description: requestLongTextSchema.optional(),
  sourceBranch: requestIdSchema.optional(),
  targetBranch: requestIdSchema.optional(),
  ...codeProposalCommonShape,
  projectContext: codeProjectContextSchema.optional()
});
export const codeProposalCommentRequestBodySchema = requestStrictObject({
  body: requestLongTextSchema.optional(),
  path: requestRequiredTextSchema.optional(),
  line: requestPositiveIntegerSchema.optional(),
  side: requestIdSchema.optional(),
  ...codeProposalCommonShape
});
export const codeProposalReviewRequestBodySchema = requestStrictObject({
  state: requestIdSchema.optional(),
  body: requestLongTextSchema.optional(),
  actorGroups: requestStringListSchema.optional(),
  ...codeProposalCommonShape
});
export const codeProposalMergeRequestBodySchema = requestStrictObject({
  mode: requestIdSchema.optional(),
  message: requestLongTextSchema.optional(),
  ...codeProposalCommonShape
});
