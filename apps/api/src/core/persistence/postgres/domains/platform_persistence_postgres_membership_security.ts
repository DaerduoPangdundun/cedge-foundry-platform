import type { PlatformObjectIndexObjectListOptions } from "../../../../platform/objects/index/platform_object_index_persistence.js";
import type { PlatformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import { indexedObjectWhere } from "./platform_persistence_postgres_object_index_query.js";

export type PostgresMembershipAccess = Pick<PlatformObjectIndexObjectListOptions, "security" | "projectId" | "scope">;

/** Compile every source, intermediate and retention row under the same server
 * authority. Explicit predicates also protect queries run by a database owner. */
export function postgresMembershipSecurity(
  params: unknown[], tenant: PlatformTenantScope, namespace: string,
  access: PostgresMembershipAccess | undefined, ctes: string[],
) {
  const securedTypes = new Map<string, string>();
  const where = (objectTypeId: string, query?: PlatformObjectIndexObjectListOptions) => {
    if (!tenant.organizationId || !tenant.spaceId) throw new Error("Membership requires a verified tenant");
    if (query && (query.objectTypeId !== objectTypeId || query.query?.trim()))
      throw new Error("Live membership requires a matching typed query without full-text search");
    const proof = access?.security.kind === "object_security" ? access.security.recordEvidence : undefined;
    const proofScopeMatches = !proof || (proof.organizationId === tenant.organizationId && proof.spaceId === tenant.spaceId
      && (!access?.projectId || proof.projectId === access.projectId));
    const security = proofScopeMatches ? access?.security : undefined;
    const compiled = indexedObjectWhere(namespace, { organizationId: tenant.organizationId, spaceId: tenant.spaceId }, {
      ...query, objectTypeId,
      ...(access?.projectId ? { projectId: access.projectId } : {}),
      ...(access?.scope ? { scope: access.scope } : {}),
      security: security?.kind === "object_security"
        ? { ...security, objectTypes: security.objectTypes.filter(type => type.id === objectTypeId) }
        : security ?? { kind: "object_security_disabled", reason: "registry_not_configured" },
    });
    const offset = params.length;
    params.push(...compiled.params);
    return compiled.where.join(" and ").replace(/\$(\d+)/g, (_, index) => `$${Number(index) + offset}`);
  };
  const rows = (objectTypeId: string) => {
    const existing = securedTypes.get(objectTypeId);
    if (existing) return existing;
    const alias = `membership_authorized_type_${securedTypes.size}`;
    const predicate = where(objectTypeId);
    ctes.push(`${alias} as materialized (
      select objects.* from platform_active_indexed_objects_view objects where ${predicate}
    )`);
    securedTypes.set(objectTypeId, alias);
    return alias;
  };
  return { where, rows };
}
