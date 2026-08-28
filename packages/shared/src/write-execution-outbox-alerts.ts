export interface WriteExecutionOutboxAlertRecord {
  alertId: string;
  outboxId: string;
  proposalId: string;
  severity: "critical";
  active: boolean;
  message: string;
  attempt: number;
  maxAttempts: number;
  firstOpenedAt: string;
  lastChangedAt: string;
  resolvedAt?: string;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  organizationId?: string;
  spaceId?: string;
}

export interface WriteExecutionOutboxAlertListResponse {
  ok: true;
  kind: "write_execution_outbox_alerts";
  generatedAt: string;
  alerts: WriteExecutionOutboxAlertRecord[];
}
