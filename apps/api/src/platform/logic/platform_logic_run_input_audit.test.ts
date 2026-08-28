import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  LogicFunctionRunRecord,
  LogicFunctionRunRequest
} from "#shared/logic";
import {
  logicExecutionRequest,
  logicRunWithCaller,
  logicRunWithInputBindingAudit
} from "./platform_logic_run_input_audit.js";

describe("Logic run input binding audit", () => {
  it("keeps bound records in execution memory but only audits a compact summary", () => {
    const request: LogicFunctionRunRequest = {
      functionId: "recommended-speed",
      input: {
        vessels: [
          { objectTypeId: "Vessel", objectId: "one", properties: {} },
          { objectTypeId: "Vessel", objectId: "two", properties: {} }
        ]
      },
      inputBindings: {
        vessels: {
          kind: "object_query",
          objectTypeId: "Vessel",
          filterExpression: {
            kind: "object_ids",
            objectIds: ["one", "two"]
          },
          limit: 2
        }
      }
    };

    const execution = logicExecutionRequest(request);
    assert.equal(execution.input, request.input);
    assert.equal("inputBindings" in execution, false);

    const audited = logicRunWithInputBindingAudit(
      run(request.input),
      request.inputBindings
    );
    assert.deepEqual(audited.input.vessels, {
      kind: "governed_object_query_input",
      objectTypeId: "Vessel",
      limit: 2,
      resolvedCount: 2,
      filterKind: "object_ids"
    });
  });

  it("attaches only a server-resolved caller resource", () => {
    const base = run({});
    const attached = logicRunWithCaller(base, {
      resourceId: "workshop-one",
      resourceType: "runtime-workshop",
      projectId: "project-one"
    });
    assert.deepEqual(attached.caller, {
      resourceId: "workshop-one",
      resourceType: "runtime-workshop",
      projectId: "project-one"
    });
    assert.equal(logicRunWithCaller(base, undefined), base);
    assert.equal(logicRunWithCaller(base, { resourceId: " ", resourceType: "action-type" }), base);
  });
});

function run(input: Record<string, unknown>): LogicFunctionRunRecord {
  return {
    runId: "run-one",
    functionId: "recommended-speed",
    status: "completed",
    mode: "read_only",
    startedAt: "2026-07-29T00:00:00.000Z",
    input,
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
