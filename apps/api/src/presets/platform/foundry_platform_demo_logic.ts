import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { LogicFunctionDefinition } from "#shared/logic";
import {
  OFFICIAL_DEMO_INCIDENT_LOGIC_RESOURCE_ID,
  OFFICIAL_DEMO_PROJECT_ID
} from "#shared/projects";
import { localized } from "../core/platform_core_runtime_model.js";
import {
  AIP_LOGIC_INCIDENT_ACTION_TYPE_ID,
  AIP_LOGIC_INCIDENT_LOGIC_FUNCTION_ID,
  AIP_LOGIC_INCIDENT_OBJECT_TYPE_ID
} from "./foundry_platform_demo_ids.js";

const OFFICIAL_DEMO_LOGIC_ASSET_DIR = join(process.cwd(), "apps", "foundry-web", "public", "assets", "demo-logic");

function readOfficialDemoLogicFunction(fileName: string): LogicFunctionDefinition {
  const parsed = JSON.parse(readFileSync(join(OFFICIAL_DEMO_LOGIC_ASSET_DIR, fileName), "utf8")) as Partial<LogicFunctionDefinition>;
  if (
    typeof parsed.id !== "string" ||
    !parsed.title ||
    !Array.isArray(parsed.inputs) ||
    !Array.isArray(parsed.outputs) ||
    !Array.isArray(parsed.blocks) ||
    !parsed.execution ||
    !parsed.projectBinding
  ) {
    throw new Error(`invalid official demo Logic definition asset: ${fileName}`);
  }
  return parsed as LogicFunctionDefinition;
}

const OFFICIAL_DEMO_HALLOWEEN_RAG_LOGIC_FUNCTION = readOfficialDemoLogicFunction("official-demo-halloween-rag-logic.json");
const OFFICIAL_DEMO_SCHOOL_POLICY_LOGIC_FUNCTION = readOfficialDemoLogicFunction("official-demo-school-policy-qa-logic.json");

export const PLATFORM_FOUNDRY_DEMO_LOGIC_FUNCTIONS: LogicFunctionDefinition[] = [
  OFFICIAL_DEMO_HALLOWEEN_RAG_LOGIC_FUNCTION,
  OFFICIAL_DEMO_SCHOOL_POLICY_LOGIC_FUNCTION,
  {
    id: AIP_LOGIC_INCIDENT_LOGIC_FUNCTION_ID,
    title: localized("Flight Training Incident Reporter", "Flight Training Incident Reporter", "Flight Training Incident Reporter"),
    description: localized(
      "Create a governed flight training incident report from submitted report text.",
      "Create a governed flight training incident report from submitted report text.",
      "Create a governed flight training incident report from submitted report text."
    ),
    version: "0.1.0",
    status: "beta",
    inputs: [
      { id: "reportText", label: localized("reportText", "reportText", "reportText"), type: "string", required: true }
    ],
    outputs: [
      {
        id: "llmAnswer",
        label: localized("Use LLM", "Use LLM", "Use LLM"),
        type: "object",
        required: true,
        structFields: [
          { id: "reportTitle", name: "reportTitle", type: "string", required: true },
          { id: "hazardsFound", name: "hazardsFound", type: "string", required: true },
          { id: "severity", name: "severity", type: "string", required: true },
          { id: "followUpSteps", name: "followUpSteps", type: "string", required: true }
        ]
      },
      { id: "incidentReportProposal", label: localized("Incident report proposal", "Incident report proposal", "Incident report proposal"), type: "action_proposal", required: true }
    ],
    blocks: [
      {
        id: "use-llm",
        kind: "use_llm",
        label: localized("Use LLM", "Use LLM", "Use LLM"),
        inputRefs: ["reportText"],
        outputKey: "llmAnswer",
        prompt: localized("Identify hazards, severity, and follow-up steps.", "Identify hazards, severity, and follow-up steps.", "Identify hazards, severity, and follow-up steps."),
        model: "runtime-default"
      },
      {
        id: "create-flight-training-incident-report",
        kind: "apply_action",
        label: localized("Create Flight Training Incident Report with AIP", "Create Flight Training Incident Report with AIP", "Create Flight Training Incident Report with AIP"),
        actionTypeId: AIP_LOGIC_INCIDENT_ACTION_TYPE_ID,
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
        actionTypeId: AIP_LOGIC_INCIDENT_ACTION_TYPE_ID,
        mode: "proposal_only",
        reviewPolicy: "proposal_required"
      }
    ],
    ontologyBinding: { objectTypeIds: [AIP_LOGIC_INCIDENT_OBJECT_TYPE_ID], readPolicy: "current_user" },
    execution: {
      defaultMode: "proposal",
      allowedModes: ["read_only", "proposal"],
      reviewPolicy: "proposal_required",
      auditLevel: "block"
    },
    evalSuiteIds: [],
    tags: ["aip-logic", "object-action-template", "official-demo"],
    updatedAt: "2026-06-21T00:00:00.000Z",
    projectBinding: {
      projectId: OFFICIAL_DEMO_PROJECT_ID,
      resourceId: OFFICIAL_DEMO_INCIDENT_LOGIC_RESOURCE_ID,
      resourceType: "runtime-logic"
    },
    publication: {
      surfaces: ["api", "agent_tool"],
      ontologySpaceId: "ontology-main",
      objectTypeIds: [AIP_LOGIC_INCIDENT_OBJECT_TYPE_ID]
    }
  }
];
