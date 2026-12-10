import type {AgentGoalBudget,AgentSituationResponse} from "#shared/agents";
import type {ActionResponsePin,PreparedActionResponse} from "../../../actions/proposals/action_response_preparation_contract.js";
import type {ActionEvidenceOriginReference} from "../../../actions/authority/action_evidence_origin.js";
import type {ModelAuthorityCredentialSnapshot} from "../../identity/credentials/platform_model_authority_credential.js";
import type {ActionResponseExecutionReceipt} from "../../../actions/proposals/action_response_preparation_contract.js";
import type {SituationVerificationHistory} from "./situation_verification_contracts.js";

export interface SituationResponsePlan {
  id:string;requestDigest:string;action:ActionResponsePin;specialistIds:string[];
  proposalBudget:AgentGoalBudget;verification:{specialistId:string;criteria:string[];budget:AgentGoalBudget};
  analysis?:import("./situation_impact_contracts.js").SituationImpactOption;
}
export interface SituationResponseState extends AgentSituationResponse {
  requestDigest:string;attempts:number;leaseToken?:string;leaseUntil?:string;nextAttemptAt?:string;
  prepared?:PreparedActionResponse;origin?:ActionEvidenceOriginReference;createAttempted?:boolean;settled?:boolean;
  stopCredential?:ModelAuthorityCredentialSnapshot;
  failures?:number;
  executionReceipt?:ActionResponseExecutionReceipt;
  verificationHistory?:SituationVerificationHistory[];
}
