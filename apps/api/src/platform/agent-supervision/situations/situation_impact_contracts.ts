import type {AgentGoalScope,AgentSituationImpactAnalysis,AgentSituationImpactEvidence,AgentSituationImpactSnapshot,AgentSituationSubject} from "#shared/agents";
import type {PlatformObjectSetAccessRequest} from "#shared/objects";

export const IMPACT_READ_TOOLS=["platform.ontology.objects.get.v1","platform.ontology.objects.traverse.v1"] as const;
export const IMPACT_LIMITS={maxAffected:6,maxDepth:3,maxOptions:3} as const;
export interface SituationImpactPlan {specialistId:string;maxAffected:6;maxDepth:3;maxOptions:3}
/** Uses published native Ontology readers; no model, write, approval or execution capability. */
export interface SituationImpactReadPort {
  snapshot(scope:AgentGoalScope,analysis:AgentSituationImpactAnalysis,access:PlatformObjectSetAccessRequest):Promise<AgentSituationImpactSnapshot>;
  qualify(scope:AgentGoalScope,analysis:AgentSituationImpactAnalysis,access:PlatformObjectSetAccessRequest,receipts:Array<{name:string;resultId?:string;resultSha256?:string}>,snapshot:AgentSituationImpactSnapshot):Promise<Pick<AgentSituationImpactEvidence,"readReceipts"|"readAccess">>;
  readable(scope:AgentGoalScope,footprint:AgentSituationImpactEvidence["readAccess"],access:PlatformObjectSetAccessRequest):Promise<boolean>;
}
export interface SituationImpactOption {
  goalId:string;assignmentId:string;runId:string;optionId:string;reportDigest:string;
  analysis:AgentSituationImpactAnalysis;evidence:AgentSituationImpactEvidence;
}
export const impactObjectKey=(o:AgentSituationSubject)=>JSON.stringify([o.objectTypeId,o.objectId]);
export const impactLinkKey=(e:Pick<AgentSituationImpactSnapshot["links"][number],"source"|"linkTypeId"|"direction"|"target">)=>JSON.stringify([e.source.objectTypeId,e.source.objectId,e.linkTypeId,e.direction,e.target.objectTypeId,e.target.objectId]);
