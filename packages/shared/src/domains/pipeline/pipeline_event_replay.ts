import type { ControlPanelApprovalRecord } from "../../control_panel.js";

export interface PipelineEventReplaySourceDeclaration {
  mode: "append_events" | "change_log";
  payloadMode: "full_object_state" | "domain_event";
  eventTimeColumnKey: string;
  completenessWatermarkColumnKey: string;
  objectIdentityColumnKeys: string[];
  sequenceColumnKey?: string;
  operationColumnKey?: string;
  allowedUse: "operational_replay" | "analytics_only" | "prohibited";
  sourceContract: {
    version: 1;
    licence: {
      policyId: string;
      grantId: string;
      validFrom: string;
      validityMode?: "fixed_term" | "perpetual";
      validUntil: string;
    };
    retention: {
      policyId: string;
      mode: "append_only" | "compacted_with_replay_guarantee";
      retentionStartColumnKey: string;
      minimumRetentionDays: number;
    };
  };
}

export interface PipelineEventReplaySourceRegistration {
  version: 1;
  projectId: string;
  resourceId: string;
  outputId: string;
  outputCreatedAt: string;
  declarationDigest: string;
  contractDigest: string;
  registeredAt: string;
  registeredBy: string;
  lifecycleAction?: PipelineEventReplaySourceLifecycleAction;
  lifecycleStatus?: "active" | "revoked";
  approvalId?: string;
  approvedAt?: string;
  approvedBy?: string;
  predecessorContractDigest?: string;
}

export type PipelineEventReplaySourceLifecycleAction = "onboard" | "renew" | "supersede" | "revoke";

export interface PipelineEventReplaySourceApprovalRequest {
  action: PipelineEventReplaySourceLifecycleAction;
  outputId: string;
  expectedOutputCreatedAt: string;
  declaration: PipelineEventReplaySourceDeclaration;
  requestedBy?: string;
}

export interface PipelineEventReplaySourceApprovalResponse {
  ok: true;
  kind: "pipeline_event_replay_source_approval";
  generatedAt: string;
  approval: ControlPanelApprovalRecord;
}

export type PipelineEventReplaySourceGovernanceStatus =
  | "active"
  | "expiring"
  | "expired"
  | "revoked"
  | "invalid";

export interface PipelineEventReplaySourceGovernanceItem {
  outputId: string;
  outputName: string;
  status: PipelineEventReplaySourceGovernanceStatus;
  severity: "info" | "warning" | "critical";
  evaluatedAt: string;
  licenceValidUntil: string;
  licenceValidityMode?: "fixed_term" | "perpetual";
  daysUntilExpiry?: number;
  approvalId?: string;
  approvalConsumption: "consumed" | "not_consumed" | "legacy" | "unavailable";
  blockers: string[];
}

export interface PipelineEventReplaySourceOnboardRequest {
  action?: PipelineEventReplaySourceLifecycleAction;
  approvalId?: string;
  outputId: string;
  expectedOutputCreatedAt: string;
  declaration: PipelineEventReplaySourceDeclaration;
  registeredBy?: string;
}
