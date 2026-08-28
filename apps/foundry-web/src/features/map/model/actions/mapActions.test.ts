import type { ActionTypePreflightResponse, WriteProposalRecord } from "#shared/actions";
import { describe, expect, it } from "vitest";
import type { ActionType } from "../../../../shared/types";
import type { MapSelection } from "../shared/mapTypes";
import {
  mapActionInitialDrafts,
  mapActionOperatorParameters,
  mapActionApplicationTerminal,
  mapActionSubmission,
  mapAvailableActions,
  mapApplicableActions
} from "./mapActions";

describe("Map actions", () => {
  it("hydrates Action form drafts from Workshop defaults without mutating the binding", () => {
    const defaults = {
      "action.route": {
        reason: "Monitor wind exposure",
        speed: "12.5"
      }
    };
    const drafts = mapActionInitialDrafts("action.route", defaults);
    expect(drafts).toEqual(defaults["action.route"]);
    drafts.reason = "Operator override";
    expect(defaults["action.route"].reason).toBe("Monitor wind exposure");
    expect(mapActionInitialDrafts("action.missing", defaults)).toEqual({});
  });

  it("applies the Workshop available-actions allowlist without changing registry order", () => {
    const actions = [{ id: "inspect" }, { id: "route" }, { id: "close" }];
    expect(mapAvailableActions(actions, ["close", "inspect"])).toEqual([
      { id: "inspect" },
      { id: "close" }
    ]);
    expect(mapAvailableActions(actions, [])).toEqual([]);
    expect(mapAvailableActions(actions)).toBe(actions);
  });

  it("fires success only for an actually executed proposal", () => {
    const proposal = { status: "draft" } as WriteProposalRecord;
    expect(mapActionApplicationTerminal(proposal)).toBeNull();
    expect(mapActionApplicationTerminal({ ...proposal, status: "approved" })).toBeNull();
    expect(mapActionApplicationTerminal({ ...proposal, status: "executed" })).toBe("applied");
    expect(mapActionApplicationTerminal({ ...proposal, status: "failed" })).toBe("failed");
  });

  it("discovers only proposal actions for the selected object in the active project", () => {
    const selection = mapSelection();
    const matching = actionType();
    const actions = mapApplicableActions([
      matching,
      actionType({ id: "other-project", projectId: "project-two" }),
      actionType({
        id: "other-object",
        ontology: {
          primaryObjectType: "PortCall",
          affectedObjectTypes: ["PortCall"],
          effectObjectTypes: []
        }
      }),
      actionType({ id: "executor", executionMode: "executor_v0" })
    ], selection, "project-one");

    expect(actions.map((action) => action.id)).toEqual([matching.id]);
  });

  it("uses preflight-prefilled object references and validates operator inputs", () => {
    const action = actionType();
    const preflight = actionPreflight();
    expect(mapActionOperatorParameters(action, preflight).map((parameter) => parameter.id))
      .toEqual(["watchReason", "rationale"]);
    expect(mapActionSubmission(action, preflight, { watchReason: "data_quality" }))
      .toEqual({ missingParameterId: "rationale" });
    expect(mapActionSubmission(action, preflight, {
      watchReason: "data_quality",
      rationale: "Review the latest reporting-point source."
    })).toEqual({
      submission: {
        parameters: {
          reportingPoint: {
            objectTypeId: "MaritimeReportingPoint",
            objectId: "mpa-bedok-light"
          },
          watchReason: "data_quality",
          rationale: "Review the latest reporting-point source."
        },
        rationale: "Review the latest reporting-point source."
      }
    });
  });
});

function actionType(overrides: Partial<ActionType> = {}): ActionType {
  return {
    id: "sg.maritime.propose_reporting_point_watch",
    version: "1.3.0",
    title: "Propose reporting-point watch",
    description: "",
    projectId: "project-one",
    operation: "sg.maritime.propose_reporting_point_watch",
    objectTypes: ["MaritimeReportingPoint"],
    ontology: {
      primaryObjectType: "MaritimeReportingPoint",
      affectedObjectTypes: ["MaritimeReportingPoint"],
      effectObjectTypes: []
    },
    riskLevel: "medium",
    executionMode: "proposal_only",
    approvalRequired: true,
    realWriteEnvironmentFlag: "PLATFORM_REAL_WRITE_ENABLED",
    parameters: [
      {
        id: "reportingPoint",
        label: "Reporting point",
        type: "object_ref",
        required: true,
        objectType: "MaritimeReportingPoint"
      },
      {
        id: "watchReason",
        label: "Watch reason",
        type: "enum",
        required: true,
        enumValues: ["data_quality", "operational_monitoring"]
      },
      { id: "rationale", label: "Rationale", type: "string", required: true }
    ],
    validationRules: [],
    effects: [],
    requiredToolboxes: [],
    guardrails: [],
    ...overrides
  };
}

function mapSelection(): MapSelection {
  return {
    objectTypeId: "MaritimeReportingPoint",
    objectId: "mpa-bedok-light",
    displayName: "Bedok Light",
    bindingId: "coordinates",
    point: {
      id: "MaritimeReportingPoint:mpa-bedok-light:coordinates",
      objectTypeId: "MaritimeReportingPoint",
      objectId: "mpa-bedok-light",
      displayName: "Bedok Light",
      latitude: 1.309,
      longitude: 103.932,
      bindingId: "coordinates"
    }
  };
}

function actionPreflight(): ActionTypePreflightResponse {
  return {
    ok: true,
    kind: "action_type_preflight",
    generatedAt: "2026-07-24T00:00:00.000Z",
    status: "ready_for_input",
    policy: { id: "reporting-point-watch", version: "1.0.0", registered: true },
    actionType: {
      id: "sg.maritime.propose_reporting_point_watch",
      version: "1.3.0",
      title: "Propose reporting-point watch",
      executionMode: "proposal_only",
      approvalRequired: true,
      riskLevel: "medium"
    },
    target: {
      objectTypeId: "MaritimeReportingPoint",
      objectId: "mpa-bedok-light",
      properties: {},
      evidencePropertyIds: [],
      missingEvidencePropertyIds: [],
      snapshotDigest: "digest"
    },
    model: {
      required: false,
      configured: false,
      bound: false,
      registryStatus: "unconfigured"
    },
    authorization: {
      allowedRoles: [],
      principalRoles: [],
      roleMatched: true,
      allowedGroups: [],
      principalGroups: [],
      groupMatched: true,
      requiredActorMarkings: [],
      verifiedActorMarkings: [],
      missingActorMarkings: []
    },
    requestContract: {
      readOnly: true,
      executable: false,
      approvalRequired: true,
      proposalOnly: true,
      objectParameterId: "reportingPoint",
      requiredParameterIds: ["reportingPoint", "watchReason", "rationale"],
      prefilledParameters: {
        reportingPoint: {
          objectTypeId: "MaritimeReportingPoint",
          objectId: "mpa-bedok-light"
        }
      },
      missingParameterIds: ["watchReason", "rationale"],
      basisDigest: "digest",
      idempotencyKey: "action-preflight:digest",
      proposalKeyDerivation: "sha256(preflight_basis_digest + canonical_submitted_parameters)"
    },
    gates: [],
    blockers: [],
    warnings: [],
    nextActions: []
  };
}
