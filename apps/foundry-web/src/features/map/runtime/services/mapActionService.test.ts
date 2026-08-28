import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ActionType } from "../../../../shared/types";
import type { MapDrawing } from "../../model/tools/mapTools";

const apiMocks = vi.hoisted(() => ({ apiGet: vi.fn(), apiPost: vi.fn() }));
vi.mock("../../../../shared/api", () => ({
  apiGet: apiMocks.apiGet,
  apiPost: apiMocks.apiPost
}));

import { createMapGeometryActionProposal } from "./mapActionService";

describe("Map Action service", () => {
  beforeEach(() => {
    apiMocks.apiGet.mockReset();
    apiMocks.apiPost.mockReset();
  });

  it("submits drawn geometry through the governed project Action proposal endpoint", async () => {
    apiMocks.apiPost.mockResolvedValue({ proposal: { proposalId: "proposal-one" } });
    const drawing: MapDrawing = {
      id: "shape-one",
      shape: "polygon",
      coordinates: [[103.8, 1.3], [103.9, 1.3], [103.8, 1.3]]
    };
    await createMapGeometryActionProposal(actionType, drawing, {
      parameters: {
        geometry: JSON.stringify({
          type: "Polygon",
          coordinates: [[[103.8, 1.3], [103.9, 1.3], [103.8, 1.3]]]
        })
      },
      rationale: "Governed test"
    });

    expect(apiMocks.apiPost).toHaveBeenCalledTimes(1);
    const [path, body] = apiMocks.apiPost.mock.calls[0]!;
    expect(path).toContain("/api/proposals?");
    expect(path).toContain("projectId=project-one");
    expect(path).toContain("resourceId=action-resource-one");
    expect(body).toMatchObject({
      actionTypeId: "create-zone",
      projectId: "project-one",
      resourceId: "action-resource-one",
      resourceType: "action-type",
      question: "Create zone: polygon",
      persist: true,
      rationale: "Governed test"
    });
    expect(body).not.toHaveProperty("target");
  });

  it("fails closed without a project-scoped Action Type", async () => {
    await expect(createMapGeometryActionProposal(
      { ...actionType, projectId: undefined, resourceId: undefined },
      { id: "point-one", shape: "point", coordinates: [[103.8, 1.3]] },
      { parameters: {}, rationale: "" }
    )).rejects.toThrow("project-scoped Action Type");
    expect(apiMocks.apiPost).not.toHaveBeenCalled();
  });
});

const actionType: ActionType = {
  id: "create-zone",
  version: "1.0.0",
  title: "Create zone",
  description: "",
  projectId: "project-one",
  resourceId: "action-resource-one",
  resourceType: "action-type",
  operation: "create",
  objectTypes: ["Zone"],
  ontology: {
    primaryObjectType: "Zone",
    affectedObjectTypes: ["Zone"],
    effectObjectTypes: ["Zone"]
  },
  riskLevel: "medium",
  executionMode: "proposal_only",
  approvalRequired: true,
  realWriteEnvironmentFlag: "ACTION_WRITE_ENABLED",
  parameters: [],
  validationRules: [],
  effects: [],
  requiredToolboxes: [],
  guardrails: []
};
