import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import type {
  LogicEvalRunRecord,
  LogicEvalSuiteRunResponse,
  LogicDraftRecord,
  LogicFunctionDefinition,
  LogicFunctionDeploymentRecord,
  LogicFunctionMonitorUpsertRequest,
  LogicFunctionRunRecord,
  LogicFunctionRunRequest,
  LogicFunctionRunResponse,
  LogicFunctionVersionRecord
} from "#shared/logic";
import {
  platformDatasetKernelActiveView
} from "#shared/platform-dataset-kernel";
import type {
  PlatformCodeService,
  PlatformLogicService,
  PlatformObjectService
} from "../core/runtime/platform_runtime_services.js";
import { routeErrorBody, routeErrorStatus } from "../http/route_helpers.js";
import {
  PLATFORM_PERMISSION_LOGIC_MANAGE,
  PLATFORM_PERMISSION_LOGIC_RUN,
  type PlatformAuthService
} from "../platform/identity/platform_auth.js";
import type {
  PlatformProjectRecord,
  PlatformProjectRole,
  PlatformProjectService
} from "../platform/projects/platform_project_contract.js";
import {
  DeveloperApplicationError,
  type DeveloperApplicationService
} from "../platform/developer-applications/developer_application_service.js";
import { handleLogicRoutes } from "./logic.js";

type JsonObject = Record<string, unknown>;

interface ApiResponse {
  status: number;
  body: JsonObject;
  text: string;
  headers: Headers;
}

