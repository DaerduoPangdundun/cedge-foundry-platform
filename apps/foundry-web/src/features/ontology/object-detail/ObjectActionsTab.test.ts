import { describe, expect, it, vi } from "vitest";
import type { ObjectActionRow } from "../../../shared/ontology-model";
import { apiPost } from "../../../shared/api";
import {
  buildObjectActionPreviewModel,
  createObjectActionProposal,
  defaultActionInputDrafts
} from "./ObjectActionsTab";

vi.mock("../../../shared/api", () => ({ apiPost: vi.fn() }));

describe("ObjectActionsTab governed Action input model", () => {
  it("does not fabricate proposal fields or sample parameter values", () => {
    const action: ObjectActionRow = {
      id: "ontology:FlightTrainingIncidentReport:create",
      title: "Create Flight Training Incident Report with AIP",
      description: "Prepare an incident report proposal.",
      approvalRequired: true,
      riskLevel: "medium",
      toolboxes: [],
      payload: {
        id: "ontology:FlightTrainingIncidentReport:create",
        title: "Create Flight Training Incident Report with AIP",
        description: "Prepare an incident report proposal.",
        version: "1.0.0",
        operation: "create_flight_training_incident_report",
        objectTypes: ["FlightTrainingIncidentReport"],
        ontology: {
          primaryObjectType: "FlightTrainingIncidentReport",
          affectedObjectTypes: ["FlightTrainingIncidentReport"],
          effectObjectTypes: ["FlightTrainingIncidentReport"]
        },
        riskLevel: "medium",
        executionMode: "proposal_only",
        approvalRequired: true,
        realWriteEnvironmentFlag: "PLATFORM_REAL_WRITE_ENABLED",
        parameters: [
          { id: "reportText", label: "Report Text", type: "string", required: true }
        ],
        validationRules: [],
        effects: [],
        requiredToolboxes: [],
        executor: {
          name: "logic_function",
          supported: true,
          notes: ["Bound to logic.use-llm-flight-training-incident"],
          function: { functionId: "logic.use-llm-flight-training-incident" }
        } as never,
        guardrails: []
      }
    };

    const drafts = defaultActionInputDrafts(action);
    const preview = buildObjectActionPreviewModel(action, {
      reportText: "Observed runway clearance mismatch."
    });

    expect(drafts.reportText).toBe("");
    expect(preview.executorFunctionId).toBe("logic.use-llm-flight-training-incident");
    expect(preview.proposalRequired).toBe(true);
    expect(preview.fields).toEqual([{
      id: "reportText",
      label: "Report Text",
      value: "Observed runway clearance mismatch."
    }]);
  });

  it("submits a persisted governed proposal in the Action project scope", async () => {
    const action: ObjectActionRow = {
      id: "update-ticket",
      title: "Update ticket",
      description: "Update the selected ticket.",
      approvalRequired: true,
      riskLevel: "medium",
      toolboxes: [],
      payload: {
        id: "update-ticket",
        title: "Update ticket",
        description: "Update the selected ticket.",
        version: "1",
        projectId: "project-1",
        resourceId: "ontology-resource",
        resourceType: "ontology",
        operation: "unknown",
        objectTypes: ["Ticket"],
        ontology: {
          primaryObjectType: "Ticket",
          affectedObjectTypes: ["Ticket"],
          effectObjectTypes: ["Ticket"]
        },
        riskLevel: "medium",
        executionMode: "proposal_only",
        approvalRequired: true,
        realWriteEnvironmentFlag: "",
        parameters: [
          {
            id: "ticket_object",
            label: "Ticket",
            type: "object_ref",
            objectType: "Ticket",
            required: true
          }
        ],
        validationRules: [],
        effects: [],
        requiredToolboxes: [],
        guardrails: []
      }
    };
    vi.mocked(apiPost).mockResolvedValueOnce({
      proposal: { proposalId: "proposal-1" },
      audit: {}
    } as never);

    await createObjectActionProposal(action, {
      ticket_object: { id: "ticket-7" }
    });

    expect(apiPost).toHaveBeenCalledWith(
      "/api/proposals?projectId=project-1&resourceId=ontology-resource&resourceType=ontology",
      expect.objectContaining({
        actionTypeId: "update-ticket",
        projectId: "project-1",
        target: "ticket-7",
        persist: true,
        parameters: { ticket_object: { id: "ticket-7" } }
      })
    );
  });
});
