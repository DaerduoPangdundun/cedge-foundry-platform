import type {
  ActionAccessConstraintsDefinition,
  ActionSecurityBoundaryDefinition
} from "#shared/actions";
import type { ActionType } from "../../../shared/types";

export interface GovernedActionAuthorization {
  allowedGroups: string[];
  approvalGroups: string[];
  accessConstraints?: ActionAccessConstraintsDefinition;
}

export interface ActionAuthorizationIssue {
  code: "approval_group_not_allowed" | "read_write_declassification";
  severity: "warning" | "error";
  values: string[];
}

export function emptyActionSecurityBoundary(): ActionSecurityBoundaryDefinition {
  return {
    classification: { mode: "all", markingIds: [] },
    mandatoryMarkingIds: [],
    organizationIds: []
  };
}

export function editableActionAuthorization(actionType: ActionType): GovernedActionAuthorization {
  const authorization = actionType.authorization;
  return {
    allowedGroups: normalizedIdentifiers(authorization?.allowedGroups),
    approvalGroups: normalizedIdentifiers(authorization?.approvalGroups),
    ...(authorization?.accessConstraints ? {
      accessConstraints: {
        enabled: true,
        version: "read-write-v1",
        read: normalizedBoundary(authorization.accessConstraints.read),
        write: normalizedBoundary(authorization.accessConstraints.write)
      }
    } : {})
  };
}

export function parseActionAuthorizationIdentifiers(value: string): string[] {
  return normalizedIdentifiers(value.split(/[\n,]/));
}

export function actionAuthorizationIssues(
  authorization: GovernedActionAuthorization
): ActionAuthorizationIssue[] {
  const issues: ActionAuthorizationIssue[] = [];
  const allowedGroups = new Set(authorization.allowedGroups);
  const approvalGroupOutsideAllowed = authorization.allowedGroups.length
    ? authorization.approvalGroups.filter((group) => !allowedGroups.has(group))
    : [];
  if (approvalGroupOutsideAllowed.length) {
    issues.push({
      code: "approval_group_not_allowed",
      severity: "warning",
      values: approvalGroupOutsideAllowed
    });
  }
  if (authorization.accessConstraints
    && canonicalBoundary(authorization.accessConstraints.read)
      !== canonicalBoundary(authorization.accessConstraints.write)) {
    issues.push({
      code: "read_write_declassification",
      severity: "warning",
      values: []
    });
  }
  return issues;
}

export function actionAuthorizationHasRetiredConfiguration(actionType: ActionType): boolean {
  const authorization = actionType.authorization;
  return Boolean(
    authorization?.allowedRoles?.length
    || authorization?.approvalRoles?.length
    || authorization?.deniedRoles?.length
    || authorization?.requiredActorMarkings?.length
    || authorization?.allowedObjectMarkings?.length
    || authorization?.blockedObjectMarkings?.length
    || authorization?.actorMarkingGrants?.length
  );
}

export function actionAuthorizationConfiguredCount(
  authorization: GovernedActionAuthorization
): number {
  const constraints = authorization.accessConstraints;
  return authorization.allowedGroups.length
    + authorization.approvalGroups.length
    + (constraints
      ? [constraints.read, constraints.write].reduce((total, boundary) => total
          + boundary.classification.markingIds.length
          + boundary.mandatoryMarkingIds.length
          + boundary.organizationIds.length, 0)
      : 0);
}

function normalizedBoundary(boundary: ActionSecurityBoundaryDefinition): ActionSecurityBoundaryDefinition {
  return {
    classification: {
      mode: boundary.classification.mode === "any" ? "any" : "all",
      markingIds: normalizedIdentifiers(boundary.classification.markingIds)
    },
    mandatoryMarkingIds: normalizedIdentifiers(boundary.mandatoryMarkingIds),
    organizationIds: normalizedIdentifiers(boundary.organizationIds)
  };
}

function canonicalBoundary(boundary: ActionSecurityBoundaryDefinition): string {
  const normalized = normalizedBoundary(boundary);
  return JSON.stringify({
    classification: {
      mode: normalized.classification.mode,
      markingIds: [...normalized.classification.markingIds].sort()
    },
    mandatoryMarkingIds: [...normalized.mandatoryMarkingIds].sort(),
    organizationIds: [...normalized.organizationIds].sort()
  });
}

function normalizedIdentifiers(values: string[] | undefined): string[] {
  return [...new Set((values ?? []).map((value) => value.trim()).filter(Boolean))];
}