describe("logic routes", () => {
  it("keeps project DatasetKernel aggregates out of actor-filtered Logic history", async () => {
    let listScope: Parameters<PlatformLogicService["listRuns"]>[1];
    let kernelReadCalled = false;
    const service: PlatformLogicService = {
      ...logicService(),
      listRuns: async (_limit, scope): Promise<LogicFunctionRunRecord[]> => {
        listScope = scope;
        return [logicRunRecord()];
      },
      runHistoryKernelRead: async () => {
        kernelReadCalled = true;
        return {
          activeView: platformDatasetKernelActiveView({
            dataset: {
              datasetId: "logic-run-history:project-one:resource-one",
              projectId: "project-one",
              resourceId: "resource-one",
              resourceType: "logic-run-history"
            },
            viewId: "logic-run-history:active-view:logic-run-history:project-one:resource-one",
            transactionId: "logic-run:run-confirmed",
            rowCount: 5,
            contentDigest: "confirmed-logic-run-route",
            generatedAt: "2026-06-04T00:00:02.000Z"
          }),
          kernelRead: {
            kind: "execution_history_dataset_kernel_read_diagnostic",
            datasetId: "logic-run-history:project-one:resource-one",
            planId: "logic-run-route-test-plan",
            status: "ready",
            recommendedAction: "serve_current_view",
            activeViewTransactionId: "logic-run:run-confirmed"
          }
        };
      }
    };

    await withLogicApi(service, async ({ request }) => {
      const response = await request("/api/logic/runs?projectId=project-one");
      const kernel = response.body.kernel as JsonObject;

      assert.equal(response.status, 200);
      assert.equal((kernel.dataset as JsonObject).datasetId, "logic-run-history:project-one:resource-one");
      assert.equal((kernel.activeView as JsonObject).rowCount, 1);
      assert.equal((kernel.activeView as JsonObject).transactionId, undefined);
      assert.equal(response.body.kernelRead, undefined);
      assert.deepEqual(listScope, {
        projectId: "project-one",
        resourceId: undefined,
        organizationId: "org-logic-history",
        spaceId: "space-logic-history",
        actorId: "member_user"
      });
      assert.equal(kernelReadCalled, false);
    }, authService("member_user", "member-user", {
      sessionOrganizationId: "org-logic-history",
      sessionSpaceId: "space-logic-history"
    }), projectService("member", "member_user"));
  });

  it("keeps Function and eval run history readable when supplemental DatasetKernel evidence fails", async () => {
    const service: PlatformLogicService = {
      ...logicService(),
      listRuns: async (): Promise<LogicFunctionRunRecord[]> => [logicRunRecord()],
      listEvalRuns: async (): Promise<LogicEvalRunRecord[]> => [logicEvalRunRecord()],
      runHistoryKernelRead: async () => {
        throw new Error("configured DatasetKernel evidence persistence is not ready");
      }
    };

    await withLogicApi(service, async ({ request }) => {
      const runResponse = await request("/api/logic/runs?projectId=project-one");
      const evalResponse = await request("/api/logic/eval-runs?projectId=project-one");

      assert.equal(runResponse.status, 200);
      assert.equal((runResponse.body.runs as unknown[]).length, 1);
      assert.equal(runResponse.body.kernelRead, undefined);
      assert.equal(evalResponse.status, 200);
      assert.equal((evalResponse.body.evalRuns as unknown[]).length, 1);
      assert.equal(evalResponse.body.kernelRead, undefined);
    }, authService("member_user"), projectService("member", "member_user"));
  });

  it("forwards the experiment id when listing Logic Evaluation experiment runs", async () => {
    let listScope: Parameters<PlatformLogicService["listEvalRuns"]>[1];
    const service: PlatformLogicService = {
      ...logicService(),
      listEvalRuns: async (_limit, scope): Promise<LogicEvalRunRecord[]> => {
        listScope = scope;
        return [];
      }
    };

    await withLogicApi(service, async ({ request }) => {
      const response = await request(
        "/api/logic/eval-runs?projectId=project-one&experimentId=experiment-one"
      );

      assert.equal(response.status, 200);
      assert.ok(listScope);
      assert.equal(listScope.experimentId, "experiment-one");
      assert.equal(listScope.actorId, "member_user");
    }, authService("member_user"), projectService("member", "member_user"));
  });

  it("confirms Logic run write responses with the persisted DatasetKernel active view", async () => {
    let activeViewScope: Parameters<NonNullable<PlatformLogicService["runHistoryActiveView"]>>[0];
    const service: PlatformLogicService = {
      ...logicService(),
      runFunction: async (request): Promise<LogicFunctionRunResponse> => logicRunResponse(request),
      runHistoryActiveView: async (scope) => {
        activeViewScope = scope;
        return platformDatasetKernelActiveView({
          dataset: {
            datasetId: "logic-run-history:project-one",
            projectId: "project-one",
            resourceType: "logic-run-history"
          },
          viewId: "logic-run-history:active-view:logic-run-history:project-one",
          transactionId: "logic-run:write-confirmed",
          rowCount: 6,
          contentDigest: "confirmed-logic-run-write-route",
          generatedAt: "2026-06-04T00:00:03.000Z"
        });
      }
    };

    await withLogicApi(service, async ({ request }) => {
      const response = await request("/api/logic/runs?projectId=project-one", {
        method: "POST",
        body: {
          functionId: "logic.support",
          input: { query: "write proof" }
        }
      });
      const kernel = response.body.kernel as JsonObject;

      assert.equal(response.status, 200);
      assert.equal((kernel.dataset as JsonObject).datasetId, "logic-run-history:project-one");
      assert.equal((kernel.activeView as JsonObject).transactionId, "logic-run:write-confirmed");
      assert.equal((kernel.activeView as JsonObject).rowCount, 6);
      assert.deepEqual(activeViewScope, {
        projectId: "project-one",
        resourceId: undefined,
        organizationId: "org-logic-write",
        spaceId: "space-logic-write"
      });
    }, authService("member_user", "member-user", {
      sessionOrganizationId: "org-logic-write",
      sessionSpaceId: "space-logic-write",
      principalPermissions: [PLATFORM_PERMISSION_LOGIC_RUN]
    }), projectService("member", "member_user"));
  });

  it("publishes a read-only API-named Function through the Ontology query gateway", async () => {
    let routedRequest: LogicFunctionRunRequest | undefined;
    const query: LogicFunctionDefinition = {
      ...logicDefinition(),
      apiName: "getSupportScore",
      outputs: [{ id: "score", label: { default: "Score" }, type: "integer", required: true }],
      projectBinding: {
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: "runtime-logic"
      },
      publication: {
        ontologySpaceId: "ontology-main",
        objectTypeIds: [],
        surfaces: ["api"]
      }
    };
    const service: PlatformLogicService = {
      ...logicService(),
      registry: async () => ({
        ok: true,
        generatedAt: "2026-07-28T00:00:00.000Z",
        version: "test",
        functions: [query],
        evalSuites: [],
        gaps: [],
        nextActions: []
      }),
      runFunction: async (request) => {
        routedRequest = request;
        return {
          ...logicRunResponse(request),
          run: {
            ...logicRunResponse(request).run,
            functionVersion: query.version,
            projectId: "project-one",
            resourceId: "resource-one",
            outputs: { score: 42 }
          }
        };
      }
    };
    await withLogicApi(service, async ({ request }) => {
      const response = await request(
        "/api/v2/ontologies/ontology-main/queries/getSupportScore/execute?projectId=project-one",
        {
          method: "POST",
          body: { parameters: { caseId: "case-one" } }
        }
      );
      assert.equal(response.status, 200);
      assert.equal(response.body.value, 42);
      assert.deepEqual(routedRequest?.input, { caseId: "case-one" });
      assert.equal(routedRequest?.mode, "read_only");
      assert.equal(routedRequest?.actor, "query_user");
      assert.equal(routedRequest?.organizationId, "org-query");
      assert.equal(routedRequest?.spaceId, "space-query");
    }, authService("query_user", "query-user", {
      sessionOrganizationId: "org-query",
      sessionSpaceId: "space-query",
      principalPermissions: [PLATFORM_PERMISSION_LOGIC_RUN]
    }), projectService("viewer", "query_user"));
  });

  it("returns a declared FunctionsResult unchanged through the Ontology query gateway", async () => {
    const query: LogicFunctionDefinition = {
      ...logicDefinition(),
      apiName: "getSupportScoreResult",
      returnsResult: true,
      errorTypes: [{ name: "CaseNotFound", valueType: "string" }],
      outputs: [{ id: "score", label: { default: "Score" }, type: "number", required: true }],
      projectBinding: {
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: "runtime-logic"
      },
      publication: {
        ontologySpaceId: "ontology-main",
        objectTypeIds: [],
        surfaces: ["api"]
      }
    };
    const service: PlatformLogicService = {
      ...logicService(),
      registry: async () => ({
        ok: true,
        generatedAt: "2026-07-28T00:00:00.000Z",
        version: "test",
        functions: [query],
        evalSuites: [],
        gaps: [],
        nextActions: []
      }),
      runFunction: async (request) => ({
        ...logicRunResponse(request),
        run: {
          ...logicRunResponse(request).run,
          status: "completed",
          functionVersion: query.version,
          projectId: "project-one",
          resourceId: "resource-one",
          outputs: {
            score: {
              type: "err",
              error: { name: "CaseNotFound", value: "case-one" }
            }
          }
        }
      })
    };

    await withLogicApi(service, async ({ request }) => {
      const response = await request(
        "/api/v2/ontologies/ontology-main/queries/getSupportScoreResult/execute?projectId=project-one",
        { method: "POST", body: { parameters: { caseId: "case-one" } } }
      );
      assert.equal(response.status, 200);
      assert.deepEqual(response.body.value, {
        type: "err",
        error: { name: "CaseNotFound", value: "case-one" }
      });
    }, authService("query_user", "query-user", {
      sessionOrganizationId: "org-query",
      sessionSpaceId: "space-query",
      principalPermissions: [PLATFORM_PERMISSION_LOGIC_RUN]
    }), projectService("viewer", "query_user"));
  });

  it("streams a published TypeScript v2 query over SSE before completion", async () => {
    const query: LogicFunctionDefinition = {
      ...logicDefinition(),
      apiName: "streamSupportUpdates",
      streaming: true,
      outputs: [{ id: "message", label: { default: "Message" }, type: "string", required: true }],
      runtime: {
        kind: "typescript_v2",
        deployment: "serverless",
        language: "typescript",
        supportsConfiguration: true,
        configurableResources: ["timeout", "memory"],
        isolated: true
      },
      projectBinding: {
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: "runtime-logic"
      },
      publication: {
        ontologySpaceId: "ontology-main",
        objectTypeIds: [],
        surfaces: ["api"]
      }
    };
    const service: PlatformLogicService = {
      ...logicService(),
      registry: async () => ({
        ok: true,
        generatedAt: "2026-07-28T00:00:00.000Z",
        version: "test",
        functions: [query],
        evalSuites: [],
        gaps: [],
        nextActions: []
      }),
      runFunction: async (request, options) => {
        await options?.onStreamChunk?.({ index: 0, value: "first" });
        await options?.onStreamChunk?.({ index: 1, value: "second" });
        return {
          ...logicRunResponse(request),
          run: {
            ...logicRunResponse(request).run,
            functionVersion: query.version,
            projectId: "project-one",
            resourceId: "resource-one",
            outputs: { message: ["first", "second"] }
          }
        };
      }
    };

    await withLogicApi(service, async ({ request }) => {
      const buffered = await request(
        "/api/v2/ontologies/ontology-main/queries/streamSupportUpdates/execute?projectId=project-one",
        { method: "POST", body: { parameters: { caseId: "case-one" } } }
      );
      assert.equal(buffered.status, 409);
      assert.match(String(buffered.body.error), /executeStreaming/);

      const response = await request(
        "/api/v2/ontologies/ontology-main/queries/streamSupportUpdates/executeStreaming?projectId=project-one",
        { method: "POST", body: { parameters: { caseId: "case-one" } } }
      );
      assert.equal(response.status, 200);
      assert.match(response.headers.get("content-type") ?? "", /text\/event-stream/);
      assert.ok(response.text.indexOf('"value":"first"') < response.text.indexOf('"value":"second"'));
      assert.match(response.text, /event: complete/);
      assert.match(response.text, new RegExp(`"functionVersion":"${query.version}"`));
    }, authService("query_user", "query-user", {
      sessionOrganizationId: "org-query",
      sessionSpaceId: "space-query",
      principalPermissions: [PLATFORM_PERMISSION_LOGIC_RUN]
    }), projectService("viewer", "query_user"));
  });

  it("refuses write-capable Functions on the Ontology query gateway", async () => {
    const query: LogicFunctionDefinition = {
      ...logicDefinition(),
      apiName: "unsafeQuery",
      actionBindings: [{
        actionTypeId: "action.write",
        mode: "execute",
        reviewPolicy: "none"
      }],
      publication: {
        ontologySpaceId: "ontology-main",
        objectTypeIds: [],
        surfaces: ["api"]
      }
    };
    const service: PlatformLogicService = {
      ...logicService(),
      registry: async () => ({
        ok: true,
        generatedAt: "2026-07-28T00:00:00.000Z",
        version: "test",
        functions: [query],
        evalSuites: [],
        gaps: [],
        nextActions: []
      })
    };
    await withLogicApi(service, async ({ request }) => {
      const response = await request(
        "/api/v2/ontologies/ontology-main/queries/unsafeQuery/execute?projectId=project-one",
        { method: "POST", body: { parameters: {} } }
      );
      assert.equal(response.status, 409);
      assert.match(String(response.body.error), /read-only/);
    }, authService("query_user", "query-user", {
      principalPermissions: [PLATFORM_PERMISSION_LOGIC_RUN]
    }), projectService("viewer", "query_user"));
  });

  it("confirms Logic eval-suite write responses with the persisted DatasetKernel active view", async () => {
    let activeViewScope: Parameters<NonNullable<PlatformLogicService["runHistoryActiveView"]>>[0];
    let evalRunOptions: Parameters<PlatformLogicService["runEvalSuite"]>[1];
    const service: PlatformLogicService = {
      ...logicService(),
      registry: async () => ({
        ok: true,
        generatedAt: "2026-06-04T00:00:00.000Z",
        version: "test",
        functions: [logicDefinition()],
        evalSuites: [{
          id: "logic.support.eval",
          functionId: "logic.support",
          title: { default: "Support eval" },
          status: "active",
          cases: 1,
          metrics: ["status"]
        }],
        gaps: [],
        nextActions: []
      }),
      runEvalSuite: async (_request, options): Promise<LogicEvalSuiteRunResponse> => {
        evalRunOptions = options;
        return {
          ok: true,
          evalRun: logicEvalRunRecord(),
          functionRuns: [logicRunRecord()]
        };
      },
      runHistoryActiveView: async (scope) => {
        activeViewScope = scope;
        return platformDatasetKernelActiveView({
          dataset: {
            datasetId: "logic-run-history:project-one",
            projectId: "project-one",
            resourceType: "logic-run-history"
          },
          viewId: "logic-run-history:active-view:logic-run-history:project-one",
          transactionId: "logic-eval-run:eval-confirmed",
          rowCount: 8,
          contentDigest: "confirmed-logic-eval-write-route",
          generatedAt: "2026-06-04T00:00:04.000Z"
        });
      }
    };

    await withLogicApi(service, async ({ request }) => {
      const response = await request("/api/logic/eval-runs?projectId=project-one", {
        method: "POST",
        body: {
          suiteId: "logic.support.eval"
        }
      });
      const kernel = response.body.kernel as JsonObject;

      assert.equal(response.status, 200);
      assert.equal((kernel.dataset as JsonObject).datasetId, "logic-run-history:project-one");
      assert.equal((kernel.activeView as JsonObject).transactionId, "logic-eval-run:eval-confirmed");
      assert.equal((kernel.activeView as JsonObject).rowCount, 8);
      assert.equal(evalRunOptions?.principal?.id, "member_user");
      assert.equal(evalRunOptions?.principal?.source, "verified_session");
      assert.equal(evalRunOptions?.objectAccess?.projectId, "project-one");
      assert.equal(evalRunOptions?.objectAccess?.principal?.id, "member_user");
      assert.deepEqual(activeViewScope, {
        projectId: "project-one",
        resourceId: undefined,
        organizationId: "org-logic-eval",
        spaceId: "space-logic-eval"
      });
    }, authService("member_user", "member-user", {
      sessionOrganizationId: "org-logic-eval",
      sessionSpaceId: "space-logic-eval",
      principalPermissions: [PLATFORM_PERMISSION_LOGIC_RUN]
    }), projectService("member", "member_user"));
  });

  it("uses the authenticated session user as the logic run actor", async () => {
    let routedActor: string | undefined;
    let routedCredentialActor: unknown;
    let routedTenant: { organizationId?: string; spaceId?: string } = {};
    const service: PlatformLogicService = {
      ...logicService(),
      runFunction: async (request): Promise<LogicFunctionRunResponse> => {
        routedActor = request.actor;
        routedCredentialActor = request.credentialActor;
        routedTenant = {
          organizationId: request.organizationId,
          spaceId: request.spaceId
        };
        return logicRunResponse(request);
      }
    };

    await withLogicApi(service, async ({ request }) => {
      const response = await request("/api/logic/runs?projectId=project-one", {
        method: "POST",
        body: {
          functionId: "logic.support",
          input: { query: "test" },
          actor: "spoofed-user",
          credentialActor: {
            userId: "spoofed-user",
            username: "spoofed"
          },
          organizationId: "org-spoofed",
          spaceId: "space-spoofed",
          dryRun: true
        }
      });

      assert.equal(response.status, 200);
      assert.equal(routedActor, "user_session");
      assert.deepEqual(routedCredentialActor, {
        userId: "user_session",
        username: "session-user",
        displayName: "Session User",
        organizationId: "org-logic-active",
        spaceId: "space-logic-active",
        teamId: "ops-team",
        teamIds: ["ops-team", "planning-team"]
      });
      assert.deepEqual(routedTenant, {
        organizationId: "org-logic-active",
        spaceId: "space-logic-active"
      });
      assert.equal((response.body.run as JsonObject).actor, "user_session");
      const kernel = response.body.kernel as JsonObject;
      assert.equal(kernel.contractVersion, "2026-06-22");
      assert.equal((kernel.dataset as JsonObject).datasetId, "logic-run-history:project-one");
      assert.equal(((kernel.lineage as JsonObject).upstream as JsonObject[])[0]?.provider, "logic_run_history");
    }, authService("user_session", "session-user", {
      organizationId: "org-logic",
      defaultSpaceId: "space-logic",
      sessionOrganizationId: "org-logic-active",
      sessionSpaceId: "space-logic-active",
      groups: ["ops-team", "ops-team", "planning-team", ""],
      principalPermissions: [PLATFORM_PERMISSION_LOGIC_RUN]
    }), projectService("member", "user_session"));
  });

  it("mints a server-owned project principal for project-scoped Logic runs", async () => {
    const definition = projectScopedLogicDefinition();
    let routedRequest: LogicFunctionRunRequest | undefined;
    let routedOptions: Parameters<PlatformLogicService["runFunction"]>[1];
    const service: PlatformLogicService = {
      ...logicService(),
      registry: async () => ({
        ok: true,
        generatedAt: "2026-08-23T12:00:00.000Z",
        version: "test",
        functions: [definition],
        evalSuites: [],
        gaps: [],
        nextActions: []
      }),
      getFunction: async () => definition,
      runFunction: async (request, options) => {
        routedRequest = request;
        routedOptions = options;
        return logicRunResponse(request);
      }
    };

    await withLogicApi(service, async ({ request }) => {
      const response = await request("/api/logic/runs?projectId=project-one", {
        method: "POST",
        body: { functionId: definition.id, input: {}, dryRun: true }
      });

      assert.equal(response.status, 200);
      assert.equal(routedRequest?.actor, "project_initiator");
      assert.match(routedOptions?.principal?.id ?? "", /^project_runtime:/);
      assert.equal(routedOptions?.principal?.source, "function_runtime");
      assert.deepEqual(routedOptions?.principal?.groups, []);
      assert.deepEqual(routedOptions?.principal?.permissions, []);
      assert.equal(routedOptions?.projectCredential?.projectId, "project-one");
      assert.equal(routedOptions?.projectCredential?.principalId, routedOptions?.principal?.id);
      assert.deepEqual(routedOptions?.projectCredential?.importedResourceIds, ["repository-one"]);
      assert.deepEqual(routedOptions?.objectAccess?.datasourceAccess?.projectIds, ["project-one"]);
    }, authService("project_initiator", "project-initiator", {
      groups: ["sensitive-users"],
      principalPermissions: [PLATFORM_PERMISSION_LOGIC_RUN],
      sessionOrganizationId: "org-project-runtime",
      sessionSpaceId: "space-project-runtime"
    }), projectService("member", "project_initiator"));
  });

  it("issues a signed project scope to deployed project-scoped Functions", async () => {
    const definition = deployedProjectScopedLogicDefinition();
    let routedOptions: Parameters<PlatformLogicService["runFunction"]>[1];
    const service: PlatformLogicService = {
      ...logicService(),
      getFunction: async () => definition,
      runFunction: async (request, options) => {
        routedOptions = options;
        return logicRunResponse(request);
      }
    };

    await withLogicApi(service, async ({ request }) => {
      const response = await request("/api/logic/runs?projectId=project-one", {
        method: "POST",
        body: { functionId: definition.id, input: {}, dryRun: true }
      });

      assert.equal(response.status, 200);
      assert.equal(routedOptions?.projectCredential?.projectId, "project-one");
      const accessToken = routedOptions?.brokerClient?.accessToken;
      assert.ok(accessToken);
      const claims = JSON.parse(Buffer.from(accessToken.split(".")[1]!, "base64url").toString("utf8")) as JsonObject;
      assert.equal(claims.functionId, definition.id);
      assert.equal(claims.org, "org-project-runtime");
      assert.equal(claims.space, "space-project-runtime");
      assert.deepEqual(claims.projectScope, {
        kind: "project_scope",
        projectId: "project-one",
        principalId: routedOptions?.principal?.id
      });
    }, authService("project_initiator", "project-initiator", {
      principalPermissions: [PLATFORM_PERMISSION_LOGIC_RUN],
      sessionOrganizationId: "org-project-runtime",
      sessionSpaceId: "space-project-runtime"
    }), projectService("member", "project_initiator"));
  });

  it("allows project viewers to execute published Logic functions", async () => {
    let runCalled = false;
    const service: PlatformLogicService = {
      ...logicService(),
      runFunction: async (request): Promise<LogicFunctionRunResponse> => {
        runCalled = true;
        return logicRunResponse(request);
      }
    };

    await withLogicApi(service, async ({ request }) => {
      const read = await request("/api/logic/functions?projectId=project-one");
      assert.equal(read.status, 200);

      const viewerRun = await request("/api/logic/runs?projectId=project-one", {
        method: "POST",
        body: {
          functionId: "logic.support",
          input: { query: "test" }
        }
      });
      assert.equal(viewerRun.status, 200);
      assert.equal((viewerRun.body.run as JsonObject).actor, "viewer_user");
      assert.equal(runCalled, true);
    }, authService("viewer_user", "viewer-user", {
      principalPermissions: [PLATFORM_PERMISSION_LOGIC_RUN]
    }), projectService("viewer", "viewer_user"));

    await withLogicApi(service, async ({ request }) => {
      const response = await request("/api/logic/runs?projectId=project-one", {
        method: "POST",
        body: {
          functionId: "logic.support",
          input: { query: "test" }
        }
      });
      assert.equal(response.status, 200);
      assert.equal((response.body.run as JsonObject).actor, "member_user");
    }, authService("member_user", "member-user", {
      principalPermissions: [PLATFORM_PERMISSION_LOGIC_RUN]
    }), projectService("member", "member_user"));
  });

  it("blocks a cached published Function after its repository resource is deleted", async () => {
    let runCalled = false;
    const definition: LogicFunctionDefinition = {
      ...logicDefinition(),
      projectBinding: {
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: "runtime-logic"
      }
    };
    const service: PlatformLogicService = {
      ...logicService(),
      getFunction: async (functionId) => functionId === definition.id ? definition : null,
      runFunction: async (request) => {
        runCalled = true;
        return logicRunResponse(request);
      }
    };

    await withLogicApi(service, async ({ request }) => {
      const response = await request("/api/logic/runs?projectId=project-one", {
        method: "POST",
        body: { functionId: definition.id, input: {} }
      });
      assert.equal(response.status, 404);
      assert.equal(response.body.error, "logic function not found in requested project scope");
      assert.equal(runCalled, false);
    }, authService("viewer_user", "viewer-user", {
      principalPermissions: [PLATFORM_PERMISSION_LOGIC_RUN]
    }), projectService("viewer", "viewer_user", "deleted"));
  });

  it("rejects scoped Logic access for non-members before reading the registry", async () => {
    let registryCalled = false;
    const service: PlatformLogicService = {
      ...logicService(),
      registry: async () => {
        registryCalled = true;
        return logicService().registry();
      }
    };

    await withLogicApi(service, async ({ request }) => {
      const response = await request("/api/logic/functions?projectId=project-one");
      assert.equal(response.status, 403);
      assert.equal(response.body.error, "logic project access is forbidden");
      assert.equal(registryCalled, false);
    }, authService("outsider_user"), projectService("viewer", "viewer_user"));
  });

  it("requires authentication before running logic when auth is configured", async () => {
    let called = false;
    const service: PlatformLogicService = {
      ...logicService(),
      runFunction: async (request): Promise<LogicFunctionRunResponse> => {
        called = true;
        return logicRunResponse(request);
      }
    };

    await withLogicApi(service, async ({ request }) => {
      const response = await request("/api/logic/runs", {
        method: "POST",
        body: {
          functionId: "logic.support",
          input: { query: "test" }
        }
      });

      assert.equal(response.status, 401);
      assert.equal(response.body.error, "authentication required");
      assert.equal(called, false);
    }, unauthenticatedAuthService());
  });

  it("blocks logic runs without logic run permission", async () => {
    let called = false;
    const service: PlatformLogicService = {
      ...logicService(),
      runFunction: async (request): Promise<LogicFunctionRunResponse> => {
        called = true;
        return logicRunResponse(request);
      }
    };

    await withLogicApi(service, async ({ request }) => {
      const response = await request("/api/logic/runs", {
        method: "POST",
        body: {
          functionId: "logic.support",
          input: { query: "test" }
        }
      });

      assert.equal(response.status, 403);
      assert.equal(response.body.error, "logic runs require logic run permission");
      assert.equal(called, false);
    }, authService("member_user", "member-user"), projectService("member", "member_user"));
  });

  it("applies application manifest restrictions before Logic execution", async () => {
    let runCalled = false;
    const service: PlatformLogicService = {
      ...logicService(),
      runFunction: async (request): Promise<LogicFunctionRunResponse> => {
        runCalled = true;
        return logicRunResponse(request);
      }
    };
    const authorizeToken: DeveloperApplicationService["authorizeToken"] = async (_token, requirement) => {
      assert.equal(requirement.operation, "logic.run");
      assert.equal(requirement.resources?.[0]?.id, "logic.support");
      throw new DeveloperApplicationError("application token resource is not allowed", 403, "APPLICATION_RESOURCE_FORBIDDEN");
    };
    await withLogicApi(service, async ({ request }) => {
      const response = await request("/api/logic/runs?projectId=project-one", {
        method: "POST",
        headers: { "X-Foundry-Application-Token": "fat1.restricted.signature" },
        body: { functionId: "logic.support", input: { query: "test" } }
      });
      assert.equal(response.status, 403);
      assert.equal(response.body.code, "APPLICATION_RESOURCE_FORBIDDEN");
      assert.equal(runCalled, false);
    }, authService("member_user", "member-user", {
      principalPermissions: [PLATFORM_PERMISSION_LOGIC_RUN]
    }), projectService("member", "member_user"), {
      authorizeToken
    } as unknown as DeveloperApplicationService);
  });

  it("updates function publication surfaces through a scoped management route", async () => {
    let current: LogicFunctionDefinition = {
      ...logicDefinition(),
      projectBinding: {
        projectId: "project-one",
        resourceId: "logic-resource-one",
        resourceType: "runtime-logic"
      },
      publication: {
        ontologySpaceId: "project-one",
        objectTypeIds: [],
        surfaces: ["api", "agent_tool", "mcp_server"]
      }
    };
    let routedActor = "";
    const service: PlatformLogicService = {
      ...logicService(),
      getFunction: async (functionId) => functionId === current.id ? current : null,
      updateFunctionPublicationSurfaces: async (functionId, surfaces, options) => {
        assert.equal(functionId, current.id);
        routedActor = options?.actor ?? "";
        assert.equal(options?.filters?.projectId, "project-one");
        current = {
          ...current,
          publication: {
            ...current.publication!,
            surfaces
          }
        };
        return current;
      }
    };

    await withLogicApi(service, async ({ request }) => {
      const response = await request("/api/logic/functions/logic.support/publication-surfaces?projectId=project-one", {
        method: "PATCH",
        body: {
          surfaces: ["api", "agent_tool"]
        }
      });

      assert.equal(response.status, 200);
      assert.equal(routedActor, "manager_user");
      assert.deepEqual(((response.body.function as JsonObject).publication as JsonObject).surfaces, ["api", "agent_tool"]);
    }, authService("manager_user", "manager-user", {
      principalPermissions: [PLATFORM_PERMISSION_LOGIC_MANAGE]
    }), projectService("member", "manager_user"));
  });

  it("lists only the evaluators implemented for a project-scoped Function", async () => {
    const definition: LogicFunctionDefinition = {
      ...logicDefinition(),
      tags: ["source-neutral"],
      projectBinding: {
        projectId: "project-one",
        resourceId: "logic-resource-one",
        resourceType: "runtime-logic"
      }
    };
    const service: PlatformLogicService = {
      ...logicService(),
      getFunction: async (functionId) => functionId === definition.id ? definition : null
    };

    await withLogicApi(service, async ({ request }) => {
      const response = await request(
        "/api/logic/evaluators?projectId=project-one&functionId=logic.support"
      );

      assert.equal(response.status, 200);
      assert.equal(response.body.functionId, "logic.support");
      assert.deepEqual((response.body.evaluators as JsonObject[]).map((item) => item.id), [
        "exact_match",
        "exact_boolean_match",
        "exact_boolean_array_match",
        "exact_string_match",
        "exact_string_array_match",
        "regex_match",
        "levenshtein_distance",
        "string_length",
        "keyword_checker",
        "exact_numeric_match",
        "exact_numeric_array_match",
        "integer_range",
        "floating_point_range",
        "temporal_range",
        "object_set_contains",
        "object_set_size_range",
        "completes_read_only",
        "does_not_require_source_connector"
      ]);
    }, authService("member_user", "member-user"), projectService("member", "member_user"));
  });

  it("lists project-scoped immutable Function versions through the management route", async () => {
    const version: LogicFunctionVersionRecord = {
      functionId: "logic.support",
      familyId: "logic.support",
      version: "0.1.0",
      definition: logicDefinition(),
      publishedAt: "2026-06-04T00:00:00.000Z",
      publishedBy: "member_user"
    };
    let receivedScope: unknown;
    const service: PlatformLogicService = {
      ...logicService(),
      listFunctionVersions: async (_functionId, filters) => {
        receivedScope = filters;
        return [version];
      }
    };

    await withLogicApi(service, async ({ request }) => {
      const response = await request("/api/logic/functions/logic.support/versions?projectId=project-one");
      assert.equal(response.status, 200);
      assert.deepEqual(response.body.versions, [version]);
      assert.deepEqual(receivedScope, {
        projectId: "project-one",
        actor: "member_user",
        organizationId: "org-logic-version",
        spaceId: "space-logic-version"
      });
    }, authService("member_user", "member-user", {
      sessionOrganizationId: "org-logic-version",
      sessionSpaceId: "space-logic-version"
    }), projectService("member", "member_user"));
  });

  it("updates function runtime configuration through a scoped management route", async () => {
    let current: LogicFunctionDefinition = {
      ...logicDefinition(),
      version: "1.2.3",
      projectBinding: {
        projectId: "project-one",
        resourceId: "logic-resource-one",
        resourceType: "runtime-logic"
      }
    };
    let routedActor = "";
    const service: PlatformLogicService = {
      ...logicService(),
      getFunction: async (functionId) => functionId === current.id ? current : null,
      updateFunctionRuntimeConfiguration: async (functionId, configuration, options) => {
        assert.equal(functionId, current.id);
        routedActor = options?.actor ?? "";
        assert.equal(options?.filters?.projectId, "project-one");
        current = {
          ...current,
          runtimeConfiguration: {
            ...configuration,
            updatedAt: "2026-06-19T00:00:00.000Z",
            updatedBy: options?.actor
          }
        };
        return current;
      }
    };

    await withLogicApi(service, async ({ request }) => {
      const response = await request("/api/logic/functions/logic.support/runtime-configuration?projectId=project-one", {
        method: "PATCH",
        body: {
          timeoutMs: 120000,
          memoryMb: 1024,
          concurrency: 4,
          retryCount: 2
        }
      });

      assert.equal(response.status, 200);
      assert.equal(routedActor, "manager_user");
      assert.deepEqual((response.body.function as JsonObject).runtimeConfiguration, {
        timeoutMs: 120000,
        memoryMb: 1024,
        concurrency: 4,
        retryCount: 2,
        source: "version_override",
        updatedAt: "2026-06-19T00:00:00.000Z",
        updatedBy: "manager_user"
      });
    }, authService("manager_user", "manager-user", {
      principalPermissions: [PLATFORM_PERMISSION_LOGIC_MANAGE]
    }), projectService("member", "manager_user"));
  });

  it("publishes a governed rollback release through the scoped management route", async () => {
    let routedActor = "";
    let routedReason = "";
    const definition = {
      ...logicDefinition(),
      projectBinding: {
        projectId: "project-one",
        resourceId: "logic-resource-one",
        resourceType: "runtime-logic"
      }
    };
    const rollbackDraft: LogicDraftRecord = {
      draftId: "support-draft",
      projectId: "project-one",
      resourceId: "logic-resource-one",
      status: "publish_ready",
      title: definition.title,
      definition: { ...definition, version: "1.1.1" },
      config: {},
      inputDrafts: {},
      validationProblems: [],
      createdBy: "release-manager",
      createdAt: "2026-07-28T00:00:00.000Z",
      updatedAt: "2026-07-28T00:00:00.000Z",
      publishedFunctionId: definition.id,
      publishedAt: "2026-07-28T00:00:00.000Z",
      publishedBy: "release-manager"
    };
    const service: PlatformLogicService = {
      ...logicService(),
      getFunction: async (functionId) => functionId === definition.id ? definition : null,
      rollbackFunctionVersion: async (functionId, request, actor, filters) => {
        assert.equal(functionId, definition.id);
        assert.equal(request.sourceVersion, "1.0.0");
        assert.equal(request.targetVersion, "1.1.1");
        assert.equal(filters?.projectId, "project-one");
        routedActor = actor;
        routedReason = request.reason;
        return {
          ok: true,
          generatedAt: "2026-07-28T00:00:00.000Z",
          draft: rollbackDraft
        };
      }
    };

    await withLogicApi(service, async ({ request }) => {
      const response = await request(
        "/api/logic/functions/logic.support/versions/rollback?projectId=project-one",
        {
          method: "POST",
          body: {
            sourceVersion: "1.0.0",
            targetVersion: "1.1.1",
            reason: "Regression in 1.1.0"
          }
        }
      );

      assert.equal(response.status, 200);
      assert.equal(routedActor, "manager_user");
      assert.equal(routedReason, "Regression in 1.1.0");
      assert.equal(response.body.sourceVersion, "1.0.0");
      assert.equal(response.body.targetVersion, "1.1.1");
    }, authService("manager_user", "manager-user", {
      principalPermissions: [PLATFORM_PERMISSION_LOGIC_MANAGE]
    }), projectService("member", "manager_user"));
  });

  it("saves and stops a scoped repository deployment through management routes", async () => {
    const definition = {
      ...logicDefinition(),
      projectBinding: {
        projectId: "project-one",
        resourceId: "logic-resource-one",
        resourceType: "runtime-logic"
      }
    };
    const calls: string[] = [];
    const deployment: LogicFunctionDeploymentRecord = {
      deploymentId: "function-deployment-one",
      repositoryId: "repository-one",
      buildId: "build-one",
      artifactSha256: "d".repeat(64),
      functionVersions: { [definition.id]: "1.0.0" },
      configuration: {
        cpuCores: 2,
        gpuCount: 0,
        memoryMb: 4_096,
        minReplicas: 1,
        maxReplicas: 3,
        environment: [{ name: "API_TOKEN", secretRef: "secret/functions/api-token" }]
      },
      desiredState: "running",
      observedState: "running",
      revision: 1,
      runtimeId: "runtime-one",
      replicas: 1,
      createdAt: "2026-07-28T00:00:00.000Z",
      createdBy: "manager_user",
      updatedAt: "2026-07-28T00:00:01.000Z",
      updatedBy: "manager_user"
    };
    const service: PlatformLogicService = {
      ...logicService(),
      getFunction: async (functionId) => functionId === definition.id ? definition : null,
      saveFunctionDeployment: async (functionId, request, actor, filters) => {
        calls.push(`save:${functionId}:${actor}:${filters?.projectId}`);
        assert.equal(request.version, "1.0.0");
        assert.equal(request.start, true);
        assert.equal(request.configuration.environment[0]?.secretRef, "secret/functions/api-token");
        return deployment;
      },
      stopFunctionDeployment: async (functionId, actor, filters) => {
        calls.push(`stop:${functionId}:${actor}:${filters?.projectId}`);
        return {
          ...deployment,
          desiredState: "stopped",
          observedState: "stopped",
          replicas: 0
        };
      }
    };

    await withLogicApi(service, async ({ request }) => {
      const saved = await request(
        "/api/logic/functions/logic.support/deployment?projectId=project-one",
        {
          method: "PUT",
          body: {
            version: "1.0.0",
            start: true,
            configuration: deployment.configuration
          }
        }
      );
      const stopped = await request(
        "/api/logic/functions/logic.support/deployment/stop?projectId=project-one",
        { method: "POST", body: {} }
      );

      assert.equal(saved.status, 200);
      assert.equal((saved.body.deployment as JsonObject).observedState, "running");
      assert.equal(stopped.status, 200);
      assert.equal((stopped.body.deployment as JsonObject).observedState, "stopped");
      assert.deepEqual(calls, [
        "save:logic.support:manager_user:project-one",
        "stop:logic.support:manager_user:project-one"
      ]);
    }, authService("manager_user", "manager-user", {
      principalPermissions: [PLATFORM_PERMISSION_LOGIC_MANAGE]
    }), projectService("member", "manager_user"));
  });

  it("returns scoped persisted Function monitoring metrics", async () => {
    const service: PlatformLogicService = {
      ...logicService(),
      functionMonitoring: async (functionId, from, to) => ({
        functionId,
        from,
        to,
        runs: 3,
        completed: 1,
        failures: 2,
        userFacingFailures: 1,
        nonUserFacingFailures: 1,
        durationP95Ms: 290,
        lastRunAt: "2026-07-25T00:00:00.000Z",
        versions: [{
          version: "0.1.0",
          runs: 3,
          failures: 2,
          userFacingFailures: 1,
          nonUserFacingFailures: 1,
          durationP95Ms: 290
        }]
      })
    };

    await withLogicApi(service, async ({ request }) => {
      const response = await request(
        "/api/logic/functions/logic.support/monitoring?projectId=project-one&from=2026-07-24T00%3A00%3A00.000Z&to=2026-07-26T00%3A00%3A00.000Z"
      );
      assert.equal(response.status, 200);
      assert.equal((response.body.monitoring as JsonObject).runs, 3);
      assert.equal((response.body.monitoring as JsonObject).userFacingFailures, 1);
    }, authService("viewer_user", "viewer-user"), projectService("viewer", "viewer_user"));
  });

  it("creates and lists Function monitoring rules through management routes", async () => {
    let storedTitle = "";
    let storedScope: LogicFunctionMonitorUpsertRequest["scope"];
    const service: PlatformLogicService = {
      ...logicService(),
      listFunctionMonitors: async () => ({
        monitors: storedTitle ? [{
          monitorId: "monitor-one",
          functionId: "logic.support",
          projectId: "project-one",
          resourceId: "resource-one",
          title: storedTitle,
          rules: [{
            ruleId: "failures",
            kind: "failures",
            threshold: 1,
            windowMinutes: 60,
            severity: "critical",
            enabled: true
          }],
          createdAt: "2026-07-25T00:00:00.000Z",
          createdBy: "manager_user",
          updatedAt: "2026-07-25T00:00:00.000Z",
          updatedBy: "manager_user"
        }] : [],
        alerts: []
      }),
      upsertFunctionMonitor: async (request, actor) => {
        storedTitle = request.title;
        storedScope = request.scope;
        return {
          monitorId: "monitor-one",
          functionId: request.functionId,
          projectId: "project-one",
          resourceId: "resource-one",
          title: request.title,
          rules: request.rules,
          createdAt: "2026-07-25T00:00:00.000Z",
          createdBy: actor,
          updatedAt: "2026-07-25T00:00:00.000Z",
          updatedBy: actor
        };
      }
    };

    await withLogicApi(service, async ({ request }) => {
      const created = await request("/api/logic/functions/logic.support/monitoring/monitors?projectId=project-one", {
        method: "POST",
        body: {
          functionId: "ignored-by-route",
          title: "Production reliability",
          scope: {
            kind: "workshop",
            projectId: "project-one",
            resourceId: "workshop-one"
          },
          rules: [{
            ruleId: "failures",
            kind: "failures",
            threshold: 1,
            windowMinutes: 60,
            severity: "critical",
            enabled: true
          }]
        }
      });
      assert.equal(created.status, 200);
      assert.equal((created.body.monitor as JsonObject).functionId, "logic.support");
      assert.deepEqual(storedScope, {
        kind: "workshop",
        projectId: "project-one",
        resourceId: "workshop-one"
      });

      const listed = await request("/api/logic/functions/logic.support/monitoring/monitors?projectId=project-one");
      assert.equal(listed.status, 200);
      assert.equal((listed.body.monitors as unknown[]).length, 1);
    }, authService("manager_user", "manager-user", {
      principalPermissions: [PLATFORM_PERMISSION_LOGIC_MANAGE]
    }), projectService("member", "manager_user"));
  });

  it("reconciles Function monitor alert state through a management route", async () => {
    let reconciled = false;
    const service: PlatformLogicService = {
      ...logicService(),
      reconcileFunctionMonitors: async () => {
        reconciled = true;
        return [];
      },
      listFunctionMonitors: async () => ({ monitors: [], alerts: [] })
    };
    await withLogicApi(service, async ({ request }) => {
      const response = await request("/api/logic/functions/logic.support/monitoring/reconcile?projectId=project-one", {
        method: "POST"
      });
      assert.equal(response.status, 200);
      assert.equal(reconciled, true);
    }, authService("manager_user", "manager-user", {
      principalPermissions: [PLATFORM_PERMISSION_LOGIC_MANAGE]
    }), projectService("member", "manager_user"));
  });

  it("lets a project reader subscribe themselves to Function monitor alerts", async () => {
    let subscribedUser = "";
    const service: PlatformLogicService = {
      ...logicService(),
      upsertFunctionAlertSubscription: async (request, userId) => {
        subscribedUser = userId;
        return {
          subscriptionId: "subscription-one",
          functionId: request.functionId,
          monitorId: request.monitorId,
          userId,
          enabled: request.enabled,
          minimumSeverity: request.minimumSeverity ?? "warning",
          notifyOn: request.notifyOn ?? ["opened", "resolved"],
          createdAt: "2026-07-25T00:00:00.000Z",
          updatedAt: "2026-07-25T00:00:00.000Z"
        };
      }
    };
    await withLogicApi(service, async ({ request }) => {
      const response = await request(
        "/api/logic/functions/logic.support/monitoring/subscriptions?projectId=project-one",
        {
          method: "POST",
          body: {
            functionId: "ignored-by-route",
            monitorId: "monitor-one",
            enabled: true
          }
        }
      );
      assert.equal(response.status, 200);
      assert.equal((response.body.subscription as JsonObject).functionId, "logic.support");
      assert.equal(subscribedUser, "viewer_user");
    }, authService("viewer_user", "viewer-user"), projectService("viewer", "viewer_user"));
  });

  it("binds the warm Function broker callback to runtime identity and tenant scope", async () => {
    let tenant: Record<string, unknown> | undefined;
    let brokerRequest: unknown;
    const code = {
      forTenant: (scope: Record<string, unknown>) => {
        tenant = scope;
        return {
          builds: {
            getBuild: async () => ({
              artifact: {
                sha256: "a".repeat(64),
                ontologyImports: {
                  objectTypes: [{
                    id: "expense",
                    properties: [
                      { id: "departmentName", type: "string" },
                      { id: "amount", type: "double" }
                    ]
                  }]
                }
              }
            }),
            executeFunctionRuntimeBroker: async (
              buildId: string,
              artifactSha256: string,
              request: unknown,
              actor?: string
            ) => {
              brokerRequest = { buildId, artifactSha256, request, actor };
              return { status: 200, body: { temperature: 31 } };
            }
          }
        };
      }
    } as unknown as PlatformCodeService;
    let aggregationCall: unknown;
    const objects = {
      aggregate: async (aggregation: unknown, access: unknown) => {
        aggregationCall = { aggregation, access };
        return {
          ok: true,
          kind: "object_aggregation",
          objectTypeId: "expense",
          totalObjects: 2,
          buckets: []
        };
      }
    } as unknown as PlatformObjectService;
    const token = functionRuntimeToken("logic.support");
    await withLogicApi(logicService(), async ({ request }) => {
      const accepted = await request("/api/logic/runtime-broker", {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: {
          functionId: "logic.support",
          buildId: "build-one",
          artifactSha256: "a".repeat(64),
          kind: "sourceHttp",
          sourceId: "weather-source",
          request: { url: "https://weather.example.test/current" }
        }
      });
      assert.equal(accepted.status, 200);
      assert.deepEqual(tenant, {
        organizationId: "org-runtime",
        spaceId: "space-runtime"
      });
      assert.deepEqual(brokerRequest, {
        buildId: "build-one",
        artifactSha256: "a".repeat(64),
        request: {
          kind: "sourceHttp",
          sourceId: "weather-source",
          request: { url: "https://weather.example.test/current" }
        },
        actor: "runtime_user"
      });
      const aggregated = await request("/api/logic/runtime-broker", {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: {
          functionId: "logic.support",
          buildId: "build-one",
          artifactSha256: "a".repeat(64),
          kind: "objectAggregate",
          objectTypeId: "expense",
          aggregation: {
            groupBy: {
              kind: "values",
              propertyId: "departmentName",
              selection: "top"
            },
            metric: {
              operation: "sum",
              propertyId: "amount"
            }
          }
        }
      });
      assert.equal(aggregated.status, 200);
      assert.deepEqual(aggregationCall, {
        aggregation: {
          objectTypeId: "expense",
          groupBy: {
            kind: "values",
            propertyId: "departmentName",
            selection: "top"
          },
          metric: {
            operation: "sum",
            propertyId: "amount"
          },
          limit: 1000
        },
        access: {
          organizationId: "org-runtime",
          spaceId: "space-runtime",
          mode: "read",
          principal: {
            id: "runtime_user",
            displayName: "Session User",
            roles: [],
            groups: [],
            permissions: [],
            source: "function_runtime"
          }
        }
      });

      const rejected = await request("/api/logic/runtime-broker", {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: {
          functionId: "logic.other",
          buildId: "build-one",
          artifactSha256: "a".repeat(64),
          kind: "sourceHttp",
          sourceId: "weather-source",
          request: { url: "https://weather.example.test/current" }
        }
      });
      assert.equal(rejected.status, 403);
    }, authService("runtime_user", "runtime-user", {
      principalSource: "function_runtime",
      sessionOrganizationId: "org-runtime",
      sessionSpaceId: "space-runtime"
    }), undefined, undefined, code, objects);
  });

  it("revalidates Project authority before a deployed Function Object callback", async () => {
    const definition = deployedProjectScopedLogicDefinition();
    const principalId = "project_runtime:org-runtime:space-runtime:project-one";
    const token = functionRuntimeToken(definition.id, {
      kind: "project_scope",
      projectId: "project-one",
      principalId
    });
    const code = {
      forTenant: () => ({
        builds: {
          getBuild: async () => ({
            artifact: {
              sha256: "a".repeat(64),
              ontologyImports: {
                objectTypes: [{
                  id: "expense",
                  properties: [
                    { id: "departmentName", type: "string" },
                    { id: "amount", type: "double" }
                  ]
                }, {
                  id: "department",
                  properties: [{ id: "name", type: "string" }]
                }],
                linkTypes: [{
                  id: "expense-department",
                  fromObjectTypeId: "expense",
                  toObjectTypeId: "department"
                }]
              }
            }
          })
        }
      })
    } as unknown as PlatformCodeService;
    let aggregationAccess: unknown;
    let queryCall: unknown;
    let traversalCall: unknown;
    const objects = {
      query: async (query: unknown, access: unknown, options: unknown) => {
        queryCall = { query, access, options };
        return {
          ok: true,
          kind: "object_query",
          generatedAt: "2026-08-24T00:00:00.000Z",
          total: 1,
          items: [],
          page: { limit: 20, nextCursor: null }
        };
      },
      traverse: async (traversal: unknown, access: unknown) => {
        traversalCall = { traversal, access };
        return {
          ok: true,
          kind: "object_link_traversal",
          generatedAt: "2026-08-24T00:00:00.000Z",
          source: null,
          linkTypeId: "expense-department",
          direction: "outgoing",
          total: 0,
          objectIds: [],
          missingObjectIds: [],
          records: []
        };
      },
      aggregate: async (_aggregation: unknown, access: unknown) => {
        aggregationAccess = access;
        return {
          ok: true,
          kind: "object_aggregation",
          objectTypeId: "expense",
          totalObjects: 1,
          buckets: []
        };
      }
    } as unknown as PlatformObjectService;
    const service = {
      ...logicService(),
      getFunction: async (functionId: string) => functionId === definition.id ? definition : null
    } as PlatformLogicService;
    const auth = authService("project_initiator", "project-initiator", {
      principalSource: "function_runtime",
      sessionOrganizationId: "org-runtime",
      sessionSpaceId: "space-runtime",
      projectRuntime: { projectId: "project-one", principalId }
    });
    const requestBody = {
      functionId: definition.id,
      buildId: "build-one",
      artifactSha256: "a".repeat(64),
      kind: "objectAggregate",
      objectTypeId: "expense",
      aggregation: {
        groupBy: { kind: "values", propertyId: "departmentName", selection: "top" },
        metric: { operation: "sum", propertyId: "amount" }
      }
    } satisfies JsonObject;

    await withLogicApi(service, async ({ request }) => {
      const accepted = await request("/api/logic/runtime-broker", {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: requestBody
      });
      assert.equal(accepted.status, 200);
      const verifiedAt = ((aggregationAccess as JsonObject).datasourceAccess as JsonObject).verifiedAt;
      assert.equal(typeof verifiedAt, "string");
      assert.equal(Number.isFinite(Date.parse(verifiedAt as string)), true);
      ((aggregationAccess as JsonObject).datasourceAccess as JsonObject).verifiedAt = "verified-at";
      assert.deepEqual(aggregationAccess, {
        organizationId: "org-runtime",
        spaceId: "space-runtime",
        mode: "use",
        scope: "project",
        projectId: "project-one",
        resourceId: "repository-one",
        resourceType: "runtime-logic",
        principal: {
          id: principalId,
          displayName: "Project One project runtime",
          roles: [],
          groups: [],
          permissions: [],
          organizationIds: ["org-runtime"],
          markingIds: [],
          classificationIds: [],
          attributes: {
            organizationId: "org-runtime",
            spaceId: "space-runtime",
            projectId: "project-one",
            authority: "project_scope"
          },
          source: "function_runtime"
        },
        datasourceAccess: {
          source: "project_acl",
          projectIds: ["project-one"],
          verifiedAt: "verified-at"
        }
      });

      const queried = await request("/api/logic/runtime-broker", {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: {
          ...requestBody,
          kind: "objectQuery",
          request: {
            filters: { departmentName: "Operations" },
            limit: 500
          }
        }
      });
      assert.equal(queried.status, 200);
      assert.deepEqual((queryCall as JsonObject).query, {
        objectTypeId: "expense",
        filters: { departmentName: "Operations" },
        limit: 100,
        projectId: "project-one"
      });
      assert.deepEqual((queryCall as JsonObject).options, { maximumResponseRecords: 100 });

      const traversed = await request("/api/logic/runtime-broker", {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: {
          ...requestBody,
          kind: "objectTraverse",
          objectId: "expense-one",
          linkTypeId: "expense-department",
          direction: "outgoing",
          limit: 100
        }
      });
      assert.equal(traversed.status, 200);
      assert.deepEqual((traversalCall as JsonObject).traversal, {
        objectTypeId: "expense",
        objectId: "expense-one",
        linkTypeId: "expense-department",
        direction: "outgoing",
        limit: 100,
        projectId: "project-one"
      });

      const hiddenProperty = await request("/api/logic/runtime-broker", {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: {
          ...requestBody,
          kind: "objectQuery",
          request: { filters: { hiddenSalary: 1 } }
        }
      });
      assert.equal(hiddenProperty.status, 403);
    }, auth, projectService("member", "project_initiator"), undefined, code, objects);

    await withLogicApi(service, async ({ request }) => {
      const rejected = await request("/api/logic/runtime-broker", {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: requestBody
      });
      assert.equal(rejected.status, 409);
    }, auth, projectService("member", "project_initiator", "archived"), undefined, code, objects);
  });
});

