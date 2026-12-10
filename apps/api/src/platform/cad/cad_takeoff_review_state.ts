import {z} from "zod";
import type {PlatformAgentOperationContext} from "../agents/platform_agent_contract.js";
import type {CadJobCheckpoint} from "./cad_job_model.js";

const id=z.string().trim().min(1).max(200);
export const cadTakeoffReviewProfileSchema=z.strictObject({agentId:id,resourceId:id});
export type CadTakeoffReviewProfile=z.infer<typeof cadTakeoffReviewProfileSchema>;
export const cadTakeoffReviewStateSchema=z.strictObject({
  profile:cadTakeoffReviewProfileSchema,
  deadline:z.iso.datetime(), nextCheckAt:z.iso.datetime(),
  monitorId:id.optional(), goalId:z.string().regex(/^[0-9a-f]{64}$/u).optional(),
}).refine(value=>!value.goalId||!!value.monitorId);
export type CadTakeoffReviewState=z.infer<typeof cadTakeoffReviewStateSchema>;
export const CAD_TAKEOFF_REVIEW_WINDOW_MS=300_000;
export const CAD_TAKEOFF_REVIEW_POLL_MS=5_000;

export type CadTakeoffReviewDecision={state:"pending"|"reviewed"|"unavailable";monitorId?:string;goalId?:string};
export interface CadTakeoffReviewPort {
  profile(scope:Pick<CadJobCheckpoint,"organizationId"|"spaceId"|"projectId">):CadTakeoffReviewProfile|undefined;
  advance(job:CadJobCheckpoint,review:CadTakeoffReviewState,authority:PlatformAgentOperationContext):Promise<CadTakeoffReviewDecision>;
  stop(job:CadJobCheckpoint,review:CadTakeoffReviewState):Promise<void>;
}
