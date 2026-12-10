import {parseActionReminder, isCanonicalActionTimestamp} from "#shared/actions";
import type {ActionReminderService} from "../notifications/action_reminder_service.js";
import type {
  ActionEffectDefinition,
  ActionSideEffectDispatchResult,
  WriteProposalRecord
} from "#shared/actions";
import type { DataConnectionOperationRequest } from "#shared/data-connection";
import { failedDataConnectionWebhookRequiresReview } from "#shared/data-connection";
import type { DataConnectionService } from "../../data_connection/service_contract.js";
import type {
  PlatformLogicService,
  PlatformWriteExecutionOptions
} from "../../core/runtime/platform_runtime_services.js";
import type {
  PlatformActionSideEffectDispatchInput,
  PlatformActionSideEffectDispatcher
} from "../proposals/write_proposal_service.js";

export interface PlatformActionNotificationSender {
  name: string;
  send(
    input: PlatformActionSideEffectDispatchInput,
    options?: PlatformWriteExecutionOptions
  ): Promise<ActionSideEffectDispatchResult>;
}

export interface PlatformActionSideEffectFunctionResolver {
  resolve(
    functionId: string,
    input: PlatformActionSideEffectDispatchInput,
    options?: PlatformWriteExecutionOptions,
    version?: string
  ): Promise<Record<string, unknown>>;
}

export interface PlatformActionScheduleCatalogRecord {
  source: "foundry_schedule";
  scheduleRid: string;
  name?: string;
  description?: string;
  projectId: string;
  organizationId: string;
  spaceId: string;
  authorizedActorId: string;
  catalogRevision: string;
  scope: "project";
  parameters: Array<{
    id: string;
    required: boolean;
  }>;
}

export interface PlatformActionScheduleService {
  readonly providerKind: "foundry_schedule";
  list?(
    scope: {
      projectId: string;
      organizationId: string;
      spaceId: string;
      actor: string;
    }
  ): Promise<PlatformActionScheduleCatalogRecord[]>;
  get(
    scheduleRid: string,
    scope: {
      projectId: string;
      organizationId: string;
      spaceId: string;
      actor: string;
    }
  ): Promise<PlatformActionScheduleCatalogRecord | null>;
  trigger(
    request: {
      scheduleRid: string;
      parameters: Record<string, unknown>;
      idempotencyKey: string;
      projectId: string;
      organizationId: string;
      spaceId: string;
      actor: string;
    },
    options?: { signal?: AbortSignal }
  ): Promise<{
    scheduleRunRid: string;
    startedAt: string;
  }>;
}

