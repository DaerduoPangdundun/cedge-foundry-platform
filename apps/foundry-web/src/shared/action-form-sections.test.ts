import { describe, expect, it } from "vitest";
import type { ActionType } from "./types";
import { resolvedActionFormSections } from "./action-form-sections";

describe("Action form sections", () => {
  it("groups parameters into columns and keeps unassigned parameters available", () => {
    const sections = resolvedActionFormSections(action(), {});

    expect(sections.map((section) => section.id)).toEqual(["details", "__unassigned"]);
    expect(sections[0]?.parameters.map((parameter) => parameter.id)).toEqual(["ticket", "priority"]);
    expect(sections[0]?.secondColumnParameterIds).toEqual(["priority"]);
    expect(sections[1]?.parameters.map((parameter) => parameter.id)).toEqual(["comment"]);
  });

  it("applies conditional visibility and collapsed overrides from earlier form values", () => {
    expect(resolvedActionFormSections(action(), { priority: "P2" })[0]).toMatchObject({
      id: "details",
      initiallyCollapsed: false
    });
    expect(resolvedActionFormSections(action(), { priority: "P0" })[0]).toMatchObject({
      id: "details",
      initiallyCollapsed: true
    });
    expect(resolvedActionFormSections(action(), { priority: "hidden" })[0]?.id).toBe("__unassigned");
  });
});

function action(): ActionType {
  return {
    id: "Ticket.change-priority",
    version: "1.0.0",
    operation: "update",
    title: "Change priority",
    description: "",
    objectTypes: ["Ticket"],
    riskLevel: "low",
    executionMode: "proposal_only",
    approvalRequired: false,
    realWriteEnvironmentFlag: "TEST",
    parameters: [
      { id: "ticket", label: "Ticket", type: "object_ref", objectType: "Ticket", required: true },
      { id: "priority", label: "Priority", type: "enum", required: true },
      { id: "comment", label: "Comment", type: "string", required: false }
    ],
    form: {
      layout: "form",
      contentOrder: ["ticket", "priority", "comment"],
      sections: [{
        id: "details",
        title: "Details",
        columns: 2,
        parameterIds: ["ticket", "priority"],
        secondColumnParameterIds: ["priority"],
        collapsible: true,
        overrides: [
          {
            id: "collapse-critical",
            condition: {
              id: "critical",
              left: { source: "parameter", parameterId: "priority" },
              operator: "is",
              right: { source: "static", value: "P0" }
            },
            collapsed: true
          },
          {
            id: "hide-section",
            condition: {
              id: "hidden",
              left: { source: "parameter", parameterId: "priority" },
              operator: "is",
              right: { source: "static", value: "hidden" }
            },
            visibility: "hidden"
          }
        ]
      }]
    },
    validationRules: [],
    effects: [],
    requiredToolboxes: [],
    ontology: {
      primaryObjectType: "Ticket",
      affectedObjectTypes: ["Ticket"],
      effectObjectTypes: ["Ticket"]
    },
    guardrails: []
  };
}
