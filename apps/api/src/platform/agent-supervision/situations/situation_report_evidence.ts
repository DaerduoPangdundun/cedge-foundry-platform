import type {AgentGoalAssignment} from "#shared/agents";
import type {AgentGoalState} from "../goals/supervisor_repository.js";
import {PlatformAgentError} from "../../agents/platform_agent_contract.js";

/** A worker may rely on its admitted snapshot or a newer observation delivered to this exact turn. */
export function situationReportEvidenceBasis(goal:AgentGoalState,a:AgentGoalAssignment){
  const b=goal.authority.caseBinding;if(!b)throw new PlatformAgentError("Case report has no source binding",409);
  const inputs=goal.inputs.filter(input=>a.inputIds?.includes(input.id)&&input.seq<=a.inputSeq&&input.contextOnly
    &&input.caseObservation?.monitorId===b.monitorId&&input.caseObservation.caseId===b.caseId);
  const seq=inputs.reduce((value,input)=>Math.max(value,input.caseObservation!.evidenceSeq),b.evidenceSeq),input=inputs.find(value=>value.caseObservation!.evidenceSeq===seq);
  if(!input)return {evidenceSeq:b.evidenceSeq,evidenceDigest:b.evidenceDigest};
  try{const value=JSON.parse(input.text) as Record<string,unknown>;
    if(value.kind!=="business_situation_observation_reference"||value.monitorId!==b.monitorId||value.caseId!==b.caseId||value.evidenceSeq!==seq
      ||typeof value.evidenceDigest!=="string"||!/^[a-f0-9]{64}$/.test(value.evidenceDigest))throw Error();
    return {evidenceSeq:seq,evidenceDigest:value.evidenceDigest};
  }catch{throw new PlatformAgentError("Case observation differs from its delivered source receipt",409);}
}
