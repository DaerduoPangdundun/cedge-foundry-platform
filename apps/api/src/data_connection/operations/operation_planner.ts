import { randomUUID } from "node:crypto";
import type {
  DataConnectionAgent,
  DataConnectionOperationRecord,
  DataConnectionOperationRequest,
  DataConnectionOperationStatus,
  DataConnectionOperationTargetKind,
  DataConnectionOperationType,
  DataConnectionRegistryResponse,
  DataConnectionSource,
  DataConnectionStatus,
  DataConnectionWebhook
} from "#shared/data-connection";
import { dataConnectionScopeFromRecord } from "../scope/scope.js";

export interface DataConnectionOperationPlannerOptions {
  now?: () => string;
  randomId?: () => string;
}

interface DataConnectionOperationPlanningContext {
  now: () => string;
  randomId: () => string;
}

function operationStatusFromDataConnectionStatus(status: DataConnectionStatus): DataConnectionOperationStatus {
  if (status === "blocked") return "blocked";
  if (status === "planned") return "queued";
  return "completed";
}

function operationRecord(
  registry: DataConnectionRegistryResponse,
  request: DataConnectionOperationRequest,
  context: DataConnectionOperationPlanningContext,
  values: {
    targetKind: DataConnectionOperationTargetKind;
    targetId: string;
    targetName: string;
    sourceId?: string;
    status: DataConnectionOperationStatus;
    detail: string;
    diagnostics?: string[];
    icon: string;
  }
): DataConnectionOperationRecord {
  const createdAt = context.now();
  return {
    operationId: context.randomId(),
    ...dataConnectionScopeFromRecord(request),
    operationType: request.operationType,
    targetKind: values.targetKind,
    targetId: values.targetId,
    targetName: values.targetName,
    ...(values.sourceId ? { sourceId: values.sourceId } : {}),
    status: values.status,
    detail: values.detail,
    diagnostics: values.diagnostics ?? [],
    icon: values.icon,
    createdAt,
    finishedAt: createdAt,
    provenance: {
      provider: "data_connection_operation",
      registryVersion: registry.version,
      configurationMode: registry.configuration.mode,
      ...(request.requestedBy ? { requestedBy: request.requestedBy } : {})
    }
  };
}

function missingTargetOperation(
  registry: DataConnectionRegistryResponse,
  request: DataConnectionOperationRequest,
  context: DataConnectionOperationPlanningContext,
  targetKind: DataConnectionOperationTargetKind,
  targetId: string
): DataConnectionOperationRecord {
  return operationRecord(registry, request, context, {
    targetKind,
    targetId: targetId || "unknown",
    targetName: targetId || "Unknown target",
    status: "blocked",
    detail: `Unknown Data Connection ${targetKind} target: ${targetId || "missing target id"}.`,
    diagnostics: [`No ${targetKind} with id ${targetId || "missing"} exists in registry ${registry.version}.`],
    icon: "error"
  });
}

function sourceOperation(
  registry: DataConnectionRegistryResponse,
  request: DataConnectionOperationRequest,
  context: DataConnectionOperationPlanningContext,
  source: DataConnectionSource
): DataConnectionOperationRecord {
  const status = source.health.configured
    ? operationStatusFromDataConnectionStatus(source.status)
    : "blocked";
  const diagnostics = source.health.diagnostics;
  const detail = source.health.summary
    ?? diagnostics[0]
    ?? (source.health.configured ? "Source health check is ready." : "Source health check is missing.");
  return operationRecord(registry, request, context, {
    targetKind: "source",
    targetId: source.id,
    targetName: source.name,
    sourceId: source.id,
    status,
    detail,
    diagnostics,
    icon: status === "blocked" ? "error" : status === "queued" ? "time" : "pulse"
  });
}

function agentOperation(
  registry: DataConnectionRegistryResponse,
  request: DataConnectionOperationRequest,
  context: DataConnectionOperationPlanningContext,
  agent: DataConnectionAgent
): DataConnectionOperationRecord {
  const status = operationStatusFromDataConnectionStatus(agent.status);
  const detail = agent.diagnostics[0] ?? "Agent runtime is reachable.";
  return operationRecord(registry, request, context, {
    targetKind: "agent",
    targetId: agent.id,
    targetName: agent.name,
    sourceId: agent.sourceId,
    status,
    detail,
    diagnostics: agent.diagnostics,
    icon: status === "blocked" ? "error" : status === "queued" ? "time" : "console"
  });
}

function webhookOperation(
  registry: DataConnectionRegistryResponse,
  request: DataConnectionOperationRequest,
  context: DataConnectionOperationPlanningContext,
  webhook: DataConnectionWebhook
): DataConnectionOperationRecord {
  const status = operationStatusFromDataConnectionStatus(webhook.status);
  return operationRecord(registry, request, context, {
    targetKind: "webhook",
    targetId: webhook.id,
    targetName: webhook.name,
    sourceId: webhook.sourceId,
    status,
    detail: webhook.endpointPolicy,
    diagnostics: webhook.guardrails,
    icon: status === "blocked" ? "error" : status === "queued" ? "time" : "exchange"
  });
}

function configOperation(
  registry: DataConnectionRegistryResponse,
  request: DataConnectionOperationRequest,
  context: DataConnectionOperationPlanningContext
): DataConnectionOperationRecord {
  const validation = registry.configuration.validation;
  const status: DataConnectionOperationStatus = validation.ok ? "completed" : "blocked";
  return operationRecord(registry, request, context, {
    targetKind: "configuration",
    targetId: "data-connection-configuration",
    targetName: registry.version,
    status,
    detail: validation.ok
      ? `Validation passed with ${validation.warnings.length} warning(s).`
      : validation.errors[0] ?? "Validation failed.",
    diagnostics: [...validation.errors, ...validation.warnings],
    icon: status === "blocked" ? "error" : "tick-circle"
  });
}

export function planDataConnectionOperationForRegistry(
  registry: DataConnectionRegistryResponse,
  request: DataConnectionOperationRequest,
  options: DataConnectionOperationPlannerOptions = {}
): DataConnectionOperationRecord {
  const context: DataConnectionOperationPlanningContext = {
    now: options.now ?? (() => new Date().toISOString()),
    randomId: options.randomId ?? randomUUID
  };
  const targetId = String(request.targetId ?? "").trim();
  switch (request.operationType as DataConnectionOperationType) {
    case "test_source": {
      const source = registry.sources.find((candidate) => candidate.id === targetId);
      return source
        ? sourceOperation(registry, request, context, source)
        : missingTargetOperation(registry, request, context, "source", targetId);
    }
    case "check_agent": {
      const agent = registry.agents.find((candidate) => candidate.id === targetId);
      return agent
        ? agentOperation(registry, request, context, agent)
        : missingTargetOperation(registry, request, context, "agent", targetId);
    }
    case "test_webhook": {
      const webhook = registry.webhooks.find((candidate) => candidate.id === targetId);
      return webhook
        ? webhookOperation(registry, request, context, webhook)
        : missingTargetOperation(registry, request, context, "webhook", targetId);
    }
    case "validate_config":
      return configOperation(registry, request, context);
    default:
      return operationRecord(registry, request, context, {
        targetKind: "configuration",
        targetId: "data-connection-configuration",
        targetName: registry.version,
        status: "blocked",
        detail: `Unsupported Data Connection operation: ${String(request.operationType)}.`,
        diagnostics: [`Unsupported Data Connection operation: ${String(request.operationType)}.`],
        icon: "error"
      });
  }
}