function logicService(): PlatformLogicService {
  return {
    registry: async () => ({
      ok: true,
      generatedAt: "2026-06-04T00:00:00.000Z",
      version: "test",
      functions: [logicDefinition()],
      evalSuites: [],
      gaps: [],
      nextActions: []
    }),
    getFunction: async (functionId: string) => functionId === "logic.support" ? logicDefinition() : null,
    runFunction: async (request: LogicFunctionRunRequest) => logicRunResponse(request)
  } as unknown as PlatformLogicService;
}

function logicRunRecord(): LogicFunctionRunRecord {
  return {
    runId: "00000000-0000-4000-8000-000000000010",
    functionId: "logic.support",
    projectId: "project-one",
    resourceId: "resource-one",
    status: "completed",
    mode: "read_only",
    startedAt: "2026-06-04T00:00:00.000Z",
    completedAt: "2026-06-04T00:00:01.000Z",
    input: {},
    outputs: {},
    blocks: [],
    trace: [],
    problems: [],
    proposalRequired: false,
    audit: {
      toolCalls: 0,
      actionProposals: 0,
      llmBlocks: 0
    }
  };
}

function logicEvalRunRecord(): LogicEvalRunRecord {
  return {
    evalRunId: "00000000-0000-4000-8000-000000000020",
    suiteId: "logic.support.eval",
    functionId: "logic.support",
    projectId: "project-one",
    status: "passing",
    startedAt: "2026-06-04T00:00:00.000Z",
    completedAt: "2026-06-04T00:00:01.000Z",
    mode: "read_only",
    dryRun: false,
    cases: [{
      caseId: "case-one",
      title: "Case one",
      status: "passed",
      functionRunId: "00000000-0000-4000-8000-000000000010",
      metrics: { status: true },
      durationMs: 1,
      problems: []
    }],
    summary: {
      total: 1,
      passed: 1,
      failed: 0,
      blocked: 0,
      metrics: { status: { passed: 1, total: 1 } }
    },
    problems: []
  };
}

