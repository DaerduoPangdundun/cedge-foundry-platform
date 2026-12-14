export type ActionSideEffectExecutionPhase = "pre_object_write" | "post_object_write";
export type ActionSideEffectExecutionStatus = "succeeded" | "failed";

export interface ActionSideEffectDispatchResult {
  ok: boolean;
  completedAt: string;
  dispatcherName: string;
  retryable: boolean;
  externalReviewRequired?: true;
  blockers: string[];
  warnings: string[];
  outputPreview?: unknown;
}

export interface ActionSideEffectExecutionRecord extends ActionSideEffectDispatchResult {
  effectId: string;
  effectKind: "webhook" | "notify" | "schedule";
  phase: ActionSideEffectExecutionPhase;
  /** Monotonic attempt number for this effect and phase within the immutable outbox. */
  attempt?: number;
  startedAt: string;
  status: ActionSideEffectExecutionStatus;
  failureVisibleToUser: boolean;
}

export interface ActionNotificationInboxRecord {
  notificationId: string;
  outboxId: string;
  proposalId: string;
  actionTypeId?: string;
  recipientUserIds: string[];
  recipientGroupIds: string[];
  subject: string;
  body: string;
  link?: string;
  linkLabel?: string;
  deliveredAt: string;
}

export interface ActionNotificationInboxResponse {
  ok: true;
  kind: "action_notification_inbox";
  generatedAt: string;
  notifications: ActionNotificationInboxRecord[];
  page: {
    limit: number;
    nextCursor: string | null;
  };
}
