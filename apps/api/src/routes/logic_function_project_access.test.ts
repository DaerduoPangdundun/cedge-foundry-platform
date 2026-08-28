import assert from "node:assert/strict";
import test from "node:test";
import type { LogicFunctionDefinition } from "#shared/logic";
import type { PlatformLogicService } from "../core/runtime/platform_runtime_services.js";
import type {
  PlatformProjectResourceRecord,
  PlatformProjectService
} from "../platform/projects/platform_project_contract.js";
import type { RouteProjectAccessResult } from "./route_project_access.js";
import { requireLogicFunctionInRequestedProject } from "./logic_function_project_access.js";

const access = {
  accessOptions: {
    actor: "logic-editor",
    actorGroups: ["logic-editors"],
    organizationId: "org-one",
    spaceId: "space-one"
  }
} as RouteProjectAccessResult;

test("Function repository reads preserve the verified principal and exact resource binding", async () => {
  const calls: unknown[][] = [];
  const result = await requireLogicFunctionInRequestedProject(
    logicService(definition()),
    "function-one",
    functionUrl(),
    access,
    undefined,
    projectService({
      getResource: async (...args: unknown[]) => {
        calls.push(args);
        return resourceResponse();
      }
    }),
    "read"
  );

  assert.equal(result?.id, "function-one");
  assert.deepEqual(calls, [["project-one", "repository-one", access.accessOptions]]);
});

test("Function repository mutations require explicit update authorization", async () => {
  const calls: unknown[][] = [];
  const result = await requireLogicFunctionInRequestedProject(
    logicService(definition()),
    "function-one",
    functionUrl(),
    access,
    undefined,
    projectService({
      getResource: async () => {
        throw new Error("mutation must not degrade to a repository read");
      },
      authorizeResource: async (...args: unknown[]) => {
        calls.push(args);
        return resourceResponse();
      }
    }),
    "update"
  );

  assert.equal(result?.id, "function-one");
  assert.deepEqual(calls, [["project-one", "repository-one", "update", access.accessOptions]]);
});

test("Function repository mutations fail closed when update authorization is unavailable", async () => {
  await assert.rejects(
    requireLogicFunctionInRequestedProject(
      logicService(definition()),
      "function-one",
      functionUrl(),
      access,
      undefined,
      projectService({ getResource: async () => resourceResponse() }),
      "update"
    ),
    /update authorization is unavailable/
  );
});

test("Function management rejects incomplete and mismatched repository bindings", async () => {
  await assert.rejects(
    requireLogicFunctionInRequestedProject(
      logicService(definition({ resourceId: undefined })),
      "function-one",
      new URL("http://localhost/api/logic/functions/function-one?projectId=project-one"),
      access,
      undefined,
      projectService({ getResource: async () => resourceResponse() })
    ),
    /repository binding is incomplete/
  );

  const mismatch = await requireLogicFunctionInRequestedProject(
    logicService(definition()),
    "function-one",
    functionUrl(),
    access,
    undefined,
    projectService({
      getResource: async () => resourceResponse({ resourceType: "runtime-agent" })
    })
  );
  assert.equal(mismatch, null);
});

test("Function management fails closed when resource scope is missing", async () => {
  const unscoped = definition();
  delete unscoped.projectBinding;
  delete unscoped.resourceScope;

  const result = await requireLogicFunctionInRequestedProject(
    logicService(unscoped),
    "function-one",
    functionUrl(),
    access,
    undefined,
    projectService({ getResource: async () => resourceResponse() })
  );

  assert.equal(result, null);
});

test("explicit system Functions do not require a project repository binding", async () => {
  const systemFunction = definition();
  delete systemFunction.projectBinding;
  systemFunction.resourceScope = "system";

  const result = await requireLogicFunctionInRequestedProject(
    logicService(systemFunction),
    "function-one",
    functionUrl(),
    access
  );

  assert.equal(result?.id, "function-one");
});

function definition(
  overrides: Partial<NonNullable<LogicFunctionDefinition["projectBinding"]>> = {}
): LogicFunctionDefinition {
  return {
    id: "function-one",
    title: "Function one",
    description: "Test Function",
    version: "1.0.0",
    status: "stable",
    language: "typescript",
    parameters: [],
    returns: { type: "object" },
    blocks: [],
    resourceScope: "project",
    projectBinding: {
      projectId: "project-one",
      resourceId: "repository-one",
      resourceType: "runtime-logic",
      ...overrides
    }
  } as unknown as LogicFunctionDefinition;
}

function logicService(value: LogicFunctionDefinition): PlatformLogicService {
  return {
    getFunction: async () => value
  } as unknown as PlatformLogicService;
}

function projectService(
  methods: Pick<PlatformProjectService, "getResource"> & Partial<PlatformProjectService>
): PlatformProjectService {
  return methods as PlatformProjectService;
}

function resourceResponse(overrides: Partial<PlatformProjectResourceRecord> = {}) {
  return {
    ok: true as const,
    kind: "platform_project_resource" as const,
    generatedAt: "2026-08-12T00:00:00.000Z",
    resource: {
      projectId: "project-one",
      resourceId: "repository-one",
      name: "Published Functions",
      kind: "file" as const,
      resourceType: "runtime-logic",
      status: "active" as const,
      icon: "function",
      createdAt: "2026-08-12T00:00:00.000Z",
      createdBy: "logic-editor",
      updatedAt: "2026-08-12T00:00:00.000Z",
      updatedBy: "logic-editor",
      tags: [],
      ...overrides
    }
  };
}

function functionUrl(): URL {
  return new URL(
    "http://localhost/api/logic/functions/function-one?projectId=project-one&resourceId=repository-one&resourceType=runtime-logic"
  );
}