function logicRunResponse(request: LogicFunctionRunRequest): LogicFunctionRunResponse {
  return {
    ok: true,
    run: {
      runId: "00000000-0000-4000-8000-000000000001",
      functionId: request.functionId,
      status: "completed",
      mode: request.mode ?? "read_only",
      actor: request.actor,
      startedAt: "2026-06-04T00:00:00.000Z",
      completedAt: "2026-06-04T00:00:00.000Z",
      input: request.input,
      outputs: {},
      blocks: [],
      trace: [],
      problems: [],
      proposalRequired: false,
      audit: {
        toolCalls: 0,
        actionProposals: 0,
        llmBlocks: 0
      }
    }
  };
}

function logicDefinition(): LogicFunctionDefinition {
  return {
    id: "logic.support",
    title: "Support",
    description: "Support workflow",
    version: "0.1.0",
    status: "stable",
    inputs: [],
    outputs: [],
    blocks: [],
    toolBindings: [],
    actionBindings: [],
    ontologyBinding: {
      objectTypeIds: [],
      readPolicy: "current_user"
    },
    execution: {
      defaultMode: "read_only",
      allowedModes: ["read_only"],
      reviewPolicy: "none",
      auditLevel: "summary"
    },
    evalSuiteIds: [],
    tags: [],
    updatedAt: "2026-06-04T00:00:00.000Z"
  };
}

