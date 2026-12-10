import type {AgentGoalState} from "./supervisor_repository.js";
import type {AgentSupervisionOptions} from "./supervisor_contracts.js";
import type {PlatformAgentOperationContext} from "../../agents/platform_agent_contract.js";
import {impactReports,impactSnapshotReadable} from "./supervisor_impact_evidence.js";
import {agentPublicationDigest as digest} from "../../agents/platform_agent_contract.js";

/** Every retained model-visible report must still be readable under this reader's current transport. */
export async function situationImpactDataReadable(state:AgentGoalState,options:AgentSupervisionOptions,context:PlatformAgentOperationContext){
  const reports=impactReports(state),selection=state.authority.responsePreparation?.analysis;
  const values=[...reports.map(r=>({analysis:r.impactAnalysis!,evidence:r.impactEvidence!})),...(selection?[selection]:[])];
  if(!values.length)return true;
  if(!options.situationImpactReader||!context.objectAccess?.principal?.id)return false;
  const cache=new Map<string,Awaited<ReturnType<NonNullable<AgentSupervisionOptions["situationImpactReader"]>["snapshot"]>>>();
  try{for(const value of values){const key=digest({subject:value.analysis.subject,paths:value.analysis.affected.map(row=>row.path)});
    let current=cache.get(key);if(!current){current=await options.situationImpactReader.snapshot({...state.goal,actor:context.objectAccess.principal.id},value.analysis,context.objectAccess);cache.set(key,current);}
    if(!impactSnapshotReadable(value.evidence.snapshot,current)||!await options.situationImpactReader.readable({...state.goal,actor:context.objectAccess.principal.id},value.evidence.readAccess,context.objectAccess))return false;
  }return true;}catch{return false;}
}
