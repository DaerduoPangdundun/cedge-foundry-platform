import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  configuredPlatformActionScheduleService,
  createPlatformActionScheduleHttpService,
  PLATFORM_ACTION_SCHEDULES_ENDPOINT_ENV,
  PLATFORM_ACTION_SCHEDULES_TOKEN_FILE_ENV
} from "./action_schedule_http_service.js";

describe("Foundry project Schedule HTTP Action provider", () => {
  it("lists and resolves only schedules from the exact authorized project scope", async () => {
    const requests: Array<{ url: URL; init?: RequestInit }> = [];
    const service = scheduleService(async (input, init) => {
      const url = new URL(String(input));
      requests.push({ url, init });
      return jsonResponse(url.pathname.endsWith("/v1/action-schedules")
        ? catalogResponse()
        : scheduleResponse());
    });

    const listed = await service.list?.(scope());
    const resolved = await service.get("ri.scheduler.main.schedule.123", scope());

    assert.equal(service.providerKind, "foundry_schedule");
    assert.deepEqual(listed, [expectedRecord()]);
    assert.deepEqual(resolved, expectedRecord());
    assert.equal(
      requests[0]?.url.href,
      "https://schedules.example.test/foundry/v1/action-schedules?projectId=project-one"
    );
    assert.equal(
      requests[1]?.url.href,
      "https://schedules.example.test/foundry/v1/action-schedules/ri.scheduler.main.schedule.123?projectId=project-one"
    );
    assert.deepEqual(requests[0]?.init?.headers, {
      accept: "application/json",
      authorization: "Bearer rotated-token",
      "x-platform-actor-id": "actor-one",
      "x-platform-organization-id": "org-one",
      "x-platform-project-id": "project-one",
      "x-platform-space-id": "space-one"
    });
  });

  it("starts a schedule with exact parameters and idempotency evidence", async () => {
    const requests: Array<{ url: URL; init?: RequestInit }> = [];
    const service = scheduleService(async (input, init) => {
      requests.push({ url: new URL(String(input)), init });
      return jsonResponse({
        ok: true,
        kind: "foundry_schedule_run",
        scheduleRid: "ri.scheduler.main.schedule.123",
        scheduleRunRid: "ri.scheduler.main.run.456",
        projectId: "project-one",
        organizationId: "org-one",
        spaceId: "space-one",
        actorId: "actor-one",
        idempotencyKey: "outbox-one:effect-one",
        startedAt: "2026-07-28T08:00:00.000Z"
      });
    });

    const result = await service.trigger({
      scheduleRid: "ri.scheduler.main.schedule.123",
      parameters: { part_number: "P-100" },
      idempotencyKey: "outbox-one:effect-one",
      ...scope()
    });

    assert.deepEqual(result, {
      scheduleRunRid: "ri.scheduler.main.run.456",
      startedAt: "2026-07-28T08:00:00.000Z"
    });
    assert.equal(
      requests[0]?.url.href,
      "https://schedules.example.test/foundry/v1/action-schedules/ri.scheduler.main.schedule.123/runs"
    );
    assert.equal(requests[0]?.init?.method, "POST");
    assert.deepEqual(JSON.parse(String(requests[0]?.init?.body)), {
      parameters: { part_number: "P-100" },
      idempotencyKey: "outbox-one:effect-one"
    });
  });

  it("fails closed on tenant, project, actor, and duplicate parameter drift", async () => {
    const wrongActor = scheduleService(async () => jsonResponse({
      ...catalogResponse(),
      authorization: { actorId: "another-actor", allowed: true }
    }));
    await assert.rejects(
      () => wrongActor.list!(scope()),
      /authorization.actorId does not match the authorized request scope/
    );

    const duplicateParameter = scheduleService(async () => jsonResponse({
      ...scheduleResponse(),
      schedule: {
        ...scheduleResponse().schedule,
        parameters: [
          { id: "part_number", required: true },
          { id: "part_number", required: false }
        ]
      }
    }));
    await assert.rejects(
      () => duplicateParameter.get("ri.scheduler.main.schedule.123", scope()),
      /schedule parameter 'part_number' is duplicated/
    );
  });

  it("returns null only for an authoritative not-found response", async () => {
    const service = scheduleService(async () => new Response("", { status: 404 }));
    assert.equal(await service.get("ri.scheduler.main.schedule.missing", scope()), null);
  });

  it("requires endpoint and token file together and rejects insecure remote endpoints", () => {
    assert.equal(configuredPlatformActionScheduleService({}), undefined);
    assert.throws(
      () => configuredPlatformActionScheduleService({
        [PLATFORM_ACTION_SCHEDULES_ENDPOINT_ENV]: "https://schedules.example.test"
      }),
      /must be configured together/
    );
    assert.throws(
      () => createPlatformActionScheduleHttpService({
        endpoint: "http://schedules.example.test",
        bearerTokenFile: "C:\\secrets\\schedule-token"
      }),
      /must use HTTPS/
    );
  });
});

function scheduleService(fetch: typeof globalThis.fetch) {
  return createPlatformActionScheduleHttpService({
    endpoint: "https://schedules.example.test/foundry/",
    bearerTokenFile: "C:\\secrets\\schedule-token"
  }, {
    readTokenFile: async () => "rotated-token\n",
    fetch
  });
}

function scope() {
  return {
    projectId: "project-one",
    organizationId: "org-one",
    spaceId: "space-one",
    actor: "actor-one"
  };
}

function scheduleDefinition() {
  return {
    scheduleRid: "ri.scheduler.main.schedule.123",
    name: "Build part",
    description: "Starts the project build",
    projectId: "project-one",
    scope: "project",
    parameters: [{ id: "part_number", required: true }]
  };
}

function catalogResponse() {
  return {
    ok: true,
    kind: "foundry_schedule_catalog",
    projectId: "project-one",
    organizationId: "org-one",
    spaceId: "space-one",
    authorization: { actorId: "actor-one", allowed: true },
    catalogRevision: "schedule-catalog-v17",
    schedules: [scheduleDefinition()]
  };
}

function scheduleResponse() {
  return {
    ok: true,
    kind: "foundry_project_schedule",
    projectId: "project-one",
    organizationId: "org-one",
    spaceId: "space-one",
    authorization: { actorId: "actor-one", allowed: true },
    catalogRevision: "schedule-catalog-v17",
    schedule: scheduleDefinition()
  };
}

function expectedRecord() {
  return {
    source: "foundry_schedule",
    scheduleRid: "ri.scheduler.main.schedule.123",
    name: "Build part",
    description: "Starts the project build",
    projectId: "project-one",
    organizationId: "org-one",
    spaceId: "space-one",
    authorizedActorId: "actor-one",
    catalogRevision: "schedule-catalog-v17",
    scope: "project",
    parameters: [{ id: "part_number", required: true }]
  };
}

function jsonResponse(value: unknown): Response {
  return new Response(JSON.stringify(value), {
    status: 200,
    headers: { "content-type": "application/json" }
  });
}
