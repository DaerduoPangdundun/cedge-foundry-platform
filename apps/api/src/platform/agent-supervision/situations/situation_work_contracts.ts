import type { AgentGoalBusinessSource, AgentSituationCaseBinding, AgentSituationSubject, AgentSituationPolicyRule } from "#shared/agents";
import type { ModelAuthorityCredentialSnapshot } from "../../identity/credentials/platform_model_authority_credential.js";
import type { AgentGoalState } from "../goals/supervisor_repository.js";
import type { PlatformAgentOperationContext } from "../../agents/platform_agent_contract.js";
import type {SituationResponsePlan} from "./situation_response_contracts.js";
import type {SituationVerificationPlan} from "./situation_verification_contracts.js";

/** Frozen authority from a current explicit request or a published policy; never from model/public JSON. */
export interface SituationInvestigationGrant {
  credential: ModelAuthorityCredentialSnapshot; allowedToolNames: string[];
  reportProtocol?: "business_work_report_v1";
  responsePreparation?:SituationResponsePlan;
  businessVerification?:SituationVerificationPlan;
  impactAnalysis?:import("./situation_impact_contracts.js").SituationImpactPlan;
}
export interface SituationPolicyGrant {
  version: number; policyDigest: string; grant: SituationInvestigationGrant;
}
export interface SituationInvestigationBasis { policyVersion: number; ruleId: string; assessmentId: string }
export type SituationGoalBinding = AgentSituationCaseBinding & {
  mandateId: string; evidenceSeq: number; evidenceDigest: string; requestDigest: string; mode: "read_only";
  policyVersion?: number;
}
export const situationBindingWorkId = (binding: SituationGoalBinding) => binding.kind === "assessment" ? binding.assessmentId : binding.kind==="verification"?binding.verificationId:binding.investigationId;
export type SituationWorkKind = "investigation" | "assessment" | "verification";
export interface SituationGoalContext {
  kind: "business_situation_evidence_reference"; subject: AgentSituationSubject; source: AgentGoalBusinessSource;
  evidenceSeq: number; evidenceDigest: string; observedAt: string;
  assessment?: {policyVersion: number; objective: string; sourceCoverage: string; rules: AgentSituationPolicyRule[]; responseContract: string};
  policyDecision?: SituationInvestigationBasis & {question: string};
  responsePreparation?:{id:string;action:Record<string,unknown>;specialistIds:string[];verificationCriteria:string[];selectedOption?:ReturnType<typeof import("./situation_impact_selection.js").selectedImpactContext>};
  businessVerification?:{responseId:string;specialistId:string;criteria:string[];execution:SituationVerificationPlan["execution"]};
  impactAnalysis?:import("./situation_impact_contracts.js").SituationImpactPlan;
}
export interface SituationExecutionGate {
  allowed(state: AgentGoalState, context?: PlatformAgentOperationContext): Promise<boolean>;
  readable(state: AgentGoalState, context?: PlatformAgentOperationContext): Promise<boolean>;
  currentSource?(state:AgentGoalState):Promise<{evidenceSeq:number;evidenceDigest:string}|undefined>;
}
export const denyUnwiredSituationGate: SituationExecutionGate = {
  allowed: async state => !state.authority.caseBinding,
  readable: async state => !state.authority.caseBinding
};
