import type { WorkflowLineageNode } from "#shared/workflow-lineage";
import { describe, expect, it } from "vitest";
import {
  workflowLineageAvailableMetadataColorModes,
  workflowLineageMetadataColorAccent,
  workflowLineageMetadataColorValue
} from "./WorkflowLineageOfficialColorModes";

describe("WorkflowLineageOfficialColorModes", () => {
  it("uses only explicit function-upgrade evidence", () => {
    const action = node("action", {
      workflowLineageGovernance: {
        functionUpgrade: { canUpgrade: true }
      }
    });
    const workshop = node("workshop", {
      workflowLineageFunctionUpgrades: [{ canUpgrade: false }]
    });

    expect(workflowLineageMetadataColorValue(action, "outOfDateFunctions")).toBe("out_of_date");
    expect(workflowLineageMetadataColorValue(workshop, "outOfDateFunctions")).toBe("up_to_date");
    expect(workflowLineageMetadataColorAccent("out_of_date", "outOfDateFunctions")).toBe("#d9822b");
    expect(workflowLineageMetadataColorAccent("up_to_date", "outOfDateFunctions")).toBe("#238551");
  });

  it("derives official usage and organization values from declared payload fields", () => {
    const workshop = node("workshop", {
      projectBinding: { projectId: "project-port-readiness" },
      updatedAt: "2026-07-30T11:45:00.000Z",
      workflowLineageUsage: { viewsLastFourWeeks: 42 }
    });
    const logic = node("aip", {
      source: { repositoryId: "repository-maritime-functions" }
    });

    expect(workflowLineageMetadataColorValue(workshop, "usage")).toBe("42");
    expect(workflowLineageMetadataColorValue(workshop, "applicationViews")).toBe("42");
    expect(workflowLineageMetadataColorValue(workshop, "project")).toBe("project-port-readiness");
    expect(workflowLineageMetadataColorValue(workshop, "lastModified")).toBe("2026-07");
    expect(workflowLineageMetadataColorValue(logic, "functionsRepository"))
      .toBe("repository-maritime-functions");
  });

  it("does not enable unsupported modes from suggestive but unrelated fields", () => {
    const unrelated = node("source", {
      applicationViews: 12,
      expiresAt: "2026-08-31T00:00:00.000Z",
      projectLabel: "Not an authoritative project field"
    });
    const modes = workflowLineageAvailableMetadataColorModes([unrelated]);

    expect(workflowLineageMetadataColorValue(unrelated, "applicationViews")).toBeNull();
    expect(workflowLineageMetadataColorValue(unrelated, "automationExpiration")).toBeNull();
    expect(workflowLineageMetadataColorValue(unrelated, "project")).toBeNull();
    expect(modes).not.toContain("applicationViews");
    expect(modes).not.toContain("automationExpiration");
    expect(modes).not.toContain("project");
  });

  it("only treats expiration as authoritative for automation contracts", () => {
    const automation = node("source", {
      workflowLineageAutomation: {
        expiresAt: "2026-08-31T00:00:00.000Z"
      }
    }, "automation_registry");

    expect(workflowLineageMetadataColorValue(automation, "automationExpiration"))
      .toBe("2026-08-31T00:00:00.000Z");
    expect(workflowLineageAvailableMetadataColorModes([automation]))
      .toContain("automationExpiration");
  });
});

function node(
  kind: WorkflowLineageNode["kind"],
  payload: unknown,
  sourceContract = "test"
): WorkflowLineageNode {
  return {
    branchState: "live",
    icon: "cube",
    id: `${kind}-node`,
    kind,
    label: `${kind} node`,
    payload,
    provenance: {
      confidence: "declared",
      diagnostics: [],
      sourceContract
    },
    status: "ready",
    subtitle: "",
    x: 0,
    y: 0
  };
}
