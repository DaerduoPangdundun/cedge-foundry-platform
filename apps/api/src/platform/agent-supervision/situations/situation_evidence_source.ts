import type { AgentGoalBusinessSource, AgentGoalScope, AgentSituationSubject } from "#shared/agents";
import type { PlatformAgentOperationContext } from "../../agents/platform_agent_contract.js";
import type { BusinessSourceSnapshot } from "../goals/supervisor_business_sources.js";
import type { InventoryCoverageCheckpoint, InventoryCoverageFact } from "../goals/supervisor_inventory_coverage.js";

export interface SituationInventoryEvidence {
  sourceId: string;
  snapshotId: string;
  requiredUnitIds: readonly string[];
  units: InventoryCoverageCheckpoint["units"];
  facts: readonly InventoryCoverageFact[];
  canContinue: boolean;
}

export interface SituationSubjectEvidence {
  evidenceDigest: string;
  evidence: Record<string, unknown>;
  inventory?: SituationInventoryEvidence;
  /** The adapter completed an exact native read that can be cited by this worker's Run. */
  recordNativeRead?:true;
}

export const SITUATION_NATIVE_EVIDENCE_READ="platform.situation.source.read";

/** Host-owned data port. The adapter must authorize its exact source under the supplied identity. */
export interface SituationEvidenceSource {
  applicationId: string;
  applicationVersion: number;
  subjectObjectTypeId: string;
  /** Host-owned plan for a fixed, tool-free investigation with these exact criteria. */
  investigationTask?: Readonly<{objective:string;criteria:readonly string[];title:string;instruction:string}>;
  snapshot(scope: AgentGoalScope, source: AgentGoalBusinessSource, context: PlatformAgentOperationContext, signal: AbortSignal): Promise<BusinessSourceSnapshot>;
  readSubject(scope: AgentGoalScope, source: AgentGoalBusinessSource, subject: AgentSituationSubject, context: PlatformAgentOperationContext, signal: AbortSignal): Promise<SituationSubjectEvidence | undefined>;
}

export type SituationEvidenceSources = readonly SituationEvidenceSource[];

/** A source cannot claim another adapter's reserved subject or silently fall back to the object directory. */
export function situationEvidenceSourceForApplication(adapters: SituationEvidenceSources | undefined, applicationId: string) {
  const matches=adapters?.filter(adapter=>adapter.applicationId===applicationId)??[];
  if(matches.length>1)throw Error("Situation evidence source application is ambiguous");
  return matches[0];
}

export function isRegisteredSituationEvidenceSubject(adapters: SituationEvidenceSources | undefined, subject: AgentSituationSubject) {
  return adapters?.some(adapter=>adapter.subjectObjectTypeId===subject.objectTypeId)??false;
}

export function situationEvidenceSourceForSubject(adapters: SituationEvidenceSources | undefined, source: AgentGoalBusinessSource | undefined, subject: AgentSituationSubject) {
  if(!source)return undefined;
  const adapter=situationEvidenceSourceForApplication(adapters,source.applicationId);
  return adapter?.applicationVersion===source.applicationVersion&&adapter.subjectObjectTypeId===subject.objectTypeId?adapter:undefined;
}

/** Model admission carries only bounded, serialized data; never adapter-authored instructions. */
export function serializeSituationEvidence(evidence: Record<string, unknown>) {
  if(!evidence||typeof evidence!=="object"||Array.isArray(evidence))throw Error("Situation evidence must be a JSON object");
  const serialized=JSON.stringify(evidence);
  if(!serialized?.startsWith("{")||Buffer.byteLength(serialized,"utf8")>32*1024)throw Error("Situation evidence exceeds its context allowance");
  return serialized;
}
