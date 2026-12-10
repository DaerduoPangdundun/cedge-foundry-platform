import {encodePersistenceRecordCursor} from "../../core/persistence/platform_persistence_helpers.js";
import {createHash} from "node:crypto";
import type {ActionReminderDefinition} from "#shared/actions";
import type {PlatformActionReminderPersistence} from "../../core/persistence/platform_action_reminder_persistence.js";
import type {PlatformObjectService, PlatformObjectSetPrincipal} from "../../core/runtime/platform_runtime_services.js";

export interface ActionReminderRecord {
  reminderId: string;
  projectId: string;
  proposalId: string;
  dueAt: string;
  subject: string;
  body: string;
  recipientUserIds: string[];
  recipientGroupIds: string[];
  objectTypeId: string;
  objectId: string;
  currentPropertyId: string;
  relatedState?: ActionReminderDefinition["relatedState"];
}
type Scope = {organizationId: string; spaceId: string; projectId: string};

/** Durable scheduled inbox entries, displayed only while their current object condition holds. */
export class ActionReminderService {
  constructor(private readonly persistence: PlatformActionReminderPersistence, private readonly objects: Pick<PlatformObjectService, "get">,
    private readonly namespace: string, private readonly now = () => new Date().toISOString()) {}
  private key(scope: Scope) {
    if (!scope.organizationId || !scope.spaceId || !scope.projectId) throw new Error("Reminder requires tenant and project scope");
    return {namespace: this.namespace, area: "action-reminders", organizationId: scope.organizationId, spaceId: scope.spaceId, recordType: `project:${scope.projectId}`};
  }
  async schedule(scope: Scope, reminder: ActionReminderRecord) {
    if (reminder.projectId !== scope.projectId || !reminder.reminderId || !Number.isFinite(Date.parse(reminder.dueAt))) throw new Error("Invalid reminder identity or date");
    const key = {...this.key(scope), recordId: reminder.reminderId};
    if (!this.persistence.withAdvisoryLock) throw new Error("Reminders require durable locking");
    await this.persistence.withAdvisoryLock(`reminder:${scope.organizationId}:${scope.spaceId}:${scope.projectId}:${reminder.reminderId}`, async () => {
      if (await this.persistence.getReminder(key)) return;
      const now = this.now();
      await this.persistence.upsertReminder({...key, payload: reminder, createdAt: now, updatedAt: now});
    });
  }
  async list(scope: Scope, principal: PlatformObjectSetPrincipal, cursor?: string) {
    const rows = await this.persistence.listReminders<ActionReminderRecord>({...this.key(scope), limit: 50, ...(cursor ? {cursor} : {})});
    const items: ActionReminderRecord[] = [];
    for (const row of rows) {
      const item = row.payload;
      if (item.projectId !== scope.projectId || Date.parse(item.dueAt) > Date.parse(this.now())
        || (!item.recipientUserIds.includes(principal.id ?? "") && !item.recipientGroupIds.some(group => principal.groups?.includes(group)))) continue;
      const receiptKey = {...this.key(scope), recordType: `acknowledgment:${scope.projectId}`, recordId: this.receiptId(item.reminderId, principal.id ?? "")};
      if (await this.persistence.getReminder(receiptKey)) continue;
      const access = {...scope, principal, mode: "read" as const, scope: "project" as const};
      let record;
      try {record = await this.objects.get(item.objectTypeId, item.objectId, access, {scope: "project"});}
      catch (error) {if (this.denied(error)) continue; throw error;}
      if (!record || record.properties[item.currentPropertyId] !== item.dueAt) continue;
      if (item.relatedState) {
        const condition = item.relatedState, id = record.properties[condition.identityPropertyId];
        if (typeof id !== "string" || !id.trim()) continue;
        let related;
        try {related = await this.objects.get(condition.objectTypeId, id, {...access, projectId: condition.projectId}, {scope: "project"});}
        catch (error) {if (this.denied(error)) continue; throw error;}
        if (!related || !condition.allowedStates.includes(String(related.properties[condition.statePropertyId]))) continue;
      }
      items.push(item);
    }
    const last = rows.at(-1);
    return {items, page: {limit: 50, nextCursor: rows.length === 50 && last
      ? encodePersistenceRecordCursor(last) : null}};
  }
  async acknowledge(scope: Scope, principal: PlatformObjectSetPrincipal, reminderId: string) {
    if (!principal.id) throw new Error("Reminder acknowledgment requires a verified principal");
    const row = await this.persistence.getReminder<ActionReminderRecord>({...this.key(scope), recordId: reminderId});
    if (!row || row.payload.projectId !== scope.projectId || Date.parse(row.payload.dueAt) > Date.parse(this.now())
      || (!row.payload.recipientUserIds.includes(principal.id) && !row.payload.recipientGroupIds.some(group => principal.groups?.includes(group)))) throw Object.assign(new Error("Reminder not found"), {status: 404});
    const key = {...this.key(scope), recordType: `acknowledgment:${scope.projectId}`, recordId: this.receiptId(reminderId, principal.id)};
    if (!this.persistence.withAdvisoryLock) throw new Error("Reminders require durable locking");
    await this.persistence.withAdvisoryLock(`reminder-ack:${scope.organizationId}:${scope.spaceId}:${scope.projectId}:${key.recordId}`, async () => {
      if (await this.persistence.getReminder(key)) return;
      const now = this.now();
      await this.persistence.upsertReminder({...key, createdAt: now, updatedAt: now,
        payload: {reminderId, projectId: scope.projectId, acknowledgedBy: principal.id, acknowledgedAt: now}});
    });
    return {ok: true};
  }
  private receiptId(reminderId: string, userId: string) {return createHash("sha256").update(JSON.stringify([reminderId, userId])).digest("hex");}
  private denied(error: unknown) {return Boolean(error && typeof error === "object" && "status" in error && [403, 404].includes(Number(error.status)));}
}
