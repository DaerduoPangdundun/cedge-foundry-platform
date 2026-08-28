import type { ActionTypeDefinition } from "#shared/actions";
import { windchillSourceConfig } from "../windchill_connector_config.js";

const WINDCHILL_REAL_WRITE_FLAG = "WINDCHILL_REAL_WRITE_ENABLED";
const WINDCHILL_APPROVER_GROUPS = ["plm_admin", "change_manager"];
const WINDCHILL_ALLOWED_GROUPS = ["plm_operator", ...WINDCHILL_APPROVER_GROUPS];

export function windchillActionTypes(): ActionTypeDefinition[] {
  const projectIds = windchillSourceConfig().projectIds;
  const baseActions = [
    createPartAction(),
    updateDocumentAction(),
    updateBomAction()
  ];
  if (!projectIds.length) return baseActions;
  return projectIds.flatMap((projectId) =>
    baseActions.map((action) => ({
      ...action,
      projectId,
      projectBinding: {
        projectId,
        source: "windchill-connector"
      }
    }))
  );
}

export function windchillRealWriteEnvironmentFlag(): string {
  return WINDCHILL_REAL_WRITE_FLAG;
}

function createPartAction(): ActionTypeDefinition {
  return {
    ...baseAction("create_part", "Create Windchill part proposal", "Propose creating a new Windchill part through a governed approval workflow.", "create_part", ["WindchillPart"], "high"),
    parameters: [
      parameter("partNumber", "Part number", "string", true, "Windchill part number to reserve or create."),
      parameter("name", "Name", "string", true, "Display name for the proposed part."),
      parameter("contextId", "Context", "string", true, "Windchill product/library context identifier."),
      parameter("contextBind", "Context bind", "string", false, "Optional Windchill WRS Context@odata.bind value for enabled execution."),
      parameter("folderId", "Folder", "string", false, "Optional target folder identifier."),
      parameter("folderBind", "Folder bind", "string", false, "Optional Windchill WRS Folder@odata.bind value for enabled execution."),
      parameter("defaultUnit", "Default unit", "string", false, "Windchill default unit value; defaults to ea."),
      parameter("source", "Source", "string", false, "Windchill source value; defaults to make."),
      parameter("assemblyMode", "Assembly mode", "string", false, "Windchill assembly mode value; defaults to separable."),
      parameter("endItem", "End item", "boolean", false, "Whether the created part is an end item; defaults to true."),
      parameter("traceCode", "Trace code", "string", false, "Change ticket, CAPA id, or external trace reference.")
    ],
    validationRules: [
      validationRule("part-number-required", "proposal", "high", "parameters.partNumber != empty", "Part number is required before a Windchill create-part proposal can be reviewed."),
      validationRule("context-required", "approval", "high", "parameters.contextId != empty", "Windchill context must be bound before approval."),
      validationRule("change-ticket-recommended", "approval", "medium", "evidence.change_ticket present", "Attach a change ticket or approval evidence before approval.", ["change_ticket"])
    ],
    effects: [
      effect("create-windchill-part", "create", "WindchillPart", "Creates a Windchill part only after approval and real-write enablement.", "/Windchill/servlet/odata/ProdMgmt/Parts")
    ]
  };
}

function updateDocumentAction(): ActionTypeDefinition {
  return {
    ...baseAction("update_document", "Update Windchill document proposal", "Propose updating governed Windchill document metadata.", "update_document", ["WindchillDocument"], "high"),
    parameters: [
      parameter("documentNumber", "Document number", "string", true, "Windchill document number to update."),
      parameter("expectedVersion", "Expected version", "string", true, "Windchill document version observed when the proposal was created."),
      parameter("expectedState", "Expected state", "string", false, "Optional lifecycle state observed when the proposal was created."),
      {
        ...parameter("propertyName", "Property", "enum", true, "Document metadata field to update."),
        enumValues: ["Title", "Comments", "Description"]
      },
      parameter("value", "Value", "string", true, "Proposed replacement value."),
      parameter("traceCode", "Trace code", "string", false, "Change ticket, CAPA id, or external trace reference.")
    ],
    validationRules: [
      validationRule("document-number-required", "proposal", "high", "parameters.documentNumber != empty", "Document number is required before a Windchill document update proposal can be reviewed."),
      validationRule("property-required", "proposal", "high", "parameters.propertyName in allowed", "Only governed document metadata fields can be changed through this proposal."),
      validationRule("change-ticket-recommended", "approval", "medium", "evidence.change_ticket present", "Attach a change ticket or approval evidence before approval.", ["change_ticket"])
    ],
    effects: [
      effect("update-windchill-document", "update", "WindchillDocument", "Updates Windchill document metadata only after approval and real-write enablement.", "/Windchill/servlet/odata/DocMgmt/Documents")
    ]
  };
}

