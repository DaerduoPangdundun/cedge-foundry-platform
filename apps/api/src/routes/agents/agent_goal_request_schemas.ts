import { z } from "zod";
import { agentRequestBodyScopeShape } from "./agent_request_schemas.js";

const objective = z.string().trim().min(1).max(20000);
const identifier = z.string().trim().min(1).max(200);
const criteria = z.array(z.string().trim().min(1).max(2000)).min(1).max(50).optional();
const expectedRevision = z.number().int().positive();
export const goalSpecialistSchema = z.object({
  id: identifier.regex(/^[a-zA-Z0-9_-]+$/), agentId: identifier, resourceId: identifier,
  publication: z.object({version: z.number().int().positive(), digest: z.string().regex(/^[a-f0-9]{64}$/)}).strict(),
  capabilities: z.array(identifier).min(1).max(8), description: z.string().trim().min(1).max(2000),
  toolNames: z.array(identifier).max(64),
  budget: z.object({maxProviderCalls: z.number().int().min(1).max(1000), maxTotalTokens: z.number().int().min(1000).max(10000000)}).strict().optional()
}).strict();
export const goalBudgetSchema = z.object({
  maxProviderCalls: z.number().int().min(3).max(1000).optional(),
  maxTotalTokens: z.number().int().min(3000).max(10000000).optional(),
  maxWorkers: z.number().int().min(1).max(8).optional(),
  maxEstimatedCostUsd: z.number().finite().positive().optional(),
  maxDurationMs: z.number().int().min(1000).max(86400000).optional()
}).strict();
export const goalCreateSchema = z.object({
  ...agentRequestBodyScopeShape, objective, criteria,
  conversationId: identifier, clientRequestId: identifier,
  sessionId: identifier.optional(), budget: goalBudgetSchema.optional(), specialists: z.array(goalSpecialistSchema).max(8).optional(),
  reportProtocol: z.literal("business_work_report_v1").optional()
}).strict();
export const goalInputSchema = z.object({ id: identifier, text: objective, ticketId: identifier.optional() }).strict();
export const goalCommandSchema = z.object({ command: z.enum(["pause", "resume", "stop"]), expectedRevision }).strict();
export const goalReviseSchema = z.object({ objective, expectedRevision, criteria, budget: goalBudgetSchema.optional() }).strict();
export const goalBusinessSourceSchema = z.object({ applicationId: identifier, applicationVersion: z.number().int().positive(), objectSetId: identifier,
  bindingId: identifier.optional(), intervalMs: z.number().int().min(15000).max(3600000).optional(),
  applicationResourceId: identifier.optional(), applicationResourceType: identifier.optional() }).strict()
  .refine(source=>(source.applicationResourceId===undefined)===(source.applicationResourceType===undefined),"Application resource identity requires both id and type");
export const goalPolicySchema = z.object({
  mode: z.enum(["off", "observe", "auto"]), expectedRevision,
  rules: z.array(z.object({
    id: z.string().trim().min(1).max(100),
    eventType: z.enum(["session.files.updated", "approval.completed", "business.situation.changed"]),
    effect: z.enum(["context", "followup"]), enabled: z.boolean(),
    source: goalBusinessSourceSchema.optional()
  }).strict().refine(rule => rule.eventType === "business.situation.changed" ? !!rule.source : !rule.source,
    "Only business situation rules require a published application source")).max(20)
}).strict();