export function createDataConnectionActionSideEffectDispatcher(options: {
  dataConnection: Pick<DataConnectionService, "runOperation">;
  notifications?: PlatformActionNotificationSender;
  functions?: PlatformActionSideEffectFunctionResolver;
  schedules?: PlatformActionScheduleService;
  now?: () => string;
}): PlatformActionSideEffectDispatcher {
  return {
    name: "platform-action-side-effects",
    dispatch: async (input, executionOptions) => {
      if (input.effect.kind === "schedule") {
        return dispatchSchedule(input, options.schedules, executionOptions, options.now);
      }
      if (input.effect.kind === "notify") {
        return options.notifications
          ? options.notifications.send(input, executionOptions)
          : failedDispatch(
              options.now,
              "platform-action-notifications-unconfigured",
              "No governed Foundry notification sender is configured."
            );
      }
      if (input.effect.kind !== "webhook" || !input.effect.webhook) {
        return failedDispatch(options.now, "platform-action-side-effects", "The Action effect is not a configured webhook.");
      }
      if (!options.dataConnection.runOperation) {
        return failedDispatch(options.now, "data-connection-webhook", "Data Connection webhook execution is unavailable.");
      }
      if (input.effect.webhook.inputFunctionId && (
        !input.effect.webhook.inputFunctionVersion?.trim()
        || typeof input.effect.webhook.inputFunctionExternalCalls !== "boolean"
      )) {
        return failedDispatch(
          options.now,
          "data-connection-webhook",
          "Webhook input Function requires an immutable version and explicit external-call capability declaration."
        );
      }
      let payload: Record<string, unknown>;
      try {
        payload = input.effect.webhook.inputFunctionId
          ? await resolveFunctionInput(
              input.effect.webhook.inputFunctionId,
              input,
              options.functions,
              executionOptions,
              input.effect.webhook.inputFunctionVersion
            )
          : resolveMappedWebhookInput(input.effect, input.proposal, options.now?.() ?? new Date().toISOString());
      } catch (error) {
        return failedDispatch(
          options.now,
          "data-connection-webhook",
          error instanceof Error ? error.message : String(error)
        );
      }
      const request: DataConnectionOperationRequest & {
        organizationId: string;
        spaceId: string;
        actor?: string;
        sourceAccessMode: "operate";
      } = {
        operationType: "test_webhook",
        targetId: input.effect.webhook.webhookId,
        payload,
        dryRun: false,
        idempotencyKey: `${input.outbox.outboxId}:${input.effect.id}`,
        ...(input.proposal.requestedBy ? {
          requestedBy: input.proposal.requestedBy,
          actor: input.proposal.requestedBy
        } : {}),
        ...(input.outbox.projectId ? { projectId: input.outbox.projectId } : {}),
        ...(input.outbox.resourceId ? { resourceId: input.outbox.resourceId } : {}),
        ...(input.outbox.resourceType ? { resourceType: input.outbox.resourceType } : {}),
        organizationId: requiredScope(input.outbox.organizationId, "organizationId"),
        spaceId: requiredScope(input.outbox.spaceId, "spaceId"),
        sourceAccessMode: "operate"
      };
      const response = await options.dataConnection.runOperation(request, {
        signal: executionOptions?.signal,
        authorizeWebhookDispatch: executionOptions?.authorizeMutation
      });
      const operation = response.operation;
      const deliveryOutcome = operation.webhookDispatch?.deliveryOutcome;
      const ok = response.ok && operation.status === "completed" && deliveryOutcome !== "unknown";
      const externalReviewRequired = !ok && failedDataConnectionWebhookRequiresReview(deliveryOutcome, operation.webhookDispatch?.statusCode);
      return {
        ok,
        completedAt: operation.finishedAt,
        dispatcherName: "data-connection-webhook",
        retryable: !externalReviewRequired && operation.status === "queued",
        ...(externalReviewRequired ? { externalReviewRequired: true as const } : {}),
        blockers: ok ? [] : [operation.detail, ...operation.diagnostics],
        warnings: ok ? operation.diagnostics : [],
        outputPreview: {
          operationId: operation.operationId,
          status: operation.status,
          detail: operation.detail,
          webhookDispatch: operation.webhookDispatch
        }
      };
    }
  };
}