function updateBomAction(): ActionTypeDefinition {
  return {
    ...baseAction("update_bom", "Update Windchill BOM proposal", "Propose adding, removing, or changing a Windchill BOM usage link.", "update_bom", ["WindchillPart", "WindchillBomUsage"], "high"),
    parameters: [
      parameter("parentNumber", "Parent part", "string", true, "Parent Windchill part number."),
      parameter("childNumber", "Child part", "string", true, "Child Windchill part number."),
      parameter("expectedVersion", "Expected parent version", "string", true, "Parent part version observed when the BOM proposal was created."),
      parameter("expectedState", "Expected parent state", "string", false, "Optional parent lifecycle state observed when the BOM proposal was created."),
      parameter("quantity", "Quantity", "number", false, "Proposed usage quantity."),
      parameter("unit", "Unit", "string", false, "Usage unit."),
      {
        ...parameter("bomAction", "BOM action", "enum", true, "Whether to add, remove, or change the usage link quantity."),
        enumValues: ["add_use", "remove_use", "update_quantity"]
      },
      parameter("traceCode", "Trace code", "string", false, "Change ticket, CAPA id, or external trace reference.")
    ],
    validationRules: [
      validationRule("parent-child-required", "proposal", "high", "parameters.parentNumber != empty && parameters.childNumber != empty", "Parent and child part numbers are required before a BOM proposal can be reviewed."),
      validationRule("bom-action-required", "proposal", "high", "parameters.bomAction in allowed", "BOM proposal must declare whether it adds or removes usage."),
      validationRule("change-ticket-required", "approval", "high", "evidence.change_ticket present", "Attach a change ticket before approval.", ["change_ticket"])
    ],
    effects: [
      effect("update-windchill-bom-usage", "link", "WindchillBomUsage", "Changes a Windchill parent-child usage link only after approval and real-write enablement.", "/Windchill/servlet/odata/ProdMgmt/PartUses")
    ]
  };
}

function baseAction(
  id: ActionTypeDefinition["id"],
  title: string,
  description: string,
  operation: ActionTypeDefinition["operation"],
  objectTypes: string[],
  riskLevel: ActionTypeDefinition["riskLevel"]
): ActionTypeDefinition {
  const authorizedGroupCondition = {
    id: "windchill-authorized-group",
    left: { source: "current_user" as const, userAttribute: "group_ids" as const },
    operator: "includes_any" as const,
    right: { source: "static" as const, value: WINDCHILL_ALLOWED_GROUPS }
  };
  const submissionFailureMessage = "Windchill Actions require membership in an approved PLM operator or change-management group.";
  return {
    id,
    version: "1.0.0",
    title,
    description,
    operation,
    objectTypes,
    ontology: {
      primaryObjectType: objectTypes[0] ?? "WindchillPart",
      affectedObjectTypes: objectTypes,
      effectObjectTypes: objectTypes
    },
    riskLevel,
    executionMode: "executor_v0",
    approvalRequired: true,
    realWriteEnvironmentFlag: WINDCHILL_REAL_WRITE_FLAG,
    parameters: [],
    submissionCriteria: {
      version: "expression-v1",
      logic: "all",
      conditions: [authorizedGroupCondition],
      failureMessage: submissionFailureMessage,
      root: {
        id: "windchill-submission-root",
        kind: "group",
        operator: "all",
        failureMessage: submissionFailureMessage,
        children: [{
          kind: "condition",
          condition: authorizedGroupCondition,
          failureMessage: submissionFailureMessage
        }]
      }
    },
    validationRules: [],
    effects: [],
    requiredToolboxes: [],
    authorization: {
      allowedGroups: WINDCHILL_ALLOWED_GROUPS,
      approvalGroups: WINDCHILL_APPROVER_GROUPS,
      notes: [
        "Windchill mutations are not executed by Data Connection.",
        "Approval and an explicit real-write executor are required before this action can mutate Windchill."
      ]
    },
    executor: {
      name: "windchill-governed-write-executor-v0",
      supported: true,
      notes: [
        "This ActionType creates governed proposals and supports executor dry-run/outbox execution.",
        `Real Windchill mutation remains disabled unless ${WINDCHILL_REAL_WRITE_FLAG}=true.`
      ]
    },
    guardrails: [
      "Never execute Windchill mutations from Data Connection writeback.",
      "Require explicit approval before any Windchill mutation.",
      "Keep the real-write executor disabled by default."
    ]
  };
}

function parameter(
  id: string,
  label: string,
  type: ActionTypeDefinition["parameters"][number]["type"],
  required: boolean,
  description: string
): ActionTypeDefinition["parameters"][number] {
  return {
    id,
    label,
    type,
    required,
    description
  };
}

function validationRule(
  id: string,
  phase: ActionTypeDefinition["validationRules"][number]["phase"],
  severity: ActionTypeDefinition["validationRules"][number]["severity"],
  expression: string,
  message: string,
  requiredEvidence: string[] = []
): ActionTypeDefinition["validationRules"][number] {
  return {
    id,
    phase,
    severity,
    expression,
    message,
    ...(requiredEvidence.length ? { requiredEvidence } : {})
  };
}

function effect(
  id: string,
  kind: ActionTypeDefinition["effects"][number]["kind"],
  target: string,
  description: string,
  endpoint: string
): ActionTypeDefinition["effects"][number] {
  return {
    id,
    kind,
    target,
    description,
    endpoint
  };
}
