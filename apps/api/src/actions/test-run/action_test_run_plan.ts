import { createHash } from "node:crypto";
import type {
  ActionEffectKind,
  ActionTypeDefinition
} from "#shared/actions";
import type {
  ActionTestRunCheck,
  ActionTestRunExternalCall,
  ActionTestRunPlanResponse,
  ActionTestRunRequest,
  ActionTestRunSkippedEffect
} from "#shared/action-test-runs";
import type { PlatformObjectSetPrincipal } from "../../core/runtime/platform_runtime_services.js";
import { LOGIC_FUNCTION_ACTION_EXECUTOR_NAME } from "../execution/logic_function_action_executor.js";
import { evaluateActionSubmissionCriteria } from "../validation/action_submission_criteria.js";

const ruleEdits = new Set<ActionEffectKind>([
  "create", "update", "delete", "create_link", "delete_link",
  "create_interface", "update_interface", "delete_interface", "create_interface_link", "delete_interface_link"
]);
const testRunExecutors = new Set([
  LOGIC_FUNCTION_ACTION_EXECUTOR_NAME,
  "data_connection_writeback",
  "interface_data_connection_writeback"
]);

export interface BuildActionTestRunPlanInput {
  actionType: ActionTypeDefinition;
  principal: PlatformObjectSetPrincipal;
  request: ActionTestRunRequest;
  normalizedParameters?: Record<string, unknown>;
  preparationBlockers?: string[];
  resourceAccessBlockers?: string[];
  organizationId?: string;
  generatedAt?: string;
}

export function buildActionTestRunPlan(input: BuildActionTestRunPlanInput): ActionTestRunPlanResponse {
  const { actionType, principal, request } = input;
  const normalizedParameters = input.normalizedParameters ?? request.parameters ?? {};
  const externalCalls = actionTestRunExternalCalls(actionType);
  const skippedPostEffects = actionTestRunSkippedEffects(actionType);
  const definitionDigest = actionTestRunDefinitionDigest(actionType);
  const externalCallDigest = digest({ definitionDigest, externalCalls });
  const definitionBlockers = savedDefinitionBlockers(actionType, request, definitionDigest);
  const blockers = unique([
    ...(input.preparationBlockers ?? []),
    ...(input.resourceAccessBlockers ?? []),
    ...definitionBlockers,
    ...formLayoutBlockers(actionType),
    ...currentUserBlockers(actionType, principal),
    ...submissionCriteriaBlockers(actionType, principal, normalizedParameters, input.organizationId),
    ...undeclaredExternalCallBlockers(externalCalls),
    ...actionTestRunConfigurationBlockers(actionType, externalCalls)
  ]);
  const confirmationRequired = externalCalls.length > 0
    && request.acknowledgedExternalCallDigest !== externalCallDigest;
  const status = blockers.length
    ? "blocked"
    : confirmationRequired
      ? "confirmation_required"
      : "ready";
  const checks: ActionTestRunCheck[] = [
    check("saved_definition", definitionBlockers),
    check("form_layout", formLayoutBlockers(actionType)),
    check("current_user", unique([
      ...(input.resourceAccessBlockers ?? []),
      ...currentUserBlockers(actionType, principal)
    ])),
    check("submission_criteria", unique([
      ...(input.preparationBlockers ?? []),
      ...submissionCriteriaBlockers(actionType, principal, normalizedParameters, input.organizationId)
    ])),
    {
      id: "external_call_confirmation",
      status: externalCalls.length === 0 || !confirmationRequired ? "ready" : "confirmation_required",
      message: externalCalls.length === 0
        ? "The test run has no result-producing external calls."
        : confirmationRequired
          ? `Confirm ${externalCalls.length} result-producing external call${externalCalls.length === 1 ? "" : "s"} before execution.`
          : "The exact external call manifest is acknowledged."
    }
  ];
  return {
    kind: "action_test_run_plan",
    generatedAt: input.generatedAt ?? new Date().toISOString(),
    actionTypeId: actionType.id,
    actionTypeVersion: actionType.version,
    definitionDigest,
    supportsDefinitionDigestPin: true,
    externalCallDigest,
    status,
    ...(principal.id ? { currentPrincipalId: principal.id } : {}),
    ontologyEditsApplied: false,
    externalCallsExecuted: false,
    externalCalls,
    skippedPostEffects,
    checks,
    blockers,
    warnings: [
      "This response is an execution eligibility plan. It does not claim that the Action result was computed.",
      ...(skippedPostEffects.length
        ? [`${skippedPostEffects.length} post-apply side effect${skippedPostEffects.length === 1 ? " is" : "s are"} suppressed for Test Run.`]
        : [])
    ],
    normalizedParameters: redactedParameters(actionType, normalizedParameters)
  };
}

