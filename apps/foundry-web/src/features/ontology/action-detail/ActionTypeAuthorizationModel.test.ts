import { describe, expect, it } from "vitest";
import type { ActionType } from "../../../shared/types";
import {
  actionAuthorizationHasRetiredConfiguration,
  actionAuthorizationIssues,
  editableActionAuthorization,
  parseActionAuthorizationIdentifiers
} from "./ActionTypeAuthorizationModel";

describe("ActionTypeAuthorizationModel", () => {
  it("normalizes governed identifiers and excludes retired role fields", () => {
    const actionType = {
      authorization: {
        allowedGroups: [" operators ", "operators", "reviewers"],
        approvalGroups: ["reviewers"],
        requiredActorMarkings: [" project:one "],
        allowedRoles: ["legacy-role"],
        accessConstraints: {
          enabled: true,
          version: "read-write-v1",
          read: {
            classification: { mode: "all", markingIds: [" internal ", "internal"] },
            mandatoryMarkingIds: ["need-to-know"],
            organizationIds: []
          },
          write: {
            classification: { mode: "any", markingIds: ["internal"] },
            mandatoryMarkingIds: [],
            organizationIds: ["maritime"]
          }
        }
      }
    } as unknown as ActionType;
    expect(editableActionAuthorization(actionType)).toEqual({
      allowedGroups: ["operators", "reviewers"],
      approvalGroups: ["reviewers"],
      accessConstraints: {
        enabled: true,
        version: "read-write-v1",
        read: {
          classification: { mode: "all", markingIds: ["internal"] },
          mandatoryMarkingIds: ["need-to-know"],
          organizationIds: []
        },
        write: {
          classification: { mode: "any", markingIds: ["internal"] },
          mandatoryMarkingIds: [],
          organizationIds: ["maritime"]
        }
      }
    });
    expect(actionAuthorizationHasRetiredConfiguration(actionType)).toBe(true);
  });

  it("parses comma and line separated identifiers deterministically", () => {
    expect(parseActionAuthorizationIdentifiers("operators, reviewers\noperators\n  ")).toEqual([
      "operators", "reviewers"
    ]);
  });

  it("warns for approval groups outside the allow-list and read/write declassification", () => {
    expect(actionAuthorizationIssues({
      allowedGroups: ["operators"],
      approvalGroups: ["reviewers"],
      accessConstraints: {
        enabled: true,
        version: "read-write-v1",
        read: {
          classification: { mode: "all", markingIds: ["secret"] },
          mandatoryMarkingIds: ["need-to-know"],
          organizationIds: ["maritime"]
        },
        write: {
          classification: { mode: "all", markingIds: ["internal"] },
          mandatoryMarkingIds: [],
          organizationIds: ["maritime"]
        }
      }
    })).toEqual([
      {
        code: "approval_group_not_allowed",
        severity: "warning",
        values: ["reviewers"]
      },
      {
        code: "read_write_declassification",
        severity: "warning",
        values: []
      }
    ]);
  });
});
