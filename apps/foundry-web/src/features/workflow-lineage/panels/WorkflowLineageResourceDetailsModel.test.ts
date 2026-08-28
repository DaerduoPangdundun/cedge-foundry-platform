import { describe, expect, it } from "vitest";
import type { WorkflowLineageNode } from "#shared/workflow-lineage";
import { workflowLineageResourceDetails } from "./WorkflowLineageResourceDetailsModel";

describe("workflowLineageResourceDetails", () => {
  it("projects object identity, backing data, and property metadata", () => {
    const details = workflowLineageResourceDetails(node("ontology", {
      apiName: "Vessel",
      rid: "ri.ontology.main.object-type.vessel",
      description: { default: "A vessel object." },
      primaryKey: "imo",
      displayField: "name",
      dataSources: ["vessel-registry"],
      properties: [{ id: "imo" }, { id: "name" }],
      objectCount: 42
    }), "en-US");

    expect(section(details, "identity").rows).toContainEqual({ label: "apiName", value: "Vessel" });
    expect(section(details, "objectDefinition").rows).toContainEqual({ label: "objectCount", value: "42" });
    expect(section(details, "objectDefinition").rows).toContainEqual({ label: "dataSources", value: "vessel-registry" });
  });

  it("projects action submission criteria, ontology edits, and governed function identity", () => {
    const details = workflowLineageResourceDetails(node("action", {
      id: "update-vessel",
      executionMode: "proposal",
      approvalRequired: true,
      parameters: [{ id: "vessel" }],
      objectTypes: ["Vessel"],
      submissionCriteria: {
        logic: "all",
        conditions: [{ id: "is-owner" }],
        scope: "group",
        failureMessage: "Only owners can submit."
      },
      effects: [{ kind: "update", target: "Vessel" }],
      workflowLineageGovernance: {
        sourcePayload: {
          executor: { function: { functionId: "updateVessel", version: "2.0.0" } }
        }
      },
      workflowLineageActionFunction: {
        id: "updateVessel",
        source: { code: "return updateVessel(inputs);" }
      }
    }), "en-US");

    expect(section(details, "actionConfiguration").items).toEqual(["updateVessel @ 2.0.0"]);
    expect(section(details, "submissionCriteria").rows).toContainEqual({ label: "conditions", value: "1" });
    expect(section(details, "ontologyEdits").items).toEqual(["update → Vessel"]);
    expect(section(details, "sourceCode").code).toBe("return updateVessel(inputs);");
  });

  it("projects real function interface, dependencies, repository, and source code", () => {
    const details = workflowLineageResourceDetails(node("aip", {
      id: "portReadiness",
      apiName: "portReadiness",
      version: "3.1.0",
      description: { default: "Calculates readiness." },
      source: {
        kind: "code_repository",
        repositoryName: "maritime-functions",
        filePath: "src/portReadiness.ts",
        language: "typescript",
        code: "export function portReadiness() { return true; }"
      },
      inputs: [{ id: "vessel", type: "object" }],
      outputs: [{ id: "ready", type: "boolean" }],
      blocks: [{ id: "weather", kind: "use_llm", model: "gpt-maritime" }],
      actionBindings: [{ actionTypeId: "update-readiness" }],
      ontologyBinding: { objectTypeIds: ["Vessel"] },
      publication: { surfaces: ["automate"] }
    }), "en-US");

    expect(section(details, "functionInterface").rows).toContainEqual({ label: "repository", value: "maritime-functions" });
    expect(section(details, "dependencies").items).toEqual(expect.arrayContaining([
      "Object: Vessel",
      "Action: update-readiness",
      "Model: gpt-maritime",
      "Surface: automate"
    ]));
    expect(section(details, "sourceCode").code).toContain("portReadiness");
  });

  it("projects registered model metadata instead of deriving it from usage", () => {
    const details = workflowLineageResourceDetails(node("model", {
      modelId: "gpt-maritime",
      workflowLineageModel: {
        displayName: "Maritime GPT",
        provider: "openai",
        providerModel: "gpt-maritime-2026",
        contextWindow: 128000,
        notes: "Maritime reasoning model.",
        updatedBy: "model-admin",
        updatedAt: "2026-08-01T00:00:00.000Z"
      },
      workflowLineageAipUsage: { attemptedRequests: 12 }
    }), "en-US");

    expect(section(details, "modelMetadata").rows).toContainEqual({ label: "contextWindow", value: "128000" });
    expect(section(details, "modelMetadata").rows).toContainEqual({ label: "creator", value: "model-admin" });
  });

  it("projects Workshop metadata and concrete widget dependencies", () => {
    const details = workflowLineageResourceDetails(node("workshop", {
      draftId: "port-dashboard",
      purpose: "Port operations dashboard",
      savedBy: "operator",
      version: 4,
      updatedAt: "2026-08-01T00:00:00.000Z",
      payload: {
        placedWidgets: [
          { objectTypeId: "Vessel", actionTypeId: "update-readiness" },
          { functionId: "portReadiness" }
        ]
      },
      workflowLineagePublication: { state: "latest_published" }
    }), "en-US");

    expect(section(details, "workshopMetadata").rows).toContainEqual({ label: "publication", value: "latest_published" });
    expect(section(details, "dependencies").items).toEqual([
      "Object: Vessel",
      "Action: update-readiness",
      "Function: portReadiness"
    ]);
  });

  it("projects only explicit Automation condition dependencies", () => {
    const automation = node("aip", {
      workflowLineageAutomation: {
        id: "notify-delay",
        expiresAt: "2026-12-01T00:00:00.000Z",
        condition: { objectTypeIds: ["Vessel"], propertyIds: ["delayMinutes"] }
      }
    });
    automation.provenance.sourceContract = "automate.registry";

    const details = workflowLineageResourceDetails(automation, "en-US");

    expect(section(details, "automationDependencies").items).toEqual([
      "Object: Vessel",
      "Property: delayMinutes"
    ]);
  });
});

function node(kind: WorkflowLineageNode["kind"], payload: unknown): WorkflowLineageNode {
  return {
    id: `${kind}-node`,
    kind,
    label: `${kind} node`,
    subtitle: "",
    status: "ready",
    x: 0,
    y: 0,
    icon: "cube",
    branchState: "live",
    payload,
    provenance: { sourceContract: `${kind}.registry`, confidence: "declared", diagnostics: [] }
  };
}

function section(
  details: ReturnType<typeof workflowLineageResourceDetails>,
  kind: ReturnType<typeof workflowLineageResourceDetails>[number]["kind"]
) {
  const value = details.find((candidate) => candidate.kind === kind);
  expect(value).toBeDefined();
  return value!;
}
