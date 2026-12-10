import type {AgentGoal,AgentGoalAssignment,PlatformAgentRuntimeBudget} from "#shared/agents";

export type AssignmentExecutionDeadline=NonNullable<AgentGoalAssignment["executionDeadline"]>;
export function goalExecutionDeadline(goal:Pick<AgentGoal,"createdAt"|"budget">):AssignmentExecutionDeadline{
  const duration=goal.budget.maxDurationMs;
  return {version:1,notAfter:duration===undefined?null:new Date(Date.parse(goal.createdAt)+duration).toISOString()};
}
export function validExecutionDeadline(value:unknown):value is AssignmentExecutionDeadline{
  if(!value||typeof value!=="object"||Array.isArray(value))return false;
  const v=value as Partial<AssignmentExecutionDeadline>;
  return Object.keys(v).length===2&&v.version===1&&(v.notAfter===null||typeof v.notAfter==="string"&&Number.isFinite(Date.parse(v.notAfter))&&new Date(v.notAfter).toISOString()===v.notAfter);
}
export const sameExecutionDeadline=(one:AgentGoalAssignment["executionDeadline"],two:AgentGoalAssignment["executionDeadline"])=>one===undefined?two===undefined:two!==undefined&&one.version===two.version&&one.notAfter===two.notAfter;
export const assignmentDeadlineExpired=(assignment:AgentGoalAssignment,now=Date.now())=>!validExecutionDeadline(assignment.executionDeadline)||assignment.executionDeadline.notAfter!==null&&now>=Date.parse(assignment.executionDeadline.notAfter);
/** Copy the original duration into the immutable Job request, independent of queue delay. */
export function assignmentDuration(goal:Pick<AgentGoal,"createdAt">,assignment:AgentGoalAssignment):number|undefined{
  if(!validExecutionDeadline(assignment.executionDeadline))return undefined;
  return assignment.executionDeadline.notAfter===null?undefined:Date.parse(assignment.executionDeadline.notAfter)-Date.parse(goal.createdAt);
}
export function deadlineBudgetMatches(goal:Pick<AgentGoal,"createdAt">,assignment:AgentGoalAssignment,budget:PlatformAgentRuntimeBudget|undefined):boolean{
  return assignment.executionDeadline===undefined||budget?.maxWallClockMs===assignmentDuration(goal,assignment);
}