export function actionTestRunExecutionMode(actionType: ActionTypeDefinition): "ontology_rules" | "executor" | null {
  if (actionType.executionMode === "executor_v0" && actionType.executor?.supported === true
    && testRunExecutors.has(actionType.executor.name)) return "executor";
  if (actionType.executionMode !== "proposal_only" || actionType.executor?.name !== "ontology_rules"
    || !actionType.effects.some((effect) => ruleEdits.has(effect.kind))) return null;
  return actionType.effects.every((effect) =>
    (ruleEdits.has(effect.kind) || effect.kind === "notify" || effect.kind === "schedule"
      || (effect.kind === "webhook" && effect.webhook?.mode === "side_effect"))
    && !effect.propertyMappings?.some(({ value }) =>
      value.source === "writeback_response" || value.source === "schedule_run_rid"
    )
  ) ? "ontology_rules" : null;
}

export function actionTestRunConfigurationBlockers(
  actionType: ActionTypeDefinition,
  externalCalls: ActionTestRunExternalCall[]
): string[] {
  if (!actionTestRunExecutionMode(actionType)) {
    return ["Test Run requires declarative Ontology rules or a supported Function or Data Connection executor."];
  }
  const functionExecutor = actionType.executor?.name === LOGIC_FUNCTION_ACTION_EXECUTOR_NAME;
  const functionEffect = actionType.effects.find((effect) => effect.kind === "function" && effect.function);
  const writebacks = new Map(actionType.effects.flatMap((effect) =>
    effect.kind === "webhook" && effect.webhook?.mode === "writeback"
      ? [[effect.id, effect.webhook] as const]
      : []
  ));
  const expectedCalls = (functionExecutor ? 1 : 0) + writebacks.size
    + Array.from(writebacks.values()).filter((webhook) => webhook.inputFunctionId).length;
  const unsupportedCall = externalCalls.some((call) => {
    if (call.kind === "function") return !functionExecutor || call.sourceId !== functionEffect?.function?.functionId;
    const writeback = writebacks.get(call.effectId);
    return call.sourceId !== (call.kind === "writeback_webhook" ? writeback?.webhookId : writeback?.inputFunctionId);
  });
  return expectedCalls !== externalCalls.length || unsupportedCall
    ? ["Every result-producing external call must be owned by the selected Test Run executor."]
    : [];
}

export function isActionTestRunRuleEdit(kind: ActionEffectKind | undefined): boolean {
  return kind !== undefined && ruleEdits.has(kind);
}

export function actionTestRunDefinitionDigest(actionType: ActionTypeDefinition): string {
  return digest({
    id: actionType.id,
    version: actionType.version,
    executionMode: actionType.executionMode,
    executor: actionType.executor,
    ontology: actionType.ontology,
    form: actionType.form,
    parameters: actionType.parameters,
    submissionCriteria: actionType.submissionCriteria,
    authorization: actionType.authorization,
    effects: actionType.effects
  });
}

export function actionTestRunExternalCalls(actionType: ActionTypeDefinition): ActionTestRunExternalCall[] {
  return actionType.effects.flatMap((effect): ActionTestRunExternalCall[] => {
    if (effect.kind === "function" && effect.function) {
      return [{
        id: `effect:${effect.id}:function:${effect.function.functionId}`,
        effectId: effect.id,
        kind: "function",
        sourceId: effect.function.functionId,
        purpose: "Compute the Function-backed Action result before Ontology edits are discarded.",
        requiredForResult: true,
        externalCallsDeclared: typeof effect.function.externalCalls === "boolean"
      }];
    }
    if (effect.kind === "webhook" && effect.webhook?.mode === "writeback") {
      const calls: ActionTestRunExternalCall[] = [{
        id: `effect:${effect.id}:writeback-webhook:${effect.webhook.webhookId}`,
        effectId: effect.id,
        kind: "writeback_webhook",
        sourceId: effect.webhook.webhookId,
        purpose: "Obtain the writeback response required to determine the Action result.",
        requiredForResult: true,
        externalCallsDeclared: true
      }];
      if (effect.webhook.inputFunctionId) calls.unshift({
        id: `effect:${effect.id}:input-function:${effect.webhook.inputFunctionId}@${effect.webhook.inputFunctionVersion ?? "unbound"}`,
        effectId: effect.id,
        kind: "webhook_input_function",
        sourceId: effect.webhook.inputFunctionId,
        purpose: "Build the writeback webhook request payload.",
        requiredForResult: true,
        externalCallsDeclared: Boolean(
          effect.webhook.inputFunctionVersion
          && typeof effect.webhook.inputFunctionExternalCalls === "boolean"
        )
      });
      return calls;
    }
    return [];
  });
}

