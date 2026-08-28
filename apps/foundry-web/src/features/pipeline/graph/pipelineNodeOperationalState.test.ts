import { describe, expect, it } from "vitest";
import type { PipelineNode } from "../core/pipelineTypes";
import {
  pipelineNodeMetaText,
  pipelineNodeTitle,
  type PipelineNodeDisplayLabels
} from "./pipelineNodeDisplayModel";

const labels: PipelineNodeDisplayLabels = {
  schemaError: "Schema error",
  noSchema: "No schema",
  joinedDataset: "Joined dataset",
  columnsCount: (count) => `${count} columns`,
  outputsCount: (count) => `${count} outputs`,
  readMode: (mode) => mode,
  configuredSource: "Configured source",
  connectorTemplate: "Connector template",
  configurationRequired: "Configuration required",
  staleHealth: "Health check expired",
  blockersCount: (count) => `${count} blockers`
};

describe("pipeline node operational state", () => {
  it("labels connector templates that still require configuration", () => {
    const node = sourceNode({
      kind: "configuration_required",
      runnable: false,
      configured: false,
      blockers: ["Credential is missing."]
    });

    expect(pipelineNodeMetaText(node, labels)).toBe("Configuration required");
    expect(pipelineNodeTitle(node)).toBe("Windchill\nCredential is missing.");
  });

  it("shows blocker count on a non-runnable sync", () => {
    const node = {
      ...sourceNode({
        kind: "blocked",
        runnable: false,
        blockers: ["Agent is unreachable.", "Runtime is offline."]
      }),
      id: "sync:parts",
      kind: "sync",
      payload: {
        id: "parts",
        sourceId: "windchill",
        name: "Parts",
        mode: "batch",
        status: "blocked",
        target: "Parts",
        description: "Parts",
        schedule: "On demand",
        tools: [],
        blockers: []
      }
    } satisfies PipelineNode;

    expect(pipelineNodeMetaText(node, labels)).toBe("batch · 2 blockers");
  });
});

function sourceNode(
  operationalState: NonNullable<PipelineNode["operationalState"]>
): PipelineNode {
  return {
    id: "source:windchill",
    kind: "source",
    label: "Windchill",
    subtitle: "windchill-wrs",
    status: "partial",
    x: 0,
    y: 0,
    sourceId: "windchill",
    payload: {
      id: "windchill",
      name: "Windchill",
      kind: "windchill-wrs",
      status: "partial",
      runtime: "live_wrs_client",
      system: "PTC Windchill",
      description: "Windchill",
      owner: "platform",
      authMode: "basic",
      ontologyDataSources: [],
      capabilities: [],
      syncIds: [],
      agentIds: [],
      webhookIds: [],
      health: { configured: false, diagnostics: [] }
    },
    operationalState,
    provenance: {
      sourceContract: "data_connection.source",
      confidence: "declared"
    }
  };
}
