import type { DataConnectionSource } from "#shared/data-connection";

export const WINDCHILL_SOURCE_ACL_REVIEW_MARKING = "windchill:source-acl-parity-reviewed";

const WINDCHILL_BLOCKER =
  `Windchill sync is blocked until a named source security policy, a bounded read principal set, and the ${WINDCHILL_SOURCE_ACL_REVIEW_MARKING} marking confirm source-ACL parity review.`;

/**
 * External sources whose rows do not carry authoritative per-object ACLs must
 * pass a source-specific publication boundary before entering the mirror.
 * Keep this policy at the generic connector boundary so the sync executor does
 * not depend on vendor adapter modules.
 */
export function sourceAclPublicationBlocker(source: DataConnectionSource): string | undefined {
  if (source.kind !== "windchill-wrs") return undefined;
  const security = source.security;
  const policyId = security?.policyId?.trim();
  const principals = [
    ...(security?.read?.actors ?? []),
    ...(security?.read?.groups ?? [])
  ].map((value) => value.trim()).filter(Boolean);
  const hasExplicitPolicy = Boolean(policyId && !policyId.startsWith("connector:"));
  const reviewRecorded = security?.markings.includes(WINDCHILL_SOURCE_ACL_REVIEW_MARKING) === true;
  return hasExplicitPolicy && principals.length > 0 && reviewRecorded ? undefined : WINDCHILL_BLOCKER;
}
