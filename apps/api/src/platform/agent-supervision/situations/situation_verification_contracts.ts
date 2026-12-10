import type {AgentGoalBudget,AgentGoalUsage,AgentSituationVerification,AgentSituationResolution} from "#shared/agents";
import type {ActionResponseExecutionReceipt} from "../../../actions/proposals/action_response_preparation_contract.js";
import type {SituationInvestigationGrant} from "./situation_work_contracts.js";

export interface SituationVerificationPlan {
  responseId:string;responseRequestDigest:string;originalGoalId:string;specialistId:string;criteria:string[];cycle:number;
  execution:ActionResponseExecutionReceipt;reservedBudget:AgentGoalBudget;spent:Pick<AgentGoalUsage,"providerCalls"|"totalTokens"|"estimatedCostUsd"|"costKnown">;
  budget:AgentGoalBudget;deadline?:string;
}
export interface SituationVerificationState extends AgentSituationVerification {
  question:string;requestDigest:string;attempts:number;leaseToken?:string;leaseUntil?:string;nextAttemptAt?:string;
  grant:SituationInvestigationGrant;evidenceDigest:string;observedAt:string;
  completionFailures?:number;
}
export interface SituationVerificationHistory {id:string;goalId:string;cycle:number;evidenceSeq:number;usage:AgentGoalUsage;endedAt:string}
export interface SituationResolutionState extends AgentSituationResolution {
  assignmentId:string;reportDigest:string;evidenceDigest:string;receiptDigest:string;manifestDigest:string;
}