function projectScopedLogicDefinition(): LogicFunctionDefinition {
  const definition = logicDefinition();
  return {
    ...definition,
    execution: { ...definition.execution, scope: "project_scoped" },
    projectBinding: {
      projectId: "project-one",
      resourceId: "repository-one",
      resourceType: "runtime-logic"
    }
  };
}

function deployedProjectScopedLogicDefinition(): LogicFunctionDefinition {
  const definition = projectScopedLogicDefinition();
  return {
    ...definition,
    source: {
      kind: "code_repository",
      repositoryId: "repository-one",
      language: "typescript",
      artifact: {
        buildId: "build-one",
        artifactSha256: "d".repeat(64),
        entrypoint: "main.js"
      }
    },
    runtime: {
      kind: "typescript_v2",
      deployment: "deployed",
      language: "typescript",
      supportsConfiguration: true,
      configurableResources: ["timeout"],
      isolated: true
    }
  };
}

interface AuthServiceOptions {
  groups?: string[];
  principalPermissions?: string[];
  organizationId?: string;
  defaultSpaceId?: string;
  sessionOrganizationId?: string;
  sessionSpaceId?: string;
  principalSource?: "verified_session" | "function_runtime";
  projectRuntime?: { projectId: string; principalId: string };
}

function authService(userId: string, username = userId, options: AuthServiceOptions = {}): PlatformAuthService {
  return {
    currentSession: async () => ({
      ok: true,
      authenticated: true,
      user: {
        userId,
        username,
        displayName: "Session User",
        organizationId: options.organizationId ?? "org-logic-routes-test",
        defaultSpaceId: options.defaultSpaceId ?? "space-logic-routes-test",
        status: "active",
        roles: [],
        groups: options.groups ?? [],
        permissions: [],
        createdAt: "2026-06-04T00:00:00.000Z",
        updatedAt: "2026-06-04T00:00:00.000Z"
      },
      auth: {
        ok: true,
        kind: "platform_auth_status",
        mode: "required",
        configured: true,
        bootstrapRequired: false,
        loginRequired: true,
        devAdminBypass: false,
        passwordPolicy: {
          minLength: 6
        },
        sessions: {
          ttlSeconds: 28800,
          cookieName: "platform_identity_session"
        }
      },
      principal: {
        id: options.projectRuntime?.principalId ?? userId,
        displayName: "Session User",
        roles: [],
        groups: options.groups ?? [],
        permissions: options.projectRuntime ? [] : options.principalPermissions ?? [],
        ...(options.projectRuntime ? {
          attributes: {
            organizationId: options.sessionOrganizationId ?? options.organizationId ?? "org-logic-routes-test",
            spaceId: options.sessionSpaceId ?? options.defaultSpaceId ?? "space-logic-routes-test",
            projectId: options.projectRuntime.projectId,
            authority: "project_scope"
          }
        } : {}),
        source: options.principalSource ?? "verified_session"
      },
      session: {
        sessionId: "logic-test-session",
        userId,
        issuedAt: "2026-06-04T00:00:00.000Z",
        expiresAt: "2026-06-05T00:00:00.000Z",
        lastSeenAt: "2026-06-04T00:00:00.000Z",
        credentialSource: "cookie",
        authenticationMethods: ["password", "totp"],
        assurance: "multi_factor",
        ...(options.sessionOrganizationId ? { organizationId: options.sessionOrganizationId } : {}),
        ...(options.sessionSpaceId ? { spaceId: options.sessionSpaceId } : {})
      }
    }),
    issueFunctionRuntimeToken: (
      _actor: Parameters<PlatformAuthService["issueFunctionRuntimeToken"]>[0],
      input: Parameters<PlatformAuthService["issueFunctionRuntimeToken"]>[1]
    ) => ({
      token: functionRuntimeToken(input.functionId, input.projectScope, input.tenant),
      expiresAt: "2026-06-04T00:05:00.000Z",
      scopes: []
    }),
    resolveObjectSecurityPrincipal: async () => options.projectRuntime ? {
      id: userId,
      displayName: "Session User",
      roles: [],
      groups: options.groups ?? [],
      permissions: options.principalPermissions ?? [],
      source: "verified_session"
    } : null
  } as unknown as PlatformAuthService;
}

