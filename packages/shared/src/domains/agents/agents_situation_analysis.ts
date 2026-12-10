import type {AgentSituationSubject} from "./agents_situations.js";

export interface AgentSituationImpactRequest {specialistId:string}
/** An explicit selection of data from a completed investigation; it confers no Action authority. */
export interface AgentSituationImpactSelection {goalId:string;assignmentId:string;runId:string;optionId:string}
export interface AgentSituationImpactAnalysis {
  version:1;subject:AgentSituationSubject;coverage:"bounded"|"partial";limitations:string[];
  observations:Array<{object:AgentSituationSubject;propertyId:string;value:string|number|boolean|null;evidence:string[]}>;
  affected:Array<{id:string;object:AgentSituationSubject;impact:string;severity:"low"|"medium"|"high"|"critical";
    certainty:"observed"|"predicted";path:Array<{linkTypeId:string;direction:"outgoing"|"incoming";target:AgentSituationSubject}>;evidence:string[]}>;
  options:Array<{id:string;title:string;affectedIds:string[];expectedEffect:string;preconditions:string[];tradeoffs:string[];evidence:string[]}>;
}
/** Host-only witness metadata, excluded from model packets and transport projections. */
export interface AgentSituationImpactSnapshot {
  objects:Array<{object:AgentSituationSubject;digest:string;valueDigest:string;propertyIds:string[]}>;
  links:Array<{source:AgentSituationSubject;linkTypeId:string;direction:"outgoing"|"incoming";target:AgentSituationSubject;present:boolean;digest:string;valueDigest:string}>;
}
export interface AgentSituationImpactEvidence {
  version:"situation_impact_evidence_v1";goalId:string;assignmentId:string;runId:string;generation:number;inputSeq:number;
  evidenceSeq:number;evidenceDigest:string;reportDigest:string;observedAt:string;snapshot:AgentSituationImpactSnapshot;
  readReceipts:Array<{name:string;resultId:string;sha256:string}>;
  executionAgent:{agentId:string;resourceId:string};
  readAccess:{objects:Array<{object:AgentSituationSubject;propertyIds:string[]}>;queries:Array<{source:AgentSituationSubject;linkTypeId:string;direction:"outgoing"|"incoming"}>};
}
