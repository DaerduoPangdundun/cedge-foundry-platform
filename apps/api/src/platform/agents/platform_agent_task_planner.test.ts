import assert from "node:assert/strict";
import test from "node:test";
import {
  createLightweightAgentTaskPlan
} from "./platform_agent_task_planner.js";

test("plans a Lite file inventory request with session listing as the candidate tool", () => {
  const plan = createLightweightAgentTaskPlan({
    input: "\u672c\u6b21\u4f1a\u8bdd\u4e0a\u4f20\u4e86\u54ea\u4e9b\u6587\u4ef6\uff1f\u5012\u6570\u7b2c\u4e09\u4e2a\u6587\u4ef6\u662f\u4ec0\u4e48\uff1f",
    bindings: [
      { toolName: "agent.list_session_files" },
      { toolName: "agent.inspect_session_excel" },
      { toolName: "agent.inspect_session_pdf" }
    ],
    providerNameToToolName: new Map([
      ["agent_list_session_files", "agent.list_session_files"],
      ["agent_inspect_session_excel", "agent.inspect_session_excel"],
      ["agent_inspect_session_pdf", "agent.inspect_session_pdf"]
    ]),
    request: {
      runtimeSessionContext: "Agent Lite session"
    }
  });

  assert.equal(plan.kind, "file_inventory");
  assert.equal(plan.evidenceScope, "current_session");
  assert.deepEqual(plan.candidateTools.map((tool) => tool.toolName), [
    "agent.list_session_files"
  ]);
  assert.deepEqual(plan.completionTools.map((tool) => tool.toolName), [
    "agent.list_session_files"
  ]);
  assert.equal(plan.candidateTools[0]?.providerName, "agent_list_session_files");
});

test("plans a Lite multi-file comparison without hiding inspection tools", () => {
  const plan = createLightweightAgentTaskPlan({
    input: "invoice.xlsx \u548c declaration.pdf \u5e2e\u6211\u5bf9\u6bd4 Type\u3001QTY\u3001N.W.\u3001Unit Price\u3001Amount",
    bindings: [
      { toolName: "agent.list_session_files" },
      { toolName: "agent.inspect_session_excel" },
      { toolName: "agent.inspect_session_pdf" }
    ],
    providerNameToToolName: new Map([
      ["agent_list_session_files", "agent.list_session_files"],
      ["agent_inspect_session_excel", "agent.inspect_session_excel"],
      ["agent_inspect_session_pdf", "agent.inspect_session_pdf"]
    ]),
    request: {
      runtimeSessionContext: "Agent Lite session"
    }
  });

  assert.equal(plan.kind, "multi_file_comparison");
  assert.deepEqual(plan.targetFileNames, ["invoice.xlsx", "declaration.pdf"]);
  assert.deepEqual(plan.candidateTools.map((tool) => tool.toolName), [
    "agent.list_session_files",
    "agent.inspect_session_excel",
    "agent.inspect_session_pdf"
  ]);
  assert.deepEqual(plan.completionTools.map((tool) => tool.toolName), [
    "agent.inspect_session_excel",
    "agent.inspect_session_pdf"
  ]);
  assert.match(plan.stopCriteria.join("\n"), /same evidence request/);
});

test("plans a direct answer when no runtime evidence is required", () => {
  const plan = createLightweightAgentTaskPlan({
    input: "\u7528\u4e00\u53e5\u8bdd\u89e3\u91ca\u8fd9\u4e2a\u52a9\u624b\u7684\u7528\u9014",
    bindings: []
  });

  assert.equal(plan.kind, "direct_answer");
  assert.equal(plan.evidenceScope, "prompt_only");
  assert.equal(plan.candidateTools.length, 0);
});
