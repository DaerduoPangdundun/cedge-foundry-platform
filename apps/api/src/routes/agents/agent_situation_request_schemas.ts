import { z } from "zod";
import { goalBudgetSchema, goalBusinessSourceSchema, goalSpecialistSchema } from "./agent_goal_request_schemas.js";
import { situationPolicyInputSchema } from "../../platform/agent-supervision/platform_agent_supervision.js";

const expectedRevision = z.number().int().positive();
export const situationPolicySchema=situationPolicyInputSchema.extend({expectedRevision});
export const situationCreateSchema = z.object({
  name: z.string().trim().min(1).max(200), objective: z.string().trim().min(1).max(20000),
  clientRequestId: z.string().trim().min(1).max(200), source: goalBusinessSourceSchema,
  specialists: z.array(goalSpecialistSchema).max(8).optional(), investigationBudget: goalBudgetSchema.optional(),
  investigationCriteria: z.array(z.string().trim().min(1).max(2000)).min(1).max(16).optional(),
  maxCases: z.number().int().min(1).max(100000).optional(), maxEvidencePerCase: z.number().int().min(10).max(100000).optional()
}).strict();
export const situationMonitorCommandSchema = z.object({
  command: z.enum(["pause", "resume", "stop", "reauthorize"]), expectedRevision,
  reason: z.string().trim().max(2000).optional()
}).strict();
export const situationCaseCommandSchema = z.object({
  command: z.enum(["stop", "dismiss", "reopen"]), expectedRevision, reason: z.string().trim().min(1).max(2000)
}).strict();
export const situationInvestigationSchema=z.object({requestId:z.string().trim().min(1).max(200),expectedRevision,question:z.string().trim().max(4000).optional(),analysis:z.strictObject({specialistId:z.string().trim().min(1).max(200)}).optional()}).strict();
export const situationPageSchema = z.object({ limit: z.coerce.number().int().min(1).max(100).optional(), after: z.string().max(2048).optional() }).strict();
export const situationHistorySchema = z.object({ limit: z.coerce.number().int().min(1).max(100).optional(), after: z.coerce.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional() }).strict();

