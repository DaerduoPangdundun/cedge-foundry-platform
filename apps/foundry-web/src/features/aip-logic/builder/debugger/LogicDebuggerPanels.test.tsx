// @vitest-environment happy-dom

import { act } from "react";
import type { ButtonHTMLAttributes, HTMLAttributes } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../../i18n";
import { I18nProvider } from "../../../../i18n/context";
import type { LogicFunctionDefinition, LogicFunctionRunRecord } from "../../../../shared/types";
import { DraftDebuggerPanel } from "./LogicDebuggerPanels";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", async () => {
  const React = await import("react");

  function Button({
    children,
    icon,
    rightIcon,
    ...props
  }: ButtonHTMLAttributes<HTMLButtonElement> & {
    icon?: string;
    rightIcon?: string;
  }) {
    return (
      <button {...props}>
        {icon ? <span>{icon}</span> : null}
        {children}
        {rightIcon ? <span>{rightIcon}</span> : null}
      </button>
    );
  }

  function Icon({ icon }: { icon: string; intent?: string }) {
    return <span>{icon}</span>;
  }

  function Tag(props: HTMLAttributes<HTMLSpanElement>) {
    return <span {...props} />;
  }

  return {
    Button,
    Icon,
    Intent: { DANGER: "danger", SUCCESS: "success" },
    Tag
  };
});

const mountedRoots: Array<{ root: Root; container: HTMLDivElement }> = [];

