import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { LogicFunctionDefinition } from "#shared/logic";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { createStaticLogicService } from "./platform_logic.js";

describe("platform logic action input bindings", () => {
  it("uses explicit variable and literal bindings when previewing action proposals", async () => {
    const logic = createStaticLogicService({
      version: "test",
      functions: [],
      evalSuites: [],
      gaps: [],
      nextActions: [],
      appRoot: process.cwd(),
      persistence: createMemoryPlatformPersistence(),
      llm: {
        complete: async () => ({
          content: JSON.stringify({
            category: "maintenance",
            severity: "low"
          }),
          model: "deepseek-v4-pro"
        })
      }
    });

    const result = await logic.previewFunction({
      function: actionBindingDefinition(),
      input: {
        supportRequestText: "the shower will not turn on"
      },
      mode: "proposal",
      actor: "test",
      dryRun: true
    });

    const actionBlock = result.run.blocks[1];
    assert.equal(actionBlock?.status, "proposed");
    assert.deepEqual(actionBlock?.inputPreview, {
      requestText: "the shower will not turn on",
      category: "maintenance",
      severityRank: 3
    });
    assert.deepEqual((actionBlock?.outputPreview as { input?: unknown } | undefined)?.input, {
      requestText: "the shower will not turn on",
      category: "maintenance",
      severityRank: 3
    });
  });

  it("previews the flight training incident report action proposal from structured LLM fields", async () => {
    const logic = createStaticLogicService({
      version: "test",
      functions: [],
      evalSuites: [],
      gaps: [],
      nextActions: [],
      appRoot: process.cwd(),
      persistence: createMemoryPlatformPersistence(),
      llm: {
        complete: async () => ({
          content: JSON.stringify({
            reportTitle: "Wrong runway alignment at complex intersection",
            hazardsFound: "Runway confusion risk | Complex intersection operations",
            severity: "high",
            followUpSteps: "Review runway identification and readback discipline before the next supervised flight."
          }),
          model: "deepseek-v4-pro"
        })
      }
    });

    const result = await logic.previewFunction({
      function: flightTrainingIncidentReportDefinition(),
      input: {
        reportText: "At a complex intersection, lined up on RWY 18 instead of 36 before noticing"
      },
      mode: "proposal",
      actor: "test",
      dryRun: true
    });

    const actionBlock = result.run.blocks.find((block) => block.blockId === "create-flight-training-incident-report");
    assert.equal(actionBlock?.status, "proposed");
    assert.deepEqual((actionBlock?.outputPreview as { input?: unknown } | undefined)?.input, {
      reportText: "At a complex intersection, lined up on RWY 18 instead of 36 before noticing",
      reportTitle: "Wrong runway alignment at complex intersection",
      hazardsFound: "Runway confusion risk | Complex intersection operations",
      severity: "high",
      followUpSteps: "Review runway identification and readback discipline before the next supervised flight."
    });
    assert.equal(result.run.proposalRequired, true);
    assert.equal(result.run.audit.actionProposals, 1);
  });
});

function actionBindingDefinition(): LogicFunctionDefinition {
  return {
    id: "logic.draft.action_bindings",
    title: "Create support request",
    description: "Create support request proposals from explicit bindings",
    version: "0.1.0",
    status: "draft",
    inputs: [
      { id: "supportRequestText", label: "supportRequestText", type: "string", required: true }
    ],
    outputs: [
      {
        id: "triage",
        label: "Triage",
        type: "object",
        required: true,
        structFields: [
          { id: "category", name: "category", type: "string", required: true },
          { id: "severity", name: "severity", type: "string", required: true }
        ]
      },
      { id: "proposal", label: "Proposal", type: "action_proposal", required: true }
    ],
    blocks: [
      {
        id: "categorize",
        kind: "use_llm",
        label: "Categorize and Determine Severity",
        inputRefs: ["supportRequestText"],
        outputKey: "triage",
        prompt: "Categorize into Amenity, Maintenance, Complaint, or Front Desk. Severity is Low, Medium, High, or Critical.",
        model: "deepseek-v4-pro"
      },
      {
        id: "create-support-request",
        kind: "apply_action",
        label: "Create Support Request",
        actionTypeId: "ontology:SupportRequest:create",
        inputRefs: ["supportRequestText"],
        inputBindings: {
          requestText: "supportRequestText",
          category: "triage.category",
          severityRank: "literal:3"
        },
        outputKey: "proposal"
      }
    ],
    toolBindings: [],
    actionBindings: [
      {
        actionTypeId: "ontology:SupportRequest:create",
        mode: "proposal_only",
        reviewPolicy: "proposal_required"
      }
    ],
    ontologyBinding: { objectTypeIds: ["SupportRequest"], readPolicy: "current_user" },
    execution: {
      defaultMode: "proposal",
      allowedModes: ["read_only", "proposal"],
      reviewPolicy: "proposal_required",
      auditLevel: "block"
    },
    evalSuiteIds: [],
    tags: [],
    updatedAt: "2026-05-24T00:00:00.000Z"
  };
}

function flightTrainingIncidentReportDefinition(): LogicFunctionDefinition {
  return {
    id: "logic.draft.flight_training_incident_report",
    title: "Flight Training Incident Reporter",
    description: "Create a governed flight training incident report from submitted report text.",
    version: "0.1.0",
    status: "draft",
    inputs: [
      { id: "reportText", label: "reportText", type: "string", required: true }
    ],
    outputs: [
      {
        id: "llmAnswer",
        label: "Use LLM",
        type: "object",
        required: true,
        structFields: [
          { id: "reportTitle", name: "reportTitle", type: "string", required: true },
          { id: "hazardsFound", name: "hazardsFound", type: "string", required: true },
          { id: "severity", name: "severity", type: "string", required: true },
          { id: "followUpSteps", name: "followUpSteps", type: "string", required: true }
        ]
      },
      { id: "incidentReportProposal", label: "Incident report proposal", type: "action_proposal", required: true }
    ],
    blocks: [
      {
        id: "use-llm",
        kind: "use_llm",
        label: "Use LLM",
        inputRefs: ["reportText"],
        outputKey: "llmAnswer",
        prompt: "Identify hazards, severity, and follow-up steps.",
        model: "deepseek-v4-pro"
      },
      {
        id: "create-flight-training-incident-report",
        kind: "apply_action",
        label: "Create Flight Training Incident Report with AIP",
        actionTypeId: "ontology:FlightTrainingIncidentReport:create",
        inputRefs: ["reportText", "llmAnswer"],
        inputBindings: {
          reportText: "reportText",
          reportTitle: "llmAnswer.reportTitle",
          hazardsFound: "llmAnswer.hazardsFound",
          severity: "llmAnswer.severity",
          followUpSteps: "llmAnswer.followUpSteps"
        },
        outputKey: "incidentReportProposal"
      }
    ],
    toolBindings: [],
    actionBindings: [
      {
        actionTypeId: "ontology:FlightTrainingIncidentReport:create",
        mode: "proposal_only",
        reviewPolicy: "proposal_required"
      }
    ],
    ontologyBinding: { objectTypeIds: ["FlightTrainingIncidentReport"], readPolicy: "current_user" },
    execution: {
      defaultMode: "proposal",
      allowedModes: ["read_only", "proposal"],
      reviewPolicy: "proposal_required",
      auditLevel: "block"
    },
    evalSuiteIds: [],
    tags: ["aip-logic", "object-action-template"],
    updatedAt: "2026-05-24T00:00:00.000Z"
  };
}