function unauthenticatedAuthService(): PlatformAuthService {
  return {
    currentSession: async () => ({
      ok: true,
      authenticated: false,
      auth: {
        ok: true,
        kind: "platform_auth_status",
        mode: "required",
        configured: true,
        bootstrapRequired: false,
        loginRequired: true,
        devAdminBypass: false,
        passwordPolicy: {
          minLength: 6
        },
        sessions: {
          ttlSeconds: 28800,
          cookieName: "platform_identity_session"
        }
      }
    })
  } as unknown as PlatformAuthService;
}

function projectService(
  role: PlatformProjectRole,
  memberUserId: string,
  resourceStatus: "active" | "archived" | "deleted" = "active"
): PlatformProjectService {
  const unused = async (): Promise<never> => {
    throw new Error("not used");
  };
  return {
    listProjects: unused,
    getProject: async (projectId, options = {}) => ({
      ok: true,
      kind: "platform_project",
      generatedAt: "2026-06-05T00:00:00.000Z",
      project: options.unrestricted || options.actor === memberUserId
        ? projectRecord(projectId, memberUserId, role)
        : null
    }),
    createProject: unused,
    listProjectMembers: unused,
    updateProjectMember: unused,
    removeProjectMember: unused,
    listResourceTypes: unused,
    listResources: async (projectId) => ({
      ok: true,
      kind: "platform_project_resources",
      generatedAt: "2026-06-05T00:00:00.000Z",
      total: 1,
      items: [{
        projectId,
        resourceId: "repository-one",
        name: "Logic Function repository",
        kind: "file",
        resourceType: "runtime-logic",
        status: resourceStatus,
        icon: "function",
        createdAt: "2026-06-05T00:00:00.000Z",
        createdBy: memberUserId,
        updatedAt: "2026-06-05T00:00:00.000Z",
        updatedBy: memberUserId,
        tags: []
      }],
      page: { limit: 100, nextCursor: null }}),
    getResource: async (projectId, resourceId) => ({
      ok: true,
      kind: "platform_project_resource",
      generatedAt: "2026-06-05T00:00:00.000Z",
      resource: {
        projectId,
        resourceId,
        name: "Logic Function repository",
        kind: "file",
        resourceType: "runtime-logic",
        status: resourceStatus,
        icon: "function",
        createdAt: "2026-06-05T00:00:00.000Z",
        createdBy: memberUserId,
        updatedAt: "2026-06-05T00:00:00.000Z",
        updatedBy: memberUserId,
        tags: []
      }
    }),
    authorizeResource: async (projectId, resourceId, action) => {
      if (action !== "update") throw new Error(`unexpected Logic repository action: ${action}`);
      return {
        ok: true,
        kind: "platform_project_resource",
        generatedAt: "2026-06-05T00:00:00.000Z",
        resource: {
          projectId,
          resourceId,
          name: "Logic Function repository",
          kind: "file",
          resourceType: "runtime-logic",
          status: resourceStatus,
          icon: "function",
          createdAt: "2026-06-05T00:00:00.000Z",
          createdBy: memberUserId,
          updatedAt: "2026-06-05T00:00:00.000Z",
          updatedBy: memberUserId,
          tags: []
        }
      };
    },
    createResource: unused,
    updateResource: unused,
    archiveResource: unused,
    listResourceFiles: unused,
    readResourceFile: unused
  };
}

