import { describe, expect, it } from "vitest";
import type { ActionType } from "../../../shared/types";
import {
  actionTypeAuthorizationRevisionPayload,
  actionTypeBranchingRevisionPayload,
  actionTypeFormSectionsRevisionPayload,
  actionTypeOverviewRevisionPayload,
  actionTypeMonitoringRevisionPayload,
  actionTypeRevertConfigurationRevisionPayload,
  actionTypeVisualRevisionPayload,
  governedExternalTaskRevisionPayload
} from "./ActionTypeRevisionModel";

const actionType = {
  id: "example.review-vessel",
  version: "1.0.0",
  title: "Review vessel",
  name: "Review vessel",
  description: "Original description",
  icon: "flash",
  iconColor: "#6f5fba",
  operation: "update",
  objectTypes: ["Vessel"],
  ontology: { primaryObjectType: "Vessel" },
  riskLevel: "medium",
  executionMode: "proposal_only",
  approvalRequired: true,
  realWriteEnvironmentFlag: "REAL_WRITE_ENABLED",
  parameters: [],
  form: { layout: "form", contentOrder: ["vessel"] },
  formContentOrder: ["vessel"],
  submissionCriteria: {
    logic: "all",
    conditions: [{
      id: "open-vessel",
      left: { source: "parameter", parameterId: "vessel", propertyId: "status" },
      operator: "is",
      right: { source: "static", value: "Open" }
    }],
    failureMessage: "The vessel must be open."
  },
  branching: {
    webhooks: "disabled",
    functionsWithExternalCalls: "blocked",
    notifications: "branch_owner"
  },
  revertButtonAfterSubmission: true,
  monitoring: {
    rules: [{
      id: "failures",
      kind: "failures",
      windowMinutes: 60,
      thresholdCount: 2,
      severity: "warning",
      enabled: true
    }]
  },
  validationRules: [],
  effects: [],
  requiredToolboxes: [],
  preflight: { enabled: true },
  guardrails: [],
  projectBinding: {
    projectId: "project-1",
    resourceId: "resource-1",
    resourceType: "action_type",
    resourceName: "Review vessel"
  }
} as unknown as ActionType;

describe("ActionTypeRevisionModel", () => {
  it("updates display metadata without changing the API name or governed bindings", () => {
    const payload = actionTypeOverviewRevisionPayload(
      actionType,
      "  Review vessel movement  ",
      "  Updated description  "
    );

    expect(payload).toMatchObject({
      id: "example.review-vessel",
      title: "Review vessel movement",
      name: "Review vessel movement",
      description: "Updated description",
      icon: "flash",
      iconColor: "#6f5fba",
      preflight: { enabled: true },
      form: { layout: "form", contentOrder: ["vessel"] },
      submissionCriteria: {
        logic: "all",
        failureMessage: "The vessel must be open."
      },
      branching: {
        webhooks: "disabled",
        functionsWithExternalCalls: "blocked",
        notifications: "branch_owner"
      },
      revertButtonAfterSubmission: true,
      monitoring: {
        rules: [{ id: "failures" }]
      },
      projectId: "project-1"
    });
  });

  it("preserves metadata when creating visual and governed-task revisions", () => {
    expect(actionTypeVisualRevisionPayload(actionType, "star", "#123456")).toMatchObject({
      title: "Review vessel",
      description: "Original description",
      icon: "star",
      iconColor: "#123456",
      preflight: { enabled: true }
    });
    expect(governedExternalTaskRevisionPayload(actionType, " worker.review ")).toMatchObject({
      title: "Review vessel",
      icon: "flash",
      executor: {
        governedTaskId: "worker.review",
        isolation: "external_worker"
      }
    });
  });

  it("updates only the governed Action revert configuration", () => {
    expect(actionTypeRevertConfigurationRevisionPayload(actionType, false)).toMatchObject({
      id: "example.review-vessel",
      title: "Review vessel",
      parameters: [],
      revertButtonAfterSubmission: false,
      projectId: "project-1"
    });
  });

  it("saves form sections without dropping the rest of the governed definition", () => {
    expect(actionTypeFormSectionsRevisionPayload(actionType, [{
      id: "details",
      title: "Details",
      columns: 2,
      parameterIds: ["vessel"],
      secondColumnParameterIds: ["vessel"],
      collapsible: true
    }])).toMatchObject({
      id: "example.review-vessel",
      title: "Review vessel",
      submissionCriteria: { failureMessage: "The vessel must be open." },
      form: {
        layout: "form",
        contentOrder: [],
        sections: [{
          id: "details",
          columns: 2,
          parameterIds: ["vessel"]
        }]
      }
    });
  });

  it("updates monitoring rules without dropping the rest of the Action definition", () => {
    expect(actionTypeMonitoringRevisionPayload(actionType, {
      rules: [{
        id: "duration",
        kind: "duration_p95",
        windowMinutes: 15,
        thresholdMs: 2_000,
        severity: "critical",
        enabled: true
      }]
    })).toMatchObject({
      id: "example.review-vessel",
      revertButtonAfterSubmission: true,
      monitoring: {
        rules: [{ id: "duration", thresholdMs: 2_000 }]
      },
      projectId: "project-1"
    });
  });

  it("replaces retired authorization with the governed group and read/write contract", () => {
    const legacyActionType = {
      ...actionType,
      authorization: {
        allowedRoles: ["legacy-operator"],
        actorMarkingGrants: [{ marking: "legacy-marking", roles: ["legacy-operator"] }]
      }
    } as ActionType;
    const payload = actionTypeAuthorizationRevisionPayload(legacyActionType, {
      allowedGroups: ["operators"],
      approvalGroups: ["reviewers"],
      accessConstraints: {
        enabled: true,
        version: "read-write-v1",
        read: {
          classification: { mode: "all", markingIds: ["classification:internal"] },
          mandatoryMarkingIds: ["project:maritime"],
          organizationIds: []
        },
        write: {
          classification: { mode: "all", markingIds: ["classification:internal"] },
          mandatoryMarkingIds: ["project:maritime"],
          organizationIds: []
        }
      }
    });

    expect(payload).toMatchObject({
      id: "example.review-vessel",
      submissionCriteria: { failureMessage: "The vessel must be open." },
      authorization: {
        allowedGroups: ["operators"],
        approvalGroups: ["reviewers"],
        accessConstraints: {
          version: "read-write-v1",
          read: { mandatoryMarkingIds: ["project:maritime"] },
          write: { mandatoryMarkingIds: ["project:maritime"] }
        }
      }
    });
    expect(payload.authorization).not.toHaveProperty("allowedRoles");
    expect(payload.authorization).not.toHaveProperty("actorMarkingGrants");
  });

  it("updates branch execution policy without dropping the Action contract", () => {
    expect(actionTypeBranchingRevisionPayload(actionType, {
      webhooks: "enabled",
      functionsWithExternalCalls: "enabled",
      notifications: "default_recipients"
    })).toMatchObject({
      id: "example.review-vessel",
      submissionCriteria: { failureMessage: "The vessel must be open." },
      branching: {
        webhooks: "enabled",
        functionsWithExternalCalls: "enabled",
        notifications: "default_recipients"
      },
      monitoring: { rules: [{ id: "failures" }] }
    });
  });
});