async function dispatchSchedule(
  input: PlatformActionSideEffectDispatchInput,
  schedules: PlatformActionScheduleService | undefined,
  executionOptions: { signal?: AbortSignal } | undefined,
  now: (() => string) | undefined
): Promise<ActionSideEffectDispatchResult> {
  const binding = input.effect.schedule;
  if (!binding || !schedules || schedules.providerKind !== "foundry_schedule") {
    return failedDispatch(
      now,
      "platform-action-schedules-unconfigured",
      "No governed project schedule service is configured."
    );
  }
  const projectId = requiredScope(input.outbox.projectId, "projectId");
  const organizationId = requiredScope(input.outbox.organizationId, "organizationId");
  const spaceId = requiredScope(input.outbox.spaceId, "spaceId");
  const actor = requiredScope(input.proposal.requestedBy, "actor");
  try {
    const schedule = await schedules.get(binding.scheduleRid, {
      projectId,
      organizationId,
      spaceId,
      actor
    });
    if (!schedule
      || schedule.source !== "foundry_schedule"
      || schedule.scope !== "project"
      || schedule.projectId !== projectId
      || schedule.organizationId !== organizationId
      || schedule.spaceId !== spaceId
      || schedule.authorizedActorId !== actor
      || !schedule.catalogRevision.trim()
      || schedule.scheduleRid !== binding.scheduleRid) {
      return failedDispatch(
        now,
        "platform-action-schedule",
        `Schedule '${binding.scheduleRid}' is not available in project '${projectId}'.`
      );
    }
    const knownParameters = new Set(schedule.parameters.map((parameter) => parameter.id));
    const duplicateMappings = duplicateStrings(
      binding.parameterMappings.map((mapping) => mapping.scheduleParameterId)
    );
    if (duplicateMappings.length) {
      return failedDispatch(
        now,
        "platform-action-schedule",
        `Schedule '${binding.scheduleRid}' maps parameter '${duplicateMappings[0]}' more than once.`
      );
    }
    const parameters = Object.fromEntries(binding.parameterMappings.map((mapping) => [
      mapping.scheduleParameterId,
      resolveMappedValue(mapping.value, input.proposal, now?.() ?? new Date().toISOString())
    ]));
    const unknown = Object.keys(parameters).filter((parameterId) => !knownParameters.has(parameterId));
    const missing = schedule.parameters.filter((parameter) =>
      parameter.required
      && (!Object.hasOwn(parameters, parameter.id)
        || parameters[parameter.id] === undefined
        || parameters[parameter.id] === null)
    );
    if (unknown.length || missing.length) {
      return failedDispatch(
        now,
        "platform-action-schedule",
        unknown.length
          ? `Schedule '${binding.scheduleRid}' received unknown parameter '${unknown[0]}'.`
          : `Schedule '${binding.scheduleRid}' is missing required parameter '${missing[0]!.id}'.`
      );
    }
    const run = await schedules.trigger({
      scheduleRid: binding.scheduleRid,
      parameters,
      idempotencyKey: `${input.outbox.outboxId}:${input.effect.id}`,
      projectId,
      organizationId,
      spaceId,
      actor
    }, executionOptions);
    if (!run.scheduleRunRid.trim()) {
      return failedDispatch(
        now,
        "platform-action-schedule",
        `Schedule '${binding.scheduleRid}' returned no schedule run RID.`
      );
    }
    return {
      ok: true,
      completedAt: run.startedAt,
      dispatcherName: "platform-action-schedule",
      retryable: false,
      blockers: [],
      warnings: [],
      outputPreview: {
        scheduleRid: binding.scheduleRid,
        scheduleRunRid: run.scheduleRunRid,
        startedAt: run.startedAt
      }
    };
  } catch (error) {
    return {
      ...failedDispatch(
        now,
        "platform-action-schedule",
        error instanceof Error ? error.message : String(error)
      ),
      retryable: true
    };
  }
}

export function createLogicActionSideEffectFunctionResolver(
  logic: Pick<PlatformLogicService, "previewFunction">
): PlatformActionSideEffectFunctionResolver {
  return {
    resolve: async (functionId, input, executionOptions, version) => {
      const principal = executionOptions?.currentPrincipal;
      const response = await logic.previewFunction({
        functionId,
        ...(version ? { version } : {}),
        input: input.proposal.parameters ?? {},
        mode: "read_only",
        actor: principal?.id ?? input.proposal.requestedBy,
        dryRun: true,
        organizationId: requiredScope(input.outbox.organizationId, "organizationId"),
        spaceId: requiredScope(input.outbox.spaceId, "spaceId")
      }, {
        ...executionOptions,
        principal: principal,
        objectAccess: principal ? {
          mode: "use",
          principal,
          projectId: input.proposal.projectId,
          resourceId: input.proposal.resourceId,
          resourceType: input.proposal.resourceType,
          organizationId: requiredScope(input.outbox.organizationId, "organizationId"),
          spaceId: requiredScope(input.outbox.spaceId, "spaceId"),
          scope: "project"
        } : undefined,
        executionAuthority: {
          kind: "action_type",
          actionTypeId: input.proposal.actionTypeId ?? input.proposal.operation
        }
      });
      if (response.run.status !== "completed") {
        throw new Error(
          `Action side-effect Function '${functionId}' did not complete: ${
            response.run.problems.map((problem) => problem.message).join("; ") || response.run.status
          }`
        );
      }
      return response.run.outputs;
    }
  };
}

