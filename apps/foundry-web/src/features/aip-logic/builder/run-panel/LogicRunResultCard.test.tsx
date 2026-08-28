// @vitest-environment happy-dom

import { act } from "react";
import type { HTMLAttributes } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../../i18n";
import { I18nProvider } from "../../../../i18n/context";
import type { LogicFunctionDefinition, LogicFunctionRunRecord } from "../../../../shared/types";
import { LogicRunResultCard } from "./LogicRunResultCard";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", async () => {
  const React = await import("react");
  function Icon({ icon }: { icon: string }) {
    return <span>{icon}</span>;
  }
  function Tag(props: HTMLAttributes<HTMLSpanElement>) {
    return <span {...props} />;
  }
  return { Icon, Tag };
});

vi.mock("../../../../components/common", async () => {
  const React = await import("react");
  return {
    JsonBlock({ data }: { data: unknown }) {
      return <pre>{JSON.stringify(data)}</pre>;
    }
  };
});

const mountedRoots: Array<{ root: Root; container: HTMLDivElement }> = [];

afterEach(() => {
  for (const { root, container } of mountedRoots.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

describe("LogicRunResultCard", () => {
  it("summarizes loop result iterations before raw JSON", () => {
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    mountedRoots.push({ root, container });

    act(() => {
      root.render(
        <I18nProvider value={createI18n("en-US")}>
          <LogicRunResultCard run={loopRun} />
        </I18nProvider>
      );
    });

    expect(container.textContent).toContain("Loop result");
    expect(container.textContent).toContain("Run details");
    expect(container.textContent).toContain("Status");
    expect(container.textContent).toContain("Blocks");
    expect(container.textContent).toContain("2 iterations");
    expect(container.textContent).toContain("Iteration 0");
    expect(container.textContent).toContain("broken shower");
    expect(container.textContent).toContain("transformed: true");
  });

  it("shows the declared LLM output instead of intermediate semantic-search outputs", () => {
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    mountedRoots.push({ root, container });

    act(() => {
      root.render(
        <I18nProvider value={createI18n("en-US")}>
          <LogicRunResultCard compact defaultExpanded definition={halloweenDefinition} run={halloweenRun} />
        </I18nProvider>
      );
    });

    expect(container.textContent).toContain("Best match: The Soggy Bog");
    expect(container.textContent).toContain("The Soggy Bog");
    expect(container.textContent).toContain("Semantic search retrieved matching project objects");
  });

  it("labels a declared deterministic result as function output", () => {
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    mountedRoots.push({ root, container });

    act(() => {
      root.render(
        <I18nProvider value={createI18n("en-US")}>
          <LogicRunResultCard
            compact
            definition={{
              ...halloweenDefinition,
              outputs: [{
                id: "loopResult",
                label: "Loop result",
                type: "object",
                required: true
              }]
            }}
            run={loopRun}
          />
        </I18nProvider>
      );
    });

    expect(container.textContent).toContain("Function output");
    expect(container.textContent).not.toContain("LLM Output");
  });
});

const loopRun: LogicFunctionRunRecord = {
  runId: "run-loop",
  functionId: "logic.loop.result",
  status: "completed",
  mode: "read_only",
  startedAt: "2026-06-01T00:00:00.000Z",
  completedAt: "2026-06-01T00:00:01.000Z",
  input: { requests: [{ title: "broken shower" }, { title: "late checkout" }] },
  outputs: { loopResult: { itemCount: 2 } },
  blocks: [
    {
      blockId: "loop",
      kind: "loop",
      label: "Loop",
      status: "completed",
      summary: "Looped over 2 items",
      outputPreview: {
        iterations: [
          { index: 0, transformedValue: { text: "broken shower", transformed: true } },
          { index: 1, transformedValue: { text: "late checkout", transformed: true } }
        ]
      }
    }
  ],
  trace: [],
  problems: [],
  proposalRequired: false,
  audit: { actionProposals: 0, llmBlocks: 0, toolCalls: 0 }
};

const halloweenDefinition: LogicFunctionDefinition = {
  id: "logic.findBestHauntedHouseForMonster",
  title: "Find Best Haunted House for Monster",
  description: "Recommend the best haunted house for a monster profile using retrieved haunted-house details.",
  version: "0.1.0",
  status: "draft",
  inputs: [{
    id: "monster",
    label: "Monster",
    type: "object",
    required: true,
    objectTypeId: "monster"
  }],
  outputs: [{
    id: "recommendHauntedHouse",
    label: "Recommend Haunted House",
    type: "string",
    required: true
  }],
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
    auditLevel: "block"
  },
  evalSuiteIds: [],
  tags: [],
  updatedAt: "2026-06-01T00:00:00.000Z"
};

const halloweenRun: LogicFunctionRunRecord = {
  runId: "run-halloween",
  functionId: "logic.findBestHauntedHouseForMonster",
  status: "completed",
  mode: "read_only",
  startedAt: "2026-06-01T00:00:00.000Z",
  completedAt: "2026-06-01T00:00:02.000Z",
  input: { monster: { objectId: "M4", Name: "Swamp Thing" } },
  outputs: {
    hauntedHouseCandidates: {
      retrieval: "vector",
      matches: [
        { displayName: "Blood Manor" },
        { displayName: "The Soggy Bog" }
      ]
    },
    formattedHandbookContext: "Blood Manor\nThe Soggy Bog",
    recommendHauntedHouse: "Best match: The Soggy Bog"
  },
  blocks: [
    {
      blockId: "semantic-search",
      kind: "create_variable",
      label: "Find Best Haunted House for Monster",
      outputKey: "hauntedHouseCandidates",
      status: "completed",
      summary: "Semantic search retrieved matching project objects.",
      outputPreview: { retrieval: "vector" }
    },
    {
      blockId: "recommend-haunted-house",
      kind: "use_llm",
      label: "Recommend Haunted House",
      outputKey: "recommendHauntedHouse",
      status: "completed",
      summary: "LLM block completed with deepseek-v4-pro.",
      outputPreview: "Best match: The Soggy Bog"
    }
  ],
  trace: [],
  problems: [],
  proposalRequired: false,
  audit: { actionProposals: 0, llmBlocks: 1, toolCalls: 0 }
};
