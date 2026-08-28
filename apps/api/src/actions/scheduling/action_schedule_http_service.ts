import type {
  PlatformActionScheduleCatalogRecord,
  PlatformActionScheduleService
} from "../execution/action_side_effect_dispatcher.js";
import {
  boundedPlatformAuthoritativeTimeout,
  createPlatformAuthoritativeHttpClient,
  exactPlatformAuthoritativeText as exactText,
  isPlatformAuthoritativeRecord as isRecord,
  requiredPlatformAuthoritativeText as requiredText
} from "../execution/platform_authoritative_http_client.js";

export const PLATFORM_ACTION_SCHEDULES_ENDPOINT_ENV = "PLATFORM_ACTION_SCHEDULES_ENDPOINT";
export const PLATFORM_ACTION_SCHEDULES_TOKEN_FILE_ENV = "PLATFORM_ACTION_SCHEDULES_BEARER_TOKEN_FILE";
export const PLATFORM_ACTION_SCHEDULES_TIMEOUT_MS_ENV = "PLATFORM_ACTION_SCHEDULES_TIMEOUT_MS";

export interface PlatformActionScheduleHttpServiceConfig {
  endpoint: string;
  bearerTokenFile: string;
  timeoutMs?: number;
}

interface AuthorizedScheduleScope {
  projectId: string;
  organizationId: string;
  spaceId: string;
  actor: string;
}

export function configuredPlatformActionScheduleService(
  env: NodeJS.ProcessEnv = process.env
): PlatformActionScheduleService | undefined {
  const endpoint = env[PLATFORM_ACTION_SCHEDULES_ENDPOINT_ENV]?.trim();
  const bearerTokenFile = env[PLATFORM_ACTION_SCHEDULES_TOKEN_FILE_ENV]?.trim();
  if (!endpoint && !bearerTokenFile) return undefined;
  if (!endpoint || !bearerTokenFile) {
    throw new Error(
      `${PLATFORM_ACTION_SCHEDULES_ENDPOINT_ENV} and ${PLATFORM_ACTION_SCHEDULES_TOKEN_FILE_ENV} must be configured together`
    );
  }
  return createPlatformActionScheduleHttpService({
    endpoint,
    bearerTokenFile,
    timeoutMs: boundedPlatformAuthoritativeTimeout(env[PLATFORM_ACTION_SCHEDULES_TIMEOUT_MS_ENV])
  });
}

export function createPlatformActionScheduleHttpService(
  config: PlatformActionScheduleHttpServiceConfig,
  dependencies: {
    fetch?: typeof globalThis.fetch;
    readTokenFile?: (path: string) => Promise<string>;
  } = {}
): PlatformActionScheduleService {
  const client = createPlatformAuthoritativeHttpClient({
    serviceName: "Foundry project Schedule",
    endpoint: config.endpoint,
    bearerTokenFile: config.bearerTokenFile,
    timeoutMs: config.timeoutMs
  }, dependencies);

  return {
    providerKind: "foundry_schedule",
    async list(scope) {
      const authorizedScope = validatedScope(scope);
      const body = await client.request("v1/action-schedules", {
        method: "GET",
        scope: authorizedScope,
        query: { projectId: authorizedScope.projectId }
      });
      if (body === null) return [];
      if (!isRecord(body)
        || body.ok !== true
        || body.kind !== "foundry_schedule_catalog"
        || !Array.isArray(body.schedules)) {
        throw new Error("Foundry project Schedule catalog returned an invalid response envelope");
      }
      validateEnvelopeScope(body, authorizedScope);
      const catalogRevision = requiredText(body.catalogRevision, "catalogRevision");
      return body.schedules.map((schedule) =>
        validatedSchedule(schedule, authorizedScope, catalogRevision)
      );
    },
    async get(scheduleRid, scope) {
      const authorizedScope = validatedScope(scope);
      const expectedScheduleRid = requiredText(scheduleRid, "scheduleRid");
      const body = await client.request(
        `v1/action-schedules/${encodeURIComponent(expectedScheduleRid)}`,
        {
          method: "GET",
          scope: authorizedScope,
          query: { projectId: authorizedScope.projectId }
        }
      );
      if (body === null) return null;
      if (!isRecord(body)
        || body.ok !== true
        || body.kind !== "foundry_project_schedule") {
        throw new Error("Foundry project Schedule lookup returned an invalid response envelope");
      }
      validateEnvelopeScope(body, authorizedScope);
      return validatedSchedule(
        body.schedule,
        authorizedScope,
        requiredText(body.catalogRevision, "catalogRevision"),
        expectedScheduleRid
      );
    },
    async trigger(request, options) {
      const authorizedScope = validatedScope(request);
      const scheduleRid = requiredText(request.scheduleRid, "scheduleRid");
      const idempotencyKey = requiredText(request.idempotencyKey, "idempotencyKey");
      const body = await client.request(
        `v1/action-schedules/${encodeURIComponent(scheduleRid)}/runs`,
        {
          method: "POST",
          scope: authorizedScope,
          body: {
            parameters: request.parameters,
            idempotencyKey
          },
          signal: options?.signal
        }
      );
      if (!isRecord(body)
        || body.ok !== true
        || body.kind !== "foundry_schedule_run") {
        throw new Error("Foundry project Schedule trigger returned an invalid response envelope");
      }
      validateEnvelopeScope(body, authorizedScope);
      exactText(body.scheduleRid, scheduleRid, "scheduleRid");
      exactText(body.idempotencyKey, idempotencyKey, "idempotencyKey");
      exactText(body.actorId, authorizedScope.actor, "actorId");
      const scheduleRunRid = requiredText(body.scheduleRunRid, "scheduleRunRid");
      const startedAt = validTimestamp(body.startedAt, "startedAt");
      return { scheduleRunRid, startedAt };
    }
  };
}

