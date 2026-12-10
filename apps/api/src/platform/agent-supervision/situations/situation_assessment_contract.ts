import { z } from "zod";
import { situationSeveritySchema } from "./situation_policy.js";

export const situationAssessmentDecisionSchema=z.strictObject({decision:z.enum(["ignore","needs_information","needs_human","investigate"]),
  ruleId:z.string().trim().min(1).max(200),severity:situationSeveritySchema,reason:z.string().trim().min(1).max(2000),
  question:z.string().trim().min(1).max(4000).optional(),evidence:z.array(z.string().min(1).max(512)).min(1).max(16)});
export const situationAssessmentDispositions=["investigation_queued","notify","ignored","stale","canceled","unavailable","capacity"] as const;
