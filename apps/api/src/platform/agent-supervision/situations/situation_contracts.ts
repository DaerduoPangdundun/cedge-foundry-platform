import type { AgentSituationCase, AgentSituationEvidence, AgentSituationMonitor, AgentSituationControl, AgentGoalScope, AgentSituationPolicy } from "#shared/agents";
import type { AgentGoalState } from "../goals/supervisor_repository.js";
import type { SituationInvestigationGrant } from "./situation_work_contracts.js";
import type {SituationResponseState} from "./situation_response_contracts.js";
import type {SituationVerificationState,SituationResolutionState} from "./situation_verification_contracts.js";

export interface SituationMonitorState {
  monitor: AgentSituationMonitor;
  authority: AgentGoalState["authority"];
  cursor: { next?: string; membershipVersion?: string; visited: string[]; pages: number;
    leaseToken?: string; leaseUntil?: string };
}
export interface SituationCaseState extends AgentSituationCase {
  /** No raw properties or historical titles are persisted in the supervision ledger. */
  digest: string;
  pendingFinalStatus?: "stopped" | "dismissed";
  response?:SituationResponseState;
  responseRequestIds?:string[];
  verification?:SituationVerificationState;
  resolution?:SituationResolutionState;
  investigation?: NonNullable<AgentSituationCase["investigation"]> & {
    question: string; requestDigest: string; attempts: number; leaseToken?: string; leaseUntil?: string; nextAttemptAt?: string;
    grant?: SituationInvestigationGrant; evidenceDigest?: string; observedAt?: string;
  };
  assessment?: NonNullable<AgentSituationCase["assessment"]> & {
    question: string; requestDigest: string; attempts: number; leaseToken?: string; leaseUntil?: string; nextAttemptAt?: string;
    grant: SituationInvestigationGrant; evidenceDigest: string; observedAt: string; policySnapshot: AgentSituationPolicy; eligibleRuleIds: string[];
    sourceCoverage: AgentSituationMonitor["coverage"];
  };
}
export interface SituationEvidenceState extends AgentSituationEvidence { monitorId: string; caseId: string; digest: string }
export interface SituationUnit {
  state: SituationMonitorState; cases: Map<string, SituationCaseState>; evidence: SituationEvidenceState[]; controls: AgentSituationControl[];
}
export type SituationListScope = Partial<AgentGoalScope> & Pick<AgentGoalScope, "organizationId" | "spaceId">;
export interface AgentSituationRepository {
  create(namespace: string, state: SituationMonitorState, requestId: string): Promise<SituationMonitorState>;
  read(namespace: string, scope: AgentGoalScope, monitorId: string): Promise<SituationMonitorState | null>;
  list(namespace: string, scope: SituationListScope, options?: { dueAt?: string; limit?: number; after?: string }): Promise<SituationMonitorState[]>;
  readCase(namespace: string, scope: AgentGoalScope, monitorId: string, caseId: string): Promise<SituationCaseState | null>;
  listCases(namespace: string, scope: AgentGoalScope, monitorId: string, options?: { limit?: number; after?: string }): Promise<SituationCaseState[]>;
  workingCases(namespace: string, scope: SituationListScope, limit?: number, dueAt?: string): Promise<SituationCaseState[]>;
  evidence(namespace: string, scope: AgentGoalScope, monitorId: string, caseId: string, after?: number, limit?: number): Promise<SituationEvidenceState[]>;
  controls(namespace: string, scope: AgentGoalScope, monitorId: string, caseId?: string, after?: number, limit?: number): Promise<AgentSituationControl[]>;
  /** Memory supports the domain proof; PostgreSQL requires the reviewed additive verification constraint. */
  supportsBusinessResolution?():Promise<boolean>;
  /** One monitor lock, exact case identities, immutable evidence and cursor updates in one transaction. */
  change<T>(namespace: string, scope: AgentGoalScope, monitorId: string, caseIds: string[], fn: (unit: SituationUnit) => T,
    options?: { expectedVersion?: number; renewCredential?: boolean; policyChange?: boolean }): Promise<T>;
}
