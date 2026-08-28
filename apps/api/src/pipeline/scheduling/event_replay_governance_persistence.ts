import type { PipelineEventReplaySourceGovernanceStatus } from "#shared/pipeline";
import type {
  PipelineEventReplayGovernanceAlertEvent,
  PipelineEventReplayGovernanceSchedulerRunEvidence
} from "./event_replay_governance_scheduler.js";

export interface PipelineEventReplayGovernanceStatusRecord {
  projectId: string;
  resourceId: string;
  outputId: string;
  status: PipelineEventReplaySourceGovernanceStatus;
}

export interface PipelineEventReplayGovernanceResourceSweepRecord {
  runId: string;
  projectId: string;
  resourceId: string;
  scanStatus: "completed" | "failed";
  alerts: PipelineEventReplayGovernanceAlertEvent[];
  statuses: PipelineEventReplayGovernanceStatusRecord[];
}

export interface PipelineEventReplayGovernancePersistence {
  beginSweep(runId: string, startedAt: string): Promise<void>;
  loadStatuses(records: PipelineEventReplayGovernanceStatusRecord[]): Promise<PipelineEventReplayGovernanceStatusRecord[]>;
  stageResourceSweep(record: PipelineEventReplayGovernanceResourceSweepRecord): Promise<void>;
  completeSweep(run: PipelineEventReplayGovernanceSchedulerRunEvidence): Promise<void>;
  abortSweep(runId: string): Promise<void>;
  listAlerts(limit?: number): Promise<PipelineEventReplayGovernanceAlertEvent[]>;
  listRuns(limit?: number): Promise<PipelineEventReplayGovernanceSchedulerRunEvidence[]>;
}
