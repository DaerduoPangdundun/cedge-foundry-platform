import type { ActionTypeDefinition } from "#shared/actions";
import type { PlatformActionRegistryValidationIssue } from "./platform_action_registry_validation.js";
import { actionAccessConstraintsDiffer } from "../execution/action_security_authorization.js";

export function validatePlatformActionAuthorization(
  actionType: ActionTypeDefinition
): PlatformActionRegistryValidationIssue[] {
  const authorization = actionType.authorization;
  if (!authorization) return [];

  const issues: PlatformActionRegistryValidationIssue[] = [];
  if (authorization.actorMarkingGrants?.length) {
    issues.push(authorizationIssue(
      actionType.id,
      "actorMarkingGrants",
      `ActionType ${actionType.id} authorization.actorMarkingGrants is retired; mandatory markings must come from the verified principal markingIds.`
    ));
  }
  for (const [field, values] of Object.entries({
    requiredActorMarkings: authorization.requiredActorMarkings ?? [],
    allowedObjectMarkings: authorization.allowedObjectMarkings ?? [],
    blockedObjectMarkings: authorization.blockedObjectMarkings ?? []
  })) {
    if (values.length) {
      issues.push(authorizationIssue(
        actionType.id,
        field,
        `ActionType ${actionType.id} authorization.${field} is retired; configure accessConstraints.read and accessConstraints.write.`
      ));
    }
  }
  for (const [field, values] of Object.entries({
    allowedRoles: authorization.allowedRoles ?? [],
    approvalRoles: authorization.approvalRoles ?? [],
    deniedRoles: authorization.deniedRoles ?? []
  })) {
    if (values.length) {
      issues.push(authorizationIssue(
        actionType.id,
        field,
        `ActionType ${actionType.id} authorization.${field} is retired; use group-based authorization and current-user submission criteria.`
      ));
    }
  }

  for (const [field, values] of Object.entries({
    allowedRoles: authorization.allowedRoles ?? [],
    allowedGroups: authorization.allowedGroups ?? [],
    approvalRoles: authorization.approvalRoles ?? [],
    approvalGroups: authorization.approvalGroups ?? [],
    deniedRoles: authorization.deniedRoles ?? [],
    requiredActorMarkings: authorization.requiredActorMarkings ?? [],
    allowedObjectMarkings: authorization.allowedObjectMarkings ?? [],
    blockedObjectMarkings: authorization.blockedObjectMarkings ?? [],
    readClassificationMarkings: authorization.accessConstraints?.read.classification.markingIds ?? [],
    readMandatoryMarkings: authorization.accessConstraints?.read.mandatoryMarkingIds ?? [],
    readOrganizations: authorization.accessConstraints?.read.organizationIds ?? [],
    writeClassificationMarkings: authorization.accessConstraints?.write.classification.markingIds ?? [],
    writeMandatoryMarkings: authorization.accessConstraints?.write.mandatoryMarkingIds ?? [],
    writeOrganizations: authorization.accessConstraints?.write.organizationIds ?? []
  })) {
    for (const duplicate of duplicateAuthorizationIds(values)) {
      issues.push(authorizationIssue(
        actionType.id,
        duplicate,
        `ActionType ${actionType.id} authorization.${field} has duplicate value: ${duplicate}`
      ));
    }
  }

  const allowedRoles = new Set(authorization.allowedRoles ?? []);
  for (const role of authorization.deniedRoles ?? []) {
    if (allowedRoles.has(role)) {
      issues.push(authorizationIssue(
        actionType.id,
        role,
        `ActionType ${actionType.id} authorization role is both allowed and denied: ${role}`
      ));
    }
  }

  const approvalRoles = new Set(authorization.approvalRoles ?? []);
  if (allowedRoles.size) {
    for (const role of approvalRoles) {
      if (!allowedRoles.has(role)) {
        issues.push(authorizationIssue(
          actionType.id,
          role,
          `ActionType ${actionType.id} approval role is not listed in allowedRoles: ${role}`,
          "warning"
        ));
      }
    }
  }

  const allowedGroups = new Set(authorization.allowedGroups ?? []);
  const approvalGroups = new Set(authorization.approvalGroups ?? []);
  if (allowedGroups.size) {
    for (const group of approvalGroups) {
      if (!allowedGroups.has(group)) {
        issues.push(authorizationIssue(
          actionType.id,
          group,
          `ActionType ${actionType.id} approval group is not listed in allowedGroups: ${group}`,
          "warning"
        ));
      }
    }
  }

  const constraints = authorization.accessConstraints;
  if (constraints) {
    if (constraints.version !== "read-write-v1") {
      issues.push(authorizationIssue(
        actionType.id,
        constraints.version,
        `ActionType ${actionType.id} access constraints require version read-write-v1.`
      ));
    }
    for (const [name, boundary] of [["read", constraints.read], ["write", constraints.write]] as const) {
      if (boundary.classification.mode !== "all" && boundary.classification.mode !== "any") {
        issues.push(authorizationIssue(
          actionType.id,
          boundary.classification.mode,
          `ActionType ${actionType.id} ${name} classification mode must be all or any.`
        ));
      }
      for (const [field, values] of Object.entries({
        classificationMarkingIds: boundary.classification.markingIds,
        mandatoryMarkingIds: boundary.mandatoryMarkingIds,
        organizationIds: boundary.organizationIds
      })) {
        if (values.some((value) => !value.trim())) {
          issues.push(authorizationIssue(
            actionType.id,
            `${name}.${field}`,
            `ActionType ${actionType.id} authorization.accessConstraints.${name}.${field} contains an empty identifier.`
          ));
        }
      }
    }
    if (actionAccessConstraintsDiffer(constraints)) {
      issues.push(authorizationIssue(
        actionType.id,
        "read-write-boundary",
        `ActionType ${actionType.id} read and write security differ; publication requires object-security management review for declassification.`,
        "warning"
      ));
    }
  }

  return issues;
}

function authorizationIssue(
  actionTypeId: string,
  value: string,
  message: string,
  severity: PlatformActionRegistryValidationIssue["severity"] = "error"
): PlatformActionRegistryValidationIssue {
  return {
    severity,
    field: "authorization",
    value,
    actionTypeId,
    message
  };
}

function duplicateAuthorizationIds(values: string[]): string[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const value of values.filter(Boolean)) {
    if (seen.has(value)) duplicates.add(value);
    seen.add(value);
  }
  return Array.from(duplicates);
}