export function createPlatformInboxActionNotificationSender(options: {
  reminders?: ActionReminderService;
  functions?: PlatformActionSideEffectFunctionResolver;
  now?: () => string;
} = {}): PlatformActionNotificationSender {
  return {
    name: "platform-action-inbox",
    send: async (input, executionOptions) => {
      const notification = input.effect.notification;
      if (!notification) {
        return failedDispatch(options.now, "platform-action-inbox", "The Action notification configuration is missing.");
      }
      try {
        const functionOutput = notification.contentFunctionId
          ? await resolveFunctionInput(notification.contentFunctionId, input, options.functions, executionOptions)
          : undefined;
        const recipients = await resolveNotificationRecipients(input, options.functions, executionOptions);
        if (!recipients.userIds.length && !recipients.groupIds.length) {
          return failedDispatch(options.now, "platform-action-inbox", "The Action notification resolved no recipients.");
        }
        const recipientCount = recipients.userIds.length + recipients.groupIds.length;
        const recipientLimit = notification.contentFunctionId ? 50 : 500;
        if (recipientCount > recipientLimit) {
          return failedDispatch(
            options.now,
            "platform-action-inbox",
            `The Action notification resolved ${recipientCount.toLocaleString("en-US")} recipients, `
              + `exceeding the ${recipientLimit.toLocaleString("en-US")} recipient limit`
              + (notification.contentFunctionId ? " for Function-rendered content." : ".")
          );
        }
        const subject = stringOutput(functionOutput, "subject")
          ?? renderNotificationTemplate(notification.subject ?? "", input.proposal);
        const body = stringOutput(functionOutput, "body")
          ?? renderNotificationTemplate(notification.body ?? "", input.proposal);
        if (!subject.trim() || !body.trim()) {
          return failedDispatch(options.now, "platform-action-inbox", "The Action notification resolved empty content.");
        }
        if (notification.reminder) {
          if (!options.reminders) throw new Error("Durable project reminders are unavailable");
          const reminder = parseActionReminder(notification.reminder);
          const dueAt = input.proposal.parameters?.[reminder.atParameterId];
          const object = input.proposal.parameters?.[reminder.objectParameterId] as Record<string, unknown> | undefined;
          const {organizationId, spaceId, projectId} = input.outbox;
          if (!organizationId || !spaceId || !projectId || typeof dueAt !== "string" || !isCanonicalActionTimestamp(dueAt)
            || !object || typeof object.objectId !== "string" || typeof object.objectTypeId !== "string") throw new Error("Invalid reminder scope, date or object reference");
          const reminderId = `${input.outbox.outboxId}:${input.effect.id}`;
          await options.reminders.schedule({organizationId, spaceId, projectId}, {reminderId, projectId, proposalId: input.proposal.proposalId,
            dueAt, subject, body, recipientUserIds: recipients.userIds, recipientGroupIds: recipients.groupIds,
            objectId: object.objectId, objectTypeId: object.objectTypeId, currentPropertyId: reminder.currentPropertyId, relatedState: reminder.relatedState});
          return {ok: true, completedAt: options.now?.() ?? new Date().toISOString(), dispatcherName: "platform-action-reminders", retryable: false,
            blockers: [], warnings: [], outputPreview: {channel: "platform_reminder", reminderId, scheduledFor: dueAt}};
        }
        const completedAt = options.now?.() ?? new Date().toISOString();
        return {
          ok: true,
          completedAt,
          dispatcherName: "platform-action-inbox",
          retryable: false,
          blockers: [],
          warnings: [],
          outputPreview: {
            notificationId: `${input.outbox.outboxId}:${input.effect.id}`,
            channel: "platform_inbox",
            recipientUserIds: recipients.userIds,
            recipientGroupIds: recipients.groupIds,
            subject,
            body,
            link: stringOutput(functionOutput, "link") ?? notification.link,
            linkLabel: stringOutput(functionOutput, "linkLabel") ?? notification.linkLabel,
            deliveredAt: completedAt
          }
        };
      } catch (error) {
        return failedDispatch(
          options.now,
          "platform-action-inbox",
          error instanceof Error ? error.message : String(error)
        );
      }
    }
  };
}

async function resolveFunctionInput(
  functionId: string,
  input: PlatformActionSideEffectDispatchInput,
  resolver: PlatformActionSideEffectFunctionResolver | undefined,
  executionOptions?: PlatformWriteExecutionOptions,
  version?: string
): Promise<Record<string, unknown>> {
  if (!resolver) {
    throw new Error(`Webhook input Function '${functionId}' has no governed Function resolver.`);
  }
  return resolver.resolve(functionId, input, executionOptions, version);
}

