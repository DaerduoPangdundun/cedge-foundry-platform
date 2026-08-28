import type {
  ActionNotificationInboxRecord,
  WriteExecutionOutboxRecord
} from "#shared/actions";
import type { PlatformPrincipal } from "#shared/identity";

export function actionNotificationInbox(
  outboxes: readonly WriteExecutionOutboxRecord[],
  principal: PlatformPrincipal,
  limit: number
): ActionNotificationInboxRecord[] {
  const principalId = principal.id?.trim();
  if (!principalId) return [];
  const groups = new Set((principal.groups ?? []).map(normalizeId).filter(Boolean));
  return outboxes.flatMap((outbox) =>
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
  ).sort((left, right) =>
    right.deliveredAt.localeCompare(left.deliveredAt)
    || right.notificationId.localeCompare(left.notificationId)
  ).slice(0, Math.max(1, Math.min(100, Math.floor(limit))));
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
