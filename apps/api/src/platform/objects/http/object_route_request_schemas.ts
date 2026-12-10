import {z} from "zod";
import {validatePlatformObjectFilterExpression, validatePlatformObjectPropertyFilters} from "#shared/objects";
import {readObjectAggregationRequestBody, readMapChoroplethRequestBody} from "./route_model.js";

const text = z.string().nullish();
const scope = {projectId: text, resourceId: text, resourceType: text, scope: z.union([z.enum(["all", "global", "project"]), z.literal("")]).nullish()};
function isRecord(value: unknown): value is Record<string, unknown> {return value !== null && typeof value === "object" && !Array.isArray(value);}
const filter = z.custom(value => !validatePlatformObjectFilterExpression(value), "Invalid object filter expression").optional();
const filters = z.custom(value => value === undefined || isRecord(value)
  && !validatePlatformObjectPropertyFilters(value), "Invalid object property filters").optional();
function validPureDomain(work: () => unknown) {try {work(); return true;} catch {return false;}}
const metric = z.custom(value => validPureDomain(() => readObjectAggregationRequestBody(JSON.stringify({objectTypeId: "schema-type", metric: value}))), "Invalid aggregation metric");
const group = z.custom(value => validPureDomain(() => readObjectAggregationRequestBody(JSON.stringify({objectTypeId: "schema-type", metric: {operation: "count"}, groupBy: value}))), "Invalid aggregation group");
const choroplethValue = z.custom(value => validPureDomain(() => readMapChoroplethRequestBody(JSON.stringify({factObjectTypeId: "schema-fact", regionObjectTypeId: "schema-region",
  regionPropertyId: "region", regionIdentityPropertyId: "id", regionShapeBindingId: "shape", value}))), "Invalid Choropleth value");
/** Arbitrary filter/calculation trees are accepted only through the existing pure, bounded domain validators. */
export const objectQueryBodySchema = z.object({...scope, objectTypeId: text, query: text, filters, filterExpression: filter,
  limit: z.number().int().positive().nullish(), cursor: z.string().trim().max(2048).nullish(), objectIdsLimit: z.number().int().positive().nullish(),
  objectIdsCursor: z.string().trim().max(2048).nullish(), timeSeriesBuckets: z.union([z.number().int().positive(), z.string()]).nullish()}).strict();
export const objectAggregationBodySchema = z.object({...scope, objectTypeId: z.string(), query: text, groupBy: group.optional(), segmentBy: group.optional(),
  metric, filterExpression: filter, limit: z.number().int().min(0).max(10_000).nullish()}).strict();
export const objectChoroplethBodySchema = z.object({...scope, factObjectTypeId: z.string(), factFilterExpression: filter, regionPropertyId: z.string(),
  regionObjectTypeId: z.string(), regionIdentityPropertyId: z.string(), regionShapeBindingId: z.string(), value: choroplethValue, limit: z.number().int().positive().nullish()}).strict();
export const saveObjectSetBodySchema = z.object({...scope, objectSetId: text, name: text, description: text, owner: text, securityPolicyId: text,
  requireNonEmpty: z.boolean().optional(), query: objectQueryBodySchema, derivation: z.object({kind: z.literal("link_targets"), sourceObjectSetId: z.string(),
    targetObjectTypeId: z.string(), linkTypeIds: z.array(z.string()).min(1).max(20), direction: z.literal("outgoing").optional()}).strict().optional()}).strict();
export const deleteObjectSetBodySchema = z.object({expectedMembershipVersion: z.string(), requireEmpty: z.boolean().optional()}).strict();
export const objectSetPolicyBodySchema = z.object({policyId: z.string(), expectedUpdatedAt: z.string().nullable(), label: text, description: text,
  status: z.enum(["draft", "active", "retired"]).optional(), public: z.boolean().optional(), modes: z.array(z.enum(["read", "write", "use"])).optional(),
  groupIds: z.array(z.string()).optional(), permissions: z.array(z.string()).optional(), roles: z.array(z.string()).optional(), actor: text}).strict();
export const objectSecurityExplainBodySchema = z.object({objectTypeId: z.string().optional(), objectId: z.string().optional(), principalId: text}).strict();
export const objectTileProviderBodySchema = z.object({query: objectQueryBodySchema.optional(), bindingIds: z.array(z.string()).optional()}).strict();
export const objectApprovalDecisionBodySchema = z.object({expectedUpdatedAt: text}).strict();
export const objectMaterializationBodySchema = z.object({approvalId: z.string().optional()}).strict();
export const objectMaterializationCancelBodySchema = z.object({reason: z.string().optional()}).strict();
