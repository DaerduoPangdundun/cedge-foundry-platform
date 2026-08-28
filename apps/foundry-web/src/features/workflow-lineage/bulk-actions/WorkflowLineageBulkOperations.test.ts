import { describe, expect, it } from "vitest";
import type { WorkflowLineageNode } from "#shared/workflow-lineage";
import {
  workflowLineageActionCriteriaGuardrails,
  workflowLineageActionTypeId,
  workflowLineageFunctionUpgradeCandidate,
  workflowLineageFunctionUpgradePayload,
  workflowLineageModelReplacementDefinition,
  workflowLineageNodeMatchesFocusResource,
  workflowLineageOntologyObjectTypeId,
  workflowLineageWorkshopFunctionUpgradeCandidate,
  workflowLineageWorkshopFunctionUpgradePayload,
  workflowLineageWorkshopPublishCandidate
} from "./WorkflowLineageBulkOperations";

function node(overrides: Partial<WorkflowLineageNode>): WorkflowLineageNode {
  return {
    id: "node-1",
    label: "Node 1",
    kind: "workshop",
    status: "ready",
    branchState: "live",
    ...overrides
  } as WorkflowLineageNode;
}

function widget(id: string, functionId: string, functionVersion: string) {
  return {
    id,
    kind: "functionObservability",
    name: id,
    inputs: {},
    outputs: {},
    configuration: { functionId, functionVersion },
  };
}

function workshopPayload(widgets: ReturnType<typeof widget>[]) {
  return {
    schemaVersion: 1,
    id: "workshop",
    name: "Workshop",
    variables: [],
    widgets,
    layout: {
      pages: [
        {
          id: "main",
          title: "Main",
          root: { id: "root", kind: "container", direction: "columns", children: [] },
        },
      ],
      overlays: [],
    },
    events: [],
    settings: {
      defaultPageId: "main",
      routing: { enabled: true, preservePage: true },
      stateSaving: { enabled: false, preservePage: true },
    },
  };
}

describe("WorkflowLineageBulkOperations", () => {
  it("resolves semantic identities and focus resources from governed payloads", () => {
    expect(workflowLineageOntologyObjectTypeId(node({ kind: "ontology", id: "object-type:aircraft" }))).toBe("aircraft");
    expect(workflowLineageActionTypeId(node({
      kind: "action",
      payload: { workflowLineageGovernance: { actionTypeId: "approve-flight" } }
    }))).toBe("approve-flight");
    expect(workflowLineageNodeMatchesFocusResource(node({
      payload: { workflowLineageLogic: { functionId: "logic/score" } }
    }), "logic/score")).toBe(true);
    expect(workflowLineageNodeMatchesFocusResource(node({
      kind: "aip",
      payload: { source: { repositoryId: "functions-repository" } }
    }), "functions-repository")).toBe(true);
    expect(workflowLineageNodeMatchesFocusResource(node({
      kind: "aip",
      payload: { source: { repositoryId: "other-repository" } }
    }), "functions-repository")).toBe(false);
  });

  it("builds a publish candidate only from complete publishable Workshop metadata", () => {
    const candidate = workflowLineageWorkshopPublishCandidate(node({
      payload: {
        draftId: "draft-1",
        projectId: "project-1",
        resourceId: "resource-1",
        title: "Operations app",
        version: 4,
        workflowLineagePublication: {
          publishable: true,
          publishedDraftVersion: 3,
          state: "ready"
        }
      }
    }));

    expect(candidate).toMatchObject({
      draftId: "draft-1",
      draftVersion: 4,
      publishedDraftVersion: 3,
      selected: true,
      state: "ready"
    });
    expect(workflowLineageWorkshopPublishCandidate(node({ payload: {} }))).toBeNull();
  });

  it("normalizes action criteria guardrails without duplicating managed entries", () => {
    expect(workflowLineageActionCriteriaGuardrails(
      ["audit_required", "submitter_scope:legacy", "submitter_mode:legacy"],
      "organization",
      "specific_submitters"
    )).toEqual([
      "audit_required",
      "submission_criteria_required",
      "submitter_scope:organization",
      "submitter_mode:specific_submitters"
    ]);
  });

  it("creates function upgrade candidates and updates only the governed binding", () => {
    const candidate = workflowLineageFunctionUpgradeCandidate(node({
      kind: "action",
      payload: {
        workflowLineageGovernance: {
          actionTypeId: "approve-flight",
          sourceDraftId: "draft-1",
          projectId: "project-1",
          sourceDraftStatus: "published",
          sourcePayload: { executor: { function: { id: "fn-1", version: "1.0.0" } } },
          functionUpgrade: {
            functionId: "fn-1",
            currentVersion: "1.0.0",
            latestVersion: "2.0.0",
            canUpgrade: true
          }
        }
      }
    }));

    expect(candidate).toMatchObject({ functionId: "fn-1", latestVersion: "2.0.0", selected: true, state: "ready" });
    expect(workflowLineageFunctionUpgradePayload(candidate?.sourcePayload ?? {}, "2.0.0")).toEqual({
      executor: { function: { id: "fn-1", version: "2.0.0" } }
    });
  });

  it("updates matching Workshop widgets and preserves unrelated widgets", () => {
    const candidate = workflowLineageWorkshopFunctionUpgradeCandidate(node({
      payload: {
        draftId: "draft-1",
        projectId: "project-1",
        resourceId: "resource-1",
        payload: workshopPayload([
          widget("widget-1", "fn-1", "1.0.0"),
          widget("widget-2", "fn-2", "1.0.0"),
        ]),
        workflowLineageFunctionUpgrades: [{
          widgetId: "widget-1",
          functionId: "fn-1",
          currentVersion: "1.0.0",
          latestVersion: "2.0.0",
          compatibility: "compatible",
          canUpgrade: true
        }]
      }
    }));

    expect(candidate?.state).toBe("ready");
    expect(workflowLineageWorkshopFunctionUpgradePayload(
      candidate!.sourcePayload,
      candidate!.upgrades
    ).widgets.map((item) => item.configuration)).toEqual([
      { functionId: "fn-1", functionVersion: "2.0.0" },
      { functionId: "fn-2", functionVersion: "1.0.0" }
    ]);
  });

  it("replaces only matching model blocks", () => {
    const definition = {
      id: "logic-1",
      title: "Logic",
      description: "",
      inputSchema: {},
      outputSchema: {},
      blocks: [
        { id: "llm", kind: "use_llm" as const, model: "model-old", prompt: "Analyze" },
        { id: "return", kind: "return" as const, value: "ok" }
      ]
    };

    expect(workflowLineageModelReplacementDefinition(
      definition as unknown as Parameters<typeof workflowLineageModelReplacementDefinition>[0],
      "model-old",
      "model-new"
    ).blocks).toEqual([
      { id: "llm", kind: "use_llm", model: "model-new", prompt: "Analyze" },
      { id: "return", kind: "return", value: "ok" }
    ]);
  });
});
