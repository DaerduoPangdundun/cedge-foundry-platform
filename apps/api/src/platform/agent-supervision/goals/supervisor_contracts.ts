import type { AgentGoalBudget, AgentGoalCommand, AgentGoalEventRule, AgentGoalResponse, AgentGoalScope, AgentGoalSpecialist, AgentGoalSpecialistCandidate, PlatformAgentJobRecord, PlatformAgentRunRequest } from "#shared/agents";
import type { PlatformAgentOperationContext, PlatformAgentProjectResourceFilters, PlatformAgentStudioServiceOptions } from "../../agents/platform_agent_contract.js";
import type { AgentSituationService } from "../situations/situation_service.js";
import type { AgentGoalState } from "./supervisor_repository.js";
import type { AgentGoalAssignment, PlatformAgentRunRecord } from "#shared/agents";

/** Composition-owned read/stop capability. It cannot launch or resume work. */
export interface SupervisorJobControl {
  read(state:AgentGoalState,assignment:AgentGoalAssignment):Promise<PlatformAgentJobRecord|null>;
  cancel(state:AgentGoalState,assignment:AgentGoalAssignment,job:PlatformAgentJobRecord):Promise<void>;
  run(state:AgentGoalState,assignment:AgentGoalAssignment,job:PlatformAgentJobRecord):Promise<PlatformAgentRunRecord|null>;
  /** Native composition-owned accounting; never accepted from model/public JSON. */
  modelUsage?(state:AgentGoalState,assignment:AgentGoalAssignment,job:PlatformAgentJobRecord):Promise<SupervisorModelUsage>;
}
export interface SupervisorModelUsage {version:"supervised_model_usage_v1";providerCalls:number;totalTokens:number;complete:boolean}

export interface AgentGoalRequest extends PlatformAgentRunRequest {
  objective: string;
  conversationId: string;
  clientRequestId: string;
  criteria?: string[];
  budget?: Partial<AgentGoalBudget>;
  specialists?: AgentGoalSpecialist[];
  reportProtocol?: "business_work_report_v1";
}

/** Server-owned exact Job references. This is never projected into an HTTP Goal response. */
export interface AgentSupervisionJobRef extends AgentGoalScope {
  resourceType: "runtime-agent";
  goalId: string;
  assignmentId: string;
  generation: number;
  jobId: string;
  role: "planner" | "worker" | "reviewer";
  /** Root supervisor scope when the execution target is a different published Agent. */
  goalScope?: AgentGoalScope;
}

export interface SupervisedAgentJobLane {
  runSupervisedJobs(jobs: readonly AgentSupervisionJobRef[], shouldContinue?: () => boolean): Promise<void>;
}

export type AgentSupervisionOptions = PlatformAgentStudioServiceOptions & {
  supervisionEnabled?: boolean;
  supervisionQuotas?: { tenant: number; project: number; model: number };
};

export interface AgentSupervisionService {
  /** Server-only Action provenance fence. It cannot approve, execute, launch or resume work. */
  actionEvidenceOrigin?:import("../../../actions/authority/action_evidence_origin.js").ActionEvidenceOriginAuthority;
  /** Persistent Monitor/Case control is independent of finite Goal execution. */
  situations?: AgentSituationService;
  inspectSpecialist(agentId: string, request: PlatformAgentProjectResourceFilters, child: { agentId: string; resourceId: string }): Promise<AgentGoalSpecialistCandidate>;
  create(agentId: string, request: AgentGoalRequest, context?: PlatformAgentOperationContext): Promise<AgentGoalResponse>;
  get(agentId: string, goalId: string, request: PlatformAgentProjectResourceFilters,context?:PlatformAgentOperationContext): Promise<AgentGoalResponse>;
  list(agentId: string, conversationId: string, request: PlatformAgentProjectResourceFilters,context?:PlatformAgentOperationContext): Promise<AgentGoalResponse[]>;
  input(agentId: string, goalId: string, request: PlatformAgentProjectResourceFilters, input: { id: string; text: string; ticketId?: string },context?:PlatformAgentOperationContext): Promise<AgentGoalResponse>;
  revise(agentId: string, goalId: string, request: PlatformAgentProjectResourceFilters, input: { objective: string; expectedRevision: number; criteria?: string[]; budget?: Partial<AgentGoalBudget> },context?:PlatformAgentOperationContext): Promise<AgentGoalResponse>;
  command(agentId: string, goalId: string, request: PlatformAgentProjectResourceFilters, command: AgentGoalCommand, expectedRevision: number,context?:PlatformAgentOperationContext): Promise<AgentGoalResponse>;
  /** Reconcile durable state and enqueue effects; never execute a model or drain Jobs. */
  advance(filters: PlatformAgentProjectResourceFilters): Promise<void>;
  pollBusinessSources(filters: PlatformAgentProjectResourceFilters, isCurrent?: () => boolean): Promise<void>;
  reconcileSituations?(filters: PlatformAgentProjectResourceFilters, isCurrent?: () => boolean): Promise<void>;
  pendingJobs(filters: PlatformAgentProjectResourceFilters): Promise<AgentSupervisionJobRef[]>;
  /** Scheduler metadata only; private prompts, reports, credentials and lineage are omitted. */
  peekJobRef?(ref:AgentSupervisionJobRef):Promise<Pick<PlatformAgentJobRecord,"jobId"|"jobType"|"status"|"organizationId"|"spaceId"|"projectId"|"resourceId"|"resourceType"|"agentId"|"request">|null>;
  validateJobRef(ref: AgentSupervisionJobRef): Promise<boolean>;
  validateJob(job: PlatformAgentJobRecord): Promise<boolean>;
  policy(agentId: string, goalId: string, request: PlatformAgentProjectResourceFilters, input: { mode: "off" | "observe" | "auto"; rules: AgentGoalEventRule[]; expectedRevision: number },context?:PlatformAgentOperationContext): Promise<AgentGoalResponse>;
  receive(scope: AgentGoalScope, event: { id: string; type: AgentGoalEventRule["eventType"]; text: string; sessionId?: string }): Promise<void>;
}
