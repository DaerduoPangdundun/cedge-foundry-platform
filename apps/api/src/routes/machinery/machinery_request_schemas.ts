import { z } from "zod";
import {
  requestFiniteNumberSchema,
  requestIdSchema,
  requestPositiveIntegerSchema,
  requestStrictObject,
  requestStringListSchema
} from "../../http/request_schema.js";

export const machineryProcessLogSetupRequestBodySchema = requestStrictObject({
  processObjectTypeId: requestIdSchema,
  statePropertyId: requestIdSchema,
  mode: z.enum(["managed", "custom"]),
  source: z.enum(["external_changelog", "object_edit_history"]),
  logObjectTypeId: requestIdSchema.optional(),
  sourceDatasetResourceId: requestIdSchema.optional(),
  changelogFields: requestStrictObject({
    processId: requestIdSchema,
    state: requestIdSchema,
    timestamp: requestIdSchema,
    isDeleted: requestIdSchema.optional()
  }).optional()
});

export const machineryRetainedHistoryRequestBodySchema = requestStrictObject({
  processObjectTypeId: requestIdSchema,
  statePropertyId: requestIdSchema
});

const machineryRuntimeRootInputsShape = {
  rootInputs: z.array(requestStrictObject({
    processObjectId: requestIdSchema,
    objectSetId: requestIdSchema
  })).min(1).max(10_000)
};
const machineryGraphSelectionSchema = requestStrictObject({
  kind: z.enum(["state", "transition", "container"]),
  id: requestIdSchema
});

export const machineryRuntimePreflightRequestBodySchema = requestStrictObject(machineryRuntimeRootInputsShape);
export const machineryRuntimeAnalysisRequestBodySchema = requestStrictObject({
  ...machineryRuntimeRootInputsShape,
  conformanceFiltering: z.boolean().optional()
});
export const machineryRuntimeExploreRequestBodySchema = requestStrictObject({
  ...machineryRuntimeRootInputsShape,
  focusedProcessObjectId: requestIdSchema,
  graphSelection: machineryGraphSelectionSchema.optional(),
  conformanceFiltering: z.boolean().optional(),
  durationBucketCount: requestPositiveIntegerSchema.optional()
});
export const machineryRuntimeProcessOutputRequestBodySchema = requestStrictObject({
  ...machineryRuntimeRootInputsShape,
  processObjectId: requestIdSchema,
  conformanceFiltering: z.boolean().optional(),
  includeDeviationsInOutput: z.boolean().optional(),
  nodeSelection: z.enum(["current", "ever"]).optional(),
  edgeSelection: z.enum(["last", "ever"]).optional(),
  graphSelection: machineryGraphSelectionSchema.optional(),
  focusedProcessObjectId: requestIdSchema.optional(),
  selectedPaths: z.array(requestStringListSchema).max(10_000).optional(),
  selectedDurationRanges: z.array(requestStrictObject({
    minInclusive: requestFiniteNumberSchema,
    maxExclusive: requestFiniteNumberSchema.optional()
  })).max(10_000).optional(),
  limit: requestPositiveIntegerSchema.optional(),
  cursor: requestIdSchema.optional()
});
export const machineryRuntimeMiningRequestBodySchema = requestStrictObject({
  mining: requestStrictObject({
    source: z.enum(["process", "log", "both"]),
    include: z.enum(["states", "transitions", "both"]),
    thresholdMode: z.literal("cumulative"),
    threshold: requestFiniteNumberSchema,
    excludedElementIds: requestStringListSchema
  }).optional()
});
