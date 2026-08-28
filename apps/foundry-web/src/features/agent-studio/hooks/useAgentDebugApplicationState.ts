import { useMemo, useState } from "react";
import type {
  PlatformAgentApplicationVariable,
  PlatformAgentRunResponse,
  PlatformAgentTestRunResponse
} from "#shared/agents";

export type AgentDebugVariableSource = "manual" | "agent";

interface AgentDebugApplicationState {
  agentId: string | null;
  sources: Record<string, AgentDebugVariableSource>;
  values: Record<string, string>;
}

function recordValue(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function debugValue(value: unknown): string | undefined {
  if (value === null) return "";
  if (typeof value === "string") return value;
  const record = recordValue(value);
  if (typeof record.savedObjectSetId === "string") return record.savedObjectSetId;
  if (typeof record.rid === "string") return record.rid;
  return undefined;
}

export function useAgentDebugApplicationState({
  agentId,
  variables
}: {
  agentId: string | null;
  variables: PlatformAgentApplicationVariable[];
}) {
  const [state, setState] = useState<AgentDebugApplicationState>({
    agentId,
    sources: {},
    values: {}
  });
  const values = state.agentId === agentId ? state.values : {};
  const sources = state.agentId === agentId ? state.sources : {};
  const variableIds = useMemo(
    () => new Set(variables.map((variable) => variable.variableId)),
    [variables]
  );
  const runVariables = useMemo(
    () => Object.fromEntries(
      Object.entries(values).filter(([variableId]) => variableIds.has(variableId))
    ),
    [values, variableIds]
  );

  function updateVariable(variableId: string, value: string): void {
    setState((current) => ({
      agentId,
      sources: {
        ...(current.agentId === agentId ? current.sources : {}),
        [variableId]: "manual"
      },
      values: {
        ...(current.agentId === agentId ? current.values : {}),
        [variableId]: value
      }
    }));
  }

  function resetVariable(variableId: string): void {
    setState((current) => {
      const nextSources = { ...(current.agentId === agentId ? current.sources : {}) };
      const nextValues = { ...(current.agentId === agentId ? current.values : {}) };
      delete nextSources[variableId];
      delete nextValues[variableId];
      return { agentId, sources: nextSources, values: nextValues };
    });
  }

  function resetVariables(): void {
    setState({ agentId, sources: {}, values: {} });
  }

  function applyRunVariableUpdates(
    run: PlatformAgentRunResponse | PlatformAgentTestRunResponse
  ): void {
    const contractUpdates = Object.entries(run.parameterUpdates ?? {}).flatMap(([variableId, update]) => {
      if (!variableIds.has(variableId)) return [];
      const value = debugValue(update.value);
      return value === undefined ? [] : [{ variableId, value }];
    });
    const updates = contractUpdates.length
      ? contractUpdates
      : run.toolCalls.flatMap((call) => {
          if (call.name !== "agent.update_application_variable" || call.ok === false) return [];
          const patch = recordValue(recordValue(call.resultPreview).patch);
          const variableId = typeof patch.variableId === "string"
            ? patch.variableId
            : variables.find((variable) => variable.name === patch.name)?.variableId;
          if (!variableId || !variableIds.has(variableId)) return [];
          const value = debugValue(patch.value);
          return value === undefined ? [] : [{ variableId, value }];
        });
    if (!updates.length) return;
    setState((current) => ({
      agentId,
      sources: Object.assign(
        {},
        current.agentId === agentId ? current.sources : {},
        Object.fromEntries(updates.map(({ variableId }) => [variableId, "agent" as const]))
      ),
      values: Object.assign(
        {},
        current.agentId === agentId ? current.values : {},
        Object.fromEntries(updates.map(({ variableId, value }) => [variableId, value]))
      )
    }));
  }

  return {
    applyRunVariableUpdates,
    debugVariableSources: sources,
    debugVariableValues: values,
    runVariables,
    updateDebugVariable: updateVariable,
    resetDebugVariable: resetVariable,
    resetDebugVariables: resetVariables
  };
}