async function resolveNotificationRecipients(
  input: PlatformActionSideEffectDispatchInput,
  resolver: PlatformActionSideEffectFunctionResolver | undefined,
  executionOptions?: PlatformWriteExecutionOptions
): Promise<{ userIds: string[]; groupIds: string[] }> {
  const userIds: string[] = [];
  const groupIds: string[] = [];
  for (const recipient of input.effect.notification?.recipients ?? []) {
    if (recipient.source === "current_user") {
      userIds.push(input.proposal.requestedBy ?? "");
      continue;
    }
    if (recipient.source === "static") {
      userIds.push(...(recipient.userIds ?? []));
      groupIds.push(...(recipient.groupIds ?? []));
      continue;
    }
    if (recipient.source === "function") {
      if (!recipient.functionId) throw new Error("A Function notification recipient is missing functionId.");
      const output = await resolveFunctionInput(recipient.functionId, input, resolver, executionOptions);
      userIds.push(...stringList(output.userIds), ...stringList(output.recipients));
      groupIds.push(...stringList(output.groupIds));
      continue;
    }
    const value = recipient.source === "parameter"
      ? input.proposal.parameters?.[recipient.parameterId ?? ""]
      : resolveObjectParameterProperty(
          input.proposal,
          recipient.objectParameterId,
          recipient.objectPropertyId
        );
    userIds.push(...stringList(value));
  }
  return { userIds: uniqueStrings(userIds), groupIds: uniqueStrings(groupIds) };
}

function resolveMappedWebhookInput(
  effect: ActionEffectDefinition,
  proposal: WriteProposalRecord,
  currentTime: string
): Record<string, unknown> {
  return Object.fromEntries((effect.webhook?.inputMappings ?? []).map((mapping) => [
    mapping.inputId,
    resolveMappedValue(mapping.value, proposal, currentTime)
  ]));
}

function resolveMappedValue(
  value: NonNullable<ActionEffectDefinition["propertyMappings"]>[number]["value"],
  proposal: WriteProposalRecord,
  currentTime: string
): unknown {
  if (value.source === "static") return value.value;
  if (value.source === "current_user") return proposal.requestedBy;
  if (value.source === "current_time") return currentTime;
  if (value.source === "schedule_run_rid") {
    throw new Error("Schedule input parameters cannot reference a schedule run RID.");
  }
  if (value.source === "parameter") return proposal.parameters?.[value.parameterId ?? ""];
  const objectValue = proposal.parameters?.[value.objectParameterId ?? ""];
  if (!objectValue || typeof objectValue !== "object") return undefined;
  const record = objectValue as Record<string, unknown>;
  const properties = record.properties && typeof record.properties === "object"
    ? record.properties as Record<string, unknown>
    : record;
  return properties[value.objectPropertyId ?? ""];
}

function resolveObjectParameterProperty(
  proposal: WriteProposalRecord,
  objectParameterId: string | undefined,
  objectPropertyId: string | undefined
): unknown {
  const objectValue = proposal.parameters?.[objectParameterId ?? ""];
  if (!objectValue || typeof objectValue !== "object") return undefined;
  const record = objectValue as Record<string, unknown>;
  const properties = record.properties && typeof record.properties === "object"
    ? record.properties as Record<string, unknown>
    : record;
  return properties[objectPropertyId ?? ""];
}

function renderNotificationTemplate(template: string, proposal: WriteProposalRecord): string {
  return template.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (_match, key: string) => {
    if (key === "requestedBy") return proposal.requestedBy ?? "";
    if (key === "proposalId") return proposal.proposalId;
    const value = proposal.parameters?.[key];
    return value === undefined || value === null
      ? ""
      : typeof value === "string" ? value : JSON.stringify(value);
  });
}

function stringOutput(output: Record<string, unknown> | undefined, key: string): string | undefined {
  const value = output?.[key];
  return typeof value === "string" && value.trim() ? value : undefined;
}

function stringList(value: unknown): string[] {
  if (typeof value === "string") return [value];
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function uniqueStrings(values: string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}

function duplicateStrings(values: string[]): string[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) duplicates.add(value);
    seen.add(value);
  }
  return [...duplicates];
}

function failedDispatch(
  now: (() => string) | undefined,
  dispatcherName: string,
  blocker: string
): ActionSideEffectDispatchResult {
  return {
    ok: false,
    completedAt: now?.() ?? new Date().toISOString(),
    dispatcherName,
    retryable: false,
    blockers: [blocker],
    warnings: []
  };
}

function requiredScope(value: string | undefined, label: string): string {
  const normalized = value?.trim();
  if (!normalized) throw new Error(`Action side-effect dispatch requires ${label}.`);
  return normalized;
}
