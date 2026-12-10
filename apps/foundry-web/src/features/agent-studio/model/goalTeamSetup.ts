import type {AgentGoalBudget,AgentGoalSpecialist,AgentGoalSpecialistCandidate} from "#shared/agents";

export type GoalCreateConfiguration={budget?:Partial<AgentGoalBudget>;specialists?:AgentGoalSpecialist[];reportProtocol?:"business_work_report_v1"};
export type GoalTeamMemberDraft={id:string;candidate:AgentGoalSpecialistCandidate;description:string;capabilities:string;toolNames:string[];calls:string;tokens:string};
export type GoalTeamBudgetDraft={calls:string;tokens:string;workers:string;minutes:string};
export const initialGoalTeamBudget:GoalTeamBudgetDraft={calls:"80",tokens:"300000",workers:"3",minutes:"30"};
const integer=(value:string,min:number,max:number)=>value.trim()!==""&&Number.isSafeInteger(Number(value))&&Number(value)>=min&&Number(value)<=max;
const identifier=(value:string)=>!!value&&value.trim()===value&&value.length<=200&&!value.includes("\0");

/** UI drafts carry only server-inspected publication pins; the native admission revalidates every manifest. */
export function goalTeamConfiguration(members:GoalTeamMemberDraft[],budget:GoalTeamBudgetDraft):GoalCreateConfiguration|null{
  if(!members.length||members.length>8||new Set(members.map(value=>value.id)).size!==members.length||new Set(members.map(value=>value.candidate.agentId)).size!==members.length
    ||!integer(budget.calls,3,1000)||!integer(budget.tokens,3000,10000000)||!integer(budget.workers,1,8)
    ||budget.minutes.trim()!==""&&(!Number.isFinite(Number(budget.minutes))||Number(budget.minutes)<1/60||Number(budget.minutes)>1440||!Number.isSafeInteger(Number(budget.minutes)*60000)))return null;
  const specialists:AgentGoalSpecialist[]=[];
  for(const member of members){
    const candidate=member.candidate,capabilities=member.capabilities.split(/[,，;；\n]/u).map(value=>value.trim()).filter(Boolean);
    const description=member.description.trim();
    if(!candidate.compatible||!identifier(member.id)||!/^[a-zA-Z0-9_-]+$/u.test(member.id)||!identifier(candidate.agentId)||!identifier(candidate.resourceId)
      ||!Number.isSafeInteger(candidate.publication.version)||candidate.publication.version<1||!/^[a-f0-9]{64}$/u.test(candidate.publication.digest)
      ||!description||description.length>2000||!capabilities.length||capabilities.length>8||new Set(capabilities).size!==capabilities.length||capabilities.some(value=>!identifier(value))
      ||member.toolNames.length>64||new Set(member.toolNames).size!==member.toolNames.length||member.toolNames.some(value=>!identifier(value)||!candidate.allowedToolNames.includes(value))
      ||(member.calls.trim()!==""||member.tokens.trim()!=="")&&(!integer(member.calls,1,1000)||!integer(member.tokens,1000,10000000)))return null;
    specialists.push({id:member.id,agentId:candidate.agentId,resourceId:candidate.resourceId,publication:structuredClone(candidate.publication),capabilities,description,toolNames:[...member.toolNames],
      ...(member.calls.trim()!==""?{budget:{maxProviderCalls:Number(member.calls),maxTotalTokens:Number(member.tokens)}}:{})});
  }
  return {reportProtocol:"business_work_report_v1",specialists,budget:{maxProviderCalls:Number(budget.calls),maxTotalTokens:Number(budget.tokens),maxWorkers:Number(budget.workers),
    ...(budget.minutes.trim()!==""?{maxDurationMs:Number(budget.minutes)*60000}:{})}};
}