function projectRecord(projectId: string, memberUserId: string, role: PlatformProjectRole): PlatformProjectRecord {
  return {
    projectId,
    name: "Project One",
    portfolio: "Tests",
    role: "owner",
    status: "active",
    icon: "folder-close",
    createdAt: "2026-06-05T00:00:00.000Z",
    createdBy: "owner_user",
    updatedAt: "2026-06-05T00:00:00.000Z",
    updatedBy: "owner_user",
    tags: [],
    members: [{
      principalId: memberUserId,
      role,
      addedAt: "2026-06-05T00:00:00.000Z",
      addedBy: "owner_user"
    }]
  };
}

async function withLogicApi(
  service: PlatformLogicService,
  run: (context: { request: (path: string, init?: { method?: string; body?: JsonObject; headers?: Record<string, string> }) => Promise<ApiResponse> }) => Promise<void>,
  auth?: PlatformAuthService,
  projects?: PlatformProjectService,
  developerApplications?: DeveloperApplicationService,
  code?: PlatformCodeService,
  objects?: PlatformObjectService
): Promise<void> {
  const server = createServer((request, response) => {
    void (async () => {
      const handled = await handleLogicRoutes(
        request,
        response,
        new URL(request.url ?? "/", "http://127.0.0.1"),
        {
          logic: service,
          ...(auth ? { auth } : {}),
          ...(projects ? { projects } : {}),
          ...(developerApplications ? { developerApplications } : {}),
          ...(code ? { code } : {}),
          ...(objects ? { objects } : {})
        }
      );
      if (!handled) {
        response.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
        response.end(JSON.stringify({ error: "not found" }));
      }
    })().catch((error: unknown) => {
      response.writeHead(routeErrorStatus(error), { "Content-Type": "application/json; charset=utf-8" });
      response.end(JSON.stringify(routeErrorBody(error)));
    });
  });

  try {
    await listen(server);
    const { port } = server.address() as AddressInfo;
    await run({
      request: async (path, init) => {
        const response = await fetch(`http://127.0.0.1:${port}${path}`, {
          method: init?.method ?? "GET",
          ...(init?.body
            ? {
                headers: { "Content-Type": "application/json", ...init.headers },
                body: JSON.stringify(init.body)
              }
            : init?.headers ? { headers: init.headers } : {})
        });
        const text = await response.text();
        let body: JsonObject = {};
        if (response.headers.get("content-type")?.includes("application/json")) {
          body = JSON.parse(text) as JsonObject;
        }
        return { status: response.status, body, text, headers: response.headers };
      }
    });
  } finally {
    await close(server);
  }
}

function functionRuntimeToken(
  functionId: string,
  projectScope?: { kind: "project_scope"; projectId: string; principalId: string },
  tenant: { organizationId: string; spaceId: string } = {
    organizationId: "org-runtime",
    spaceId: "space-runtime"
  }
): string {
  const payload = Buffer.from(JSON.stringify({
    functionId,
    sub: "runtime_user",
    org: tenant.organizationId,
    space: tenant.spaceId,
    ...(projectScope ? { projectScope } : {})
  })).toString("base64url");
  return `fprt1.${payload}.test-signature`;
}

function listen(server: Server): Promise<void> {
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
}

function close(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
}
