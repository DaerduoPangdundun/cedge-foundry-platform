import { describe, expect, it } from "vitest";
import type { ActionType, Selection } from "../../../shared/types";
import {
  actionPreflightTargetFromSelection,
  actionTypePreflightPath
} from "./actionPreflightClient";

describe("action preflight client", () => {
  it("prefers the explicit Gotham operational focus carried by the Action selection", () => {
    const selection: Selection = {
      type: "actionType",
      id: "request-assessment",
      payload: {
        operationalFocus: { objectTypeId: "PortCall", objectId: "port-call-one" }
      }
    };

    expect(actionPreflightTargetFromSelection(
      selection,
      "?gothamFocusObjectTypeId=Vessel&gothamFocusObjectId=vessel-one"
    )).toEqual({ objectTypeId: "PortCall", objectId: "port-call-one" });
  });

  it("restores the target from preserved Gotham route focus", () => {
    expect(actionPreflightTargetFromSelection(
      { type: "actionType", id: "request-assessment", payload: {} },
      "?gothamFocusObjectTypeId=PortCall&gothamFocusObjectId=port%3Aone"
    )).toEqual({ objectTypeId: "PortCall", objectId: "port:one" });
  });

  it("builds a resource-scoped, encoded and read-only preflight path", () => {
    expect(actionTypePreflightPath(action(), {
      objectTypeId: "PortCall",
      objectId: "name:tenaga baru/id:1"
    })).toBe(
      "/api/action-types/sg.maritime.request_port_call_readiness_assessment/preflight"
      + "?projectId=project-singapore&resourceId=sg-maritime-actions&resourceType=action-type"
      + "&objectTypeId=PortCall&objectId=name%3Atenaga+baru%2Fid%3A1"
    );
  });

  it("refuses a focus that does not match the Action primary object type", () => {
    expect(actionTypePreflightPath(action(), {
      objectTypeId: "Vessel",
      objectId: "vessel-one"
    })).toBeNull();
  });
});

function action(): ActionType {
  return {
    id: "sg.maritime.request_port_call_readiness_assessment",
    version: "1.0.0",
    title: "Request assessment",
    description: "",
    projectId: "project-singapore",
    resourceId: "sg-maritime-actions",
    resourceType: "action-type",
    operation: "request_assessment",
    objectTypes: ["PortCall"],
    ontology: {
      primaryObjectType: "PortCall",
      affectedObjectTypes: ["PortCall"],
      effectObjectTypes: []
    },
    riskLevel: "medium",
    executionMode: "proposal_only",
    approvalRequired: true,
    realWriteEnvironmentFlag: "PLATFORM_REAL_WRITE_ENABLED",
    parameters: [],
    validationRules: [],
    effects: [],
    requiredToolboxes: [],
    guardrails: []
  };
}