function validatedScope(scope: AuthorizedScheduleScope): AuthorizedScheduleScope {
  return {
    projectId: requiredText(scope.projectId, "projectId"),
    organizationId: requiredText(scope.organizationId, "organizationId"),
    spaceId: requiredText(scope.spaceId, "spaceId"),
    actor: requiredText(scope.actor, "actor")
  };
}

function validateEnvelopeScope(
  value: Record<string, unknown>,
  expected: AuthorizedScheduleScope
): void {
  exactText(value.projectId, expected.projectId, "projectId");
  exactText(value.organizationId, expected.organizationId, "organizationId");
  exactText(value.spaceId, expected.spaceId, "spaceId");
  const authorization = isRecord(value.authorization) ? value.authorization : undefined;
  if (authorization) {
    exactText(authorization.actorId, expected.actor, "authorization.actorId");
    if (authorization.allowed !== true) {
      throw new Error("Foundry project Schedule response did not authorize the requesting actor");
    }
  }
}

function validatedSchedule(
  value: unknown,
  scope: AuthorizedScheduleScope,
  catalogRevision: string,
  expectedScheduleRid?: string
): PlatformActionScheduleCatalogRecord {
  if (!isRecord(value)) throw new Error("Foundry project Schedule catalog contains an invalid schedule");
  const scheduleRid = expectedScheduleRid
    ? exactText(value.scheduleRid, expectedScheduleRid, "schedule.scheduleRid")
    : requiredText(value.scheduleRid, "schedule.scheduleRid");
  exactText(value.projectId, scope.projectId, "schedule.projectId");
  exactText(value.scope, "project", "schedule.scope");
  if (!Array.isArray(value.parameters)) {
    throw new Error("schedule.parameters must be an array");
  }
  const parameterIds = new Set<string>();
  const parameters = value.parameters.map((parameter) => {
    if (!isRecord(parameter)) throw new Error("schedule.parameters[] must be an object");
    const id = requiredText(parameter.id, "schedule.parameters[].id");
    if (parameterIds.has(id)) throw new Error(`schedule parameter '${id}' is duplicated`);
    if (typeof parameter.required !== "boolean") {
      throw new Error(`schedule parameter '${id}' must declare required`);
    }
    parameterIds.add(id);
    return { id, required: parameter.required };
  });
  return {
    source: "foundry_schedule",
    scheduleRid,
    ...(typeof value.name === "string" && value.name.trim() ? { name: value.name.trim() } : {}),
    ...(typeof value.description === "string" && value.description.trim()
      ? { description: value.description.trim() }
      : {}),
    projectId: scope.projectId,
    organizationId: scope.organizationId,
    spaceId: scope.spaceId,
    authorizedActorId: scope.actor,
    catalogRevision,
    scope: "project",
    parameters
  };
}

function validTimestamp(value: unknown, field: string): string {
  const timestamp = requiredText(value, field);
  if (!Number.isFinite(Date.parse(timestamp))) throw new Error(`${field} must be an ISO timestamp`);
  return timestamp;
}
