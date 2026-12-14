import type {
  ActionNotificationInboxRecord,
  WriteExecutionOutboxRecord
} from "#shared/actions";
import type { PlatformPrincipal } from "#shared/identity";
import type { PlatformPersistenceRecordCursor } from "../../core/persistence/platform_persistence_primitives.js";

export interface ActionNotificationInboxPage {
  notifications: ActionNotificationInboxRecord[];
  nextCursor: PlatformPersistenceRecordCursor | null;
}

export function actionNotificationInbox(
  outboxes: readonly WriteExecutionOutboxRecord[],
  principal: PlatformPrincipal,
  limit: number
): ActionNotificationInboxRecord[] {
  return actionNotificationInboxPage(outboxes, principal, limit).notifications;
}

export function actionNotificationInboxPage(
  outboxes: readonly WriteExecutionOutboxRecord[],
  principal: PlatformPrincipal,
  limit: number,
  cursor?: PlatformPersistenceRecordCursor | null
): ActionNotificationInboxPage {
  const principalId = principal.id?.trim();
  if (!principalId) return { notifications: [], nextCursor: null };
  const groups = new Set((principal.groups ?? []).map(normalizeId).filter(Boolean));
  const matching = outboxes.flatMap((outbox) =>
    (outbox.sideEffectExecutions ?? []).flatMap((execution) => {
      if (!execution.ok || execution.effectKind !== "notify") return [];
      const delivery = notificationDelivery(execution.outputPreview);
      if (!delivery) return [];
      const directlyAddressed = delivery.recipientUserIds.some((id) => normalizeId(id) === normalizeId(principalId));
      const groupAddressed = delivery.recipientGroupIds.some((id) => groups.has(normalizeId(id)));
      if (!directlyAddressed && !groupAddressed) return [];
      return [{
        notificationId: delivery.notificationId,
        outboxId: outbox.outboxId,
        proposalId: outbox.proposalId,
        ...(outbox.actionTypeId ? { actionTypeId: outbox.actionTypeId } : {}),
        recipientUserIds: delivery.recipientUserIds,
        recipientGroupIds: delivery.recipientGroupIds,
        subject: delivery.subject,
        body: delivery.body,
        ...(delivery.link ? { link: delivery.link } : {}),
        ...(delivery.linkLabel ? { linkLabel: delivery.linkLabel } : {}),
        deliveredAt: delivery.deliveredAt
      }];
    })
  ).sort((left, right) => {
    // Keep ordering identical to the cursor comparison, including mixed-case effect IDs.
    if (left.deliveredAt !== right.deliveredAt) return left.deliveredAt > right.deliveredAt ? -1 : 1;
    if (left.notificationId === right.notificationId) return 0;
    return left.notificationId > right.notificationId ? -1 : 1;
  });
  const afterCursor = cursor
    ? matching.filter((record) => record.deliveredAt < cursor.updatedAt
      || (record.deliveredAt === cursor.updatedAt && record.notificationId < cursor.recordId))
    : matching;
  const bounded = Math.max(1, Math.min(100, Math.floor(Number.isFinite(limit) ? limit : 20)));
  const notifications = afterCursor.slice(0, bounded);
  const last = notifications.at(-1);
  return {
    notifications,
    nextCursor: last && afterCursor.length > notifications.length
      ? { updatedAt: last.deliveredAt, recordId: last.notificationId }
      : null
  };
}

function notificationDelivery(value: unknown): {
  notificationId: string;
  recipientUserIds: string[];
  recipientGroupIds: string[];
  subject: string;
  body: string;
  link?: string;
  linkLabel?: string;
  deliveredAt: string;
} | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  if (record.channel !== "platform_inbox") return null;
  const notificationId = stringValue(record.notificationId);
  const subject = stringValue(record.subject);
  const body = stringValue(record.body);
  const deliveredAt = stringValue(record.deliveredAt);
  if (!notificationId || !subject || !body || !deliveredAt) return null;
  return {
    notificationId,
    recipientUserIds: stringList(record.recipientUserIds),
    recipientGroupIds: stringList(record.recipientGroupIds),
    subject,
    body,
    ...(stringValue(record.link) ? { link: stringValue(record.link) } : {}),
    ...(stringValue(record.linkLabel) ? { linkLabel: stringValue(record.linkLabel) } : {}),
    deliveredAt
  };
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}

function stringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string" && Boolean(item.trim()))
    : [];
}

function normalizeId(value: string): string {
  return value.trim().toLowerCase();
}