export function actionTestRunSkippedEffects(actionType: ActionTypeDefinition): ActionTestRunSkippedEffect[] {
  return actionType.effects.flatMap((effect): ActionTestRunSkippedEffect[] => {
    if (effect.kind === "webhook" && effect.webhook?.mode === "side_effect") return [{
      effectId: effect.id,
      kind: "side_effect_webhook",
      reason: "Side-effect webhooks run after Ontology edits and are skipped during Test Run."
    }];
    if (effect.kind === "notify") return [{
      effectId: effect.id,
      kind: "notification",
      reason: "Notifications run after Ontology edits and are skipped during Test Run."
    }];
    if (effect.kind === "schedule") return [{
      effectId: effect.id,
      kind: "schedule",
      reason: "Schedule builds run after Ontology edits and are skipped during Test Run."
    }];
    return [];
  });
}

function savedDefinitionBlockers(actionType: ActionTypeDefinition, request: ActionTestRunRequest, definitionDigest: string): string[] {
  if (request.definitionVersion !== actionType.version) {
    return [`Test Run requires saved definition version '${actionType.version}'; received '${request.definitionVersion}'.`];
  }
  if (request.expectedDefinitionDigest && request.expectedDefinitionDigest !== definitionDigest) {
    return ["The saved Action definition changed. Check Test Run again before executing."];
  }
  return [];
}

function formLayoutBlockers(actionType: ActionTypeDefinition): string[] {
  return actionType.form?.layout === "form"
    ? []
    : ["Test Run is available only for an explicitly saved form layout."];
}

function currentUserBlockers(actionType: ActionTypeDefinition, principal: PlatformObjectSetPrincipal): string[] {
  const authorization = actionType.authorization;
  if (!principal.id) return ["Test Run requires a verified current principal."];
  if (!authorization) return [];
  const blockers: string[] = [];
  if (authorization.allowedRoles?.length || authorization.approvalRoles?.length || authorization.deniedRoles?.length) {
    blockers.push("Test Run rejects retired role-based Action authorization; publish group-based authorization first.");
  }
  if (authorization.requiredActorMarkings?.length
    || authorization.allowedObjectMarkings?.length
    || authorization.blockedObjectMarkings?.length) {
    blockers.push("Test Run rejects retired Action marking fields; publish read/write access constraints first.");
  }
  const groups = new Set(principal.groups ?? []);
  if (authorization.allowedGroups?.length && !authorization.allowedGroups.some((group) => groups.has(group))) {
    blockers.push("The current principal is not in an allowed Action submission group.");
  }
  return blockers;
}

function submissionCriteriaBlockers(
  actionType: ActionTypeDefinition,
  principal: PlatformObjectSetPrincipal,
  parameters: Record<string, unknown>,
  organizationId?: string
): string[] {
  const result = evaluateActionSubmissionCriteria({
    criteria: actionType.submissionCriteria,
    parameters,
    principal,
    organizationId,
    executionContext: { ontologyScenario: false }
  });
  return result.ok ? [] : [result.message ?? "Action submission criteria were not met."];
}

function undeclaredExternalCallBlockers(calls: ActionTestRunExternalCall[]): string[] {
  const undeclared = calls.filter((call) => !call.externalCallsDeclared);
  return undeclared.length
    ? [`External-call capability is undeclared for: ${undeclared.map((call) => call.sourceId).join(", ")}.`]
    : [];
}

function check(id: ActionTestRunCheck["id"], blockers: string[]): ActionTestRunCheck {
  return blockers.length
    ? { id, status: "blocked", message: blockers.join(" ") }
    : { id, status: "ready", message: `${id.replaceAll("_", " ")} passed.` };
}

function digest(value: unknown): string {
  return `sha256:${createHash("sha256").update(stableJson(value)).digest("hex")}`;
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>)
      .filter(([, entry]) => entry !== undefined)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, entry]) => `${JSON.stringify(key)}:${stableJson(entry)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

function unique(values: string[]): string[] {
  return Array.from(new Set(values.filter(Boolean)));
}

function redactedParameters(
  actionType: ActionTypeDefinition,
  parameters: Record<string, unknown>
): Record<string, unknown> {
  const secretIds = new Set(actionType.parameters.filter((parameter) => parameter.secret).map((parameter) => parameter.id));
  return Object.fromEntries(Object.entries(parameters).map(([id, value]) => [
    id,
    secretIds.has(id) ? "[REDACTED]" : structuredClone(value)
  ]));
}
