// @vitest-environment happy-dom

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import type { PlatformAgentRunResponse } from "#shared/agents";
import { useAgentDebugApplicationState } from "./useAgentDebugApplicationState";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("useAgentDebugApplicationState", () => {
  it("keeps overrides temporary, filters removed variables, and resets across agents", () => {
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    let agentId: string | null = "agent-one";
    let variableIds = ["region", "port"];
    let state: ReturnType<typeof useAgentDebugApplicationState> | undefined;

    function Harness() {
      state = useAgentDebugApplicationState({
        agentId,
        variables: variableIds.map((variableId) => ({
          variableId,
          kind: "string" as const,
          name: variableId
        }))
      });
      return null;
    }

    act(() => root.render(createElement(Harness)));
    act(() => {
      state?.updateDebugVariable("region", "Singapore");
      state?.updateDebugVariable("port", "Jurong");
    });
    expect(state?.runVariables).toEqual({ region: "Singapore", port: "Jurong" });
    expect(state?.debugVariableSources).toEqual({ region: "manual", port: "manual" });

    variableIds = ["region"];
    act(() => root.render(createElement(Harness)));
    expect(state?.runVariables).toEqual({ region: "Singapore" });

    act(() => {
      state?.applyRunVariableUpdates({
        parameterUpdates: {
          region: { type: "string", value: "Marina Bay" }
        },
        toolCalls: [{
          name: "agent.update_application_variable",
          permission: "write",
          ok: true,
          resultSummary: "Prepared unknown variable update.",
          resultPreview: {
            patch: { variableId: "removed-variable", value: "ignored" }
          }
        }]
      } as unknown as PlatformAgentRunResponse);
    });
    expect(state?.runVariables).toEqual({ region: "Marina Bay" });
    expect(state?.debugVariableSources).toEqual(expect.objectContaining({ region: "agent" }));

    agentId = "agent-two";
    act(() => root.render(createElement(Harness)));
    expect(state?.debugVariableValues).toEqual({});
    expect(state?.debugVariableSources).toEqual({});
    expect(state?.runVariables).toEqual({});

    act(() => root.unmount());
    container.remove();
  });

  it("reads legacy tool patches only when a formal parameter update is absent", () => {
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    let state: ReturnType<typeof useAgentDebugApplicationState> | undefined;

    function Harness() {
      state = useAgentDebugApplicationState({
        agentId: "agent-one",
        variables: [{
          variableId: "region",
          kind: "string",
          name: "Region"
        }]
      });
      return null;
    }

    act(() => root.render(createElement(Harness)));
    act(() => {
      state?.applyRunVariableUpdates({
        toolCalls: [{
          name: "agent.update_application_variable",
          permission: "write",
          ok: true,
          resultSummary: "Prepared legacy application variable update.",
          resultPreview: {
            patch: { name: "Region", value: "Jurong" }
          }
        }]
      } as unknown as PlatformAgentRunResponse);
    });

    expect(state?.runVariables).toEqual({ region: "Jurong" });
    expect(state?.debugVariableSources).toEqual({ region: "agent" });

    act(() => root.unmount());
    container.remove();
  });
});