afterEach(() => {
  for (const { root, container } of mountedRoots.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

describe("DraftDebuggerPanel", () => {
  it("summarizes loop iterations from run output previews", () => {
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    mountedRoots.push({ root, container });

    act(() => {
      root.render(
        <I18nProvider value={createI18n("en-US")}>
          <DraftDebuggerPanel definition={loopDefinition} run={loopRun} onClose={() => undefined} />
        </I18nProvider>
      );
    });

    expect(container.textContent).toContain("Loop iterations");
    expect(container.textContent).toContain("2 iterations");
    expect(container.textContent).toContain("Iteration 0");
    expect(container.textContent).toContain("broken shower");
    expect(container.textContent).toContain("transformed: true");
    expect(container.textContent).toContain("Child blocks");
  });

  it("renders LLM prompt and tool-use previews from run input metadata", () => {
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    mountedRoots.push({ root, container });

    act(() => {
      root.render(
        <I18nProvider value={createI18n("en-US")}>
          <DraftDebuggerPanel definition={llmDefinition} run={llmRun} onClose={() => undefined} />
        </I18nProvider>
      );
    });

    expect(container.textContent).toContain("Prompt");
    expect(container.textContent).toContain("System prompt");
    expect(container.textContent).toContain("Review the report and propose ontology edits.");
    expect(container.textContent).toContain("Task prompt");
    expect(container.textContent).toContain("Use reportText and formattedHandbookContext.");
    expect(container.textContent).toContain("Generated prompt");
    expect(container.textContent).toContain("Create [Gena] Flight Training Incident Report");
    expect(container.textContent).toContain("LLM tool use");
  });
});

const loopDefinition: LogicFunctionDefinition = {
  id: "logic.loop.debugger",
  title: "Loop debugger",
  description: "",
  version: "0.1.0",
  status: "draft",
  inputs: [{ id: "supportRequests", label: "supportRequests", type: "object_set", required: true }],
  outputs: [{ id: "loopResult", label: "Loop result", type: "object", required: true }],
  blocks: [
    {
      id: "loop",
      kind: "loop",
      label: "Loop",
      condition: "supportRequests",
      outputKey: "loopResult"
    }
  ],
  toolBindings: [],
  actionBindings: [],
  ontologyBinding: { objectTypeIds: [], readPolicy: "current_user" },
  execution: { allowedModes: ["read_only"], auditLevel: "block", defaultMode: "read_only", reviewPolicy: "proposal_required" },
  evalSuiteIds: [],
  tags: [],
  updatedAt: "2026-06-01T00:00:00.000Z"
};

const loopRun: LogicFunctionRunRecord = {
  runId: "run-loop",
  functionId: "logic.loop.debugger",
  status: "completed",
  mode: "read_only",
  startedAt: "2026-06-01T00:00:00.000Z",
  completedAt: "2026-06-01T00:00:01.000Z",
  input: {},
  outputs: { loopResult: { itemCount: 2 } },
  blocks: [
    {
      blockId: "loop",
      kind: "loop",
      status: "completed",
      summary: "Looped over 2 items",
      durationMs: 42,
      outputKey: "loopResult",
      outputPreview: {
        itemCount: 2,
        iterations: [
          {
            index: 0,
            element: { id: "req-1", text: "broken shower" },
            transformedValue: { id: "req-1", transformed: true },
            childBlocks: [{ blockId: "action", status: "completed" }]
          },
          {
            index: 1,
            element: { id: "req-2", text: "late checkout" },
            transformedValue: { id: "req-2", transformed: true },
            childBlocks: []
          }
        ]
      }
    }
  ],
  trace: [],
  problems: [],
  proposalRequired: false,
  audit: { actionProposals: 0, llmBlocks: 0, toolCalls: 0 }
};

const llmDefinition: LogicFunctionDefinition = {
  id: "logic.llm.debugger",
  title: "LLM debugger",
  description: "Use reportText and formattedHandbookContext.",
  version: "0.1.0",
  status: "draft",
  inputs: [{ id: "reportText", label: "reportText", type: "string", required: true }],
  outputs: [
    { id: "llmAnswer", label: "LLM answer", type: "object", required: true },
    { id: "incidentReportProposal", label: "Incident report proposal", type: "action_proposal", required: true }
  ],
  blocks: [
    {
      id: "use-llm",
      kind: "use_llm",
      label: "Use LLM",
      outputKey: "llmAnswer",
      inputRefs: ["reportText", "formattedHandbookContext"]
    },
    {
      id: "create-flight-training-incident-report",
      kind: "apply_action",
      label: "Create [Gena] Flight Training Incident Report",
      actionTypeId: "ontology:FlightTrainingIncidentReport:create",
      inputRefs: ["llmAnswer"],
      outputKey: "incidentReportProposal"
    }
  ],
  toolBindings: [],
  actionBindings: [{
    actionTypeId: "ontology:FlightTrainingIncidentReport:create",
    mode: "proposal_only",
    reviewPolicy: "proposal_required"
  }],
  ontologyBinding: { objectTypeIds: ["FlightTrainingIncidentReport"], readPolicy: "current_user" },
  execution: { allowedModes: ["proposal"], auditLevel: "block", defaultMode: "proposal", reviewPolicy: "proposal_required" },
  evalSuiteIds: [],
  tags: [],
  updatedAt: "2026-06-01T00:00:00.000Z"
};

const llmRun: LogicFunctionRunRecord = {
  runId: "run-llm",
  functionId: "logic.llm.debugger",
  status: "completed",
  mode: "proposal",
  startedAt: "2026-06-01T00:00:00.000Z",
  completedAt: "2026-06-01T00:00:01.000Z",
  input: { reportText: "RWY 18 incident" },
  outputs: { incidentReportProposal: { proposed: true } },
  blocks: [
    {
      blockId: "use-llm",
      kind: "use_llm",
      status: "completed",
      summary: "LLM block completed with registered-chat-model.",
      durationMs: 44,
      inputPreview: {
        input: {
          reportText: "RWY 18 incident",
          formattedHandbookContext: "Read back hold short instructions."
        },
        systemPrompt: "Review the report and propose ontology edits.",
        taskPrompt: "Use reportText and formattedHandbookContext.",
        generatedPrompt: "SYSTEM\nReview the report.\n\nUSER\n{\"reportText\":\"RWY 18 incident\"}",
        promptingStrategy: "chain_of_thought",
        toolUse: [{
          actionTypeId: "ontology:FlightTrainingIncidentReport:create",
          blockId: "create-flight-training-incident-report",
          label: "Create [Gena] Flight Training Incident Report",
          mode: "proposal_only",
          reviewPolicy: "proposal_required"
        }]
      },
      outputKey: "llmAnswer",
      outputPreview: { severity: "High" },
      tokenUsage: { inputTokens: 120, outputTokens: 80, totalTokens: 200, model: "registered-chat-model" }
    }
  ],
  trace: [],
  problems: [],
  proposalRequired: true,
  audit: { actionProposals: 1, llmBlocks: 1, toolCalls: 0 }
};
