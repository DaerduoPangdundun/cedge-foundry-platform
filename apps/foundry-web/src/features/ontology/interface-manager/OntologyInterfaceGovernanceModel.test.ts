import { describe, expect, it } from "vitest";
import type { PlatformProjectRecord } from "../../../shared/types";
import {
  interfaceHistoryRows,
  interfacePermissionModel,
  interfaceWorkingStates
} from "./OntologyInterfaceGovernanceModel";

const MARITIME_PROJECT_ID = "project-singapore-maritime-operations-english-86949451";
const MARITIME_INTERFACE_ID = "singapore-maritime-governance-resource";

describe("Ontology interface governance model with current maritime resources", () => {
  it("resolves project permissioning from the Singapore maritime project binding", () => {
    const project: PlatformProjectRecord = {
      projectId: MARITIME_PROJECT_ID,
      name: "新加坡航运",
      portfolio: "Speed",
      role: "owner"
    } as PlatformProjectRecord;

    const model = interfacePermissionModel({
      projectId: MARITIME_PROJECT_ID,
      resourceId: MARITIME_INTERFACE_ID,
      resourceType: "ontology-interface"
    }, [project]);

    expect(model.mode).toBe("project");
    expect(model.project?.projectId).toBe(MARITIME_PROJECT_ID);
    expect(model.project?.role).toBe("owner");
  });

  it("preserves the current empty working-state result for the maritime governance interface", () => {
    const states = interfaceWorkingStates(MARITIME_INTERFACE_ID, []);
    const rows = interfaceHistoryRows(states, new Map());

    expect(states).toEqual([]);
    expect(rows).toEqual([]);
  });
});
