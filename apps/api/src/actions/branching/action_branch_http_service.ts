import type {
  PlatformActionBranchCatalogRecord,
  PlatformActionBranchService
} from "./action_branch_service.js";
import { ontologyScopedResourceKey, type OntologyBranchObjectIndexEntry } from "#shared/ontology";
import {
  boundedPlatformAuthoritativeTimeout as boundedTimeout,
  createPlatformAuthoritativeHttpClient,
  exactPlatformAuthoritativeText as exactText,
  isPlatformAuthoritativeRecord as isRecord,
  requiredPlatformAuthoritativeText as requiredText,
  uniquePlatformAuthoritativeStrings
} from "../execution/platform_authoritative_http_client.js";

export const PLATFORM_GLOBAL_BRANCHING_ENDPOINT_ENV = "PLATFORM_GLOBAL_BRANCHING_ENDPOINT";
export const PLATFORM_GLOBAL_BRANCHING_TOKEN_FILE_ENV = "PLATFORM_GLOBAL_BRANCHING_BEARER_TOKEN_FILE";
export const PLATFORM_GLOBAL_BRANCHING_TIMEOUT_MS_ENV = "PLATFORM_GLOBAL_BRANCHING_TIMEOUT_MS";

export interface PlatformGlobalBranchingHttpServiceConfig {
  endpoint: string;
  bearerTokenFile: string;
  timeoutMs?: number;
}

export function configuredPlatformActionBranchService(
  env: NodeJS.ProcessEnv = process.env
): PlatformActionBranchService | undefined {
  const endpoint = env[PLATFORM_GLOBAL_BRANCHING_ENDPOINT_ENV]?.trim();
  const bearerTokenFile = env[PLATFORM_GLOBAL_BRANCHING_TOKEN_FILE_ENV]?.trim();
  if (!endpoint && !bearerTokenFile) return undefined;
  if (!endpoint || !bearerTokenFile) {
    throw new Error(
      `${PLATFORM_GLOBAL_BRANCHING_ENDPOINT_ENV} and ${PLATFORM_GLOBAL_BRANCHING_TOKEN_FILE_ENV} must be configured together`
    );
  }
  return createPlatformGlobalBranchingHttpService({
    endpoint,
    bearerTokenFile,
    timeoutMs: boundedTimeout(env[PLATFORM_GLOBAL_BRANCHING_TIMEOUT_MS_ENV])
  });
}

export function createPlatformGlobalBranchingHttpService(
  config: PlatformGlobalBranchingHttpServiceConfig,
  dependencies: {
    fetch?: typeof globalThis.fetch;
    readTokenFile?: (path: string) => Promise<string>;
  } = {}
): PlatformActionBranchService {
  const client = createPlatformAuthoritativeHttpClient({
    serviceName: "Global Branching",
    endpoint: config.endpoint,
    bearerTokenFile: config.bearerTokenFile,
    timeoutMs: config.timeoutMs
  }, dependencies);

  return {
    providerKind: "global_branching",
    async get(input) {
      const branchName = requiredText(input.branchName, "branchName");
      const projectId = requiredText(input.projectId, "projectId");
      const organizationId = requiredText(input.organizationId, "organizationId");
      const spaceId = requiredText(input.spaceId, "spaceId");
      const actor = requiredText(input.actor, "actor");
      const body = await client.request("v1/action-branches/resolve", {
        method: "GET",
        scope: { projectId, organizationId, spaceId, actor },
        query: { branchName, projectId }
      });
      if (body === null) return null;
      return validatedRecord(body, {
        branchName,
        projectId,
        organizationId,
        spaceId,
        actor
      });
    }
  };
}

function validatedRecord(
  value: unknown,
  expected: {
    branchName: string;
    projectId: string;
    organizationId: string;
    spaceId: string;
    actor: string;
  }
): PlatformActionBranchCatalogRecord {
  if (!isRecord(value) || value.ok !== true || value.kind !== "global_branching_action_branch") {
    throw new Error("Global Branching resolve returned an invalid response envelope");
  }
  const branch = isRecord(value.branch) ? value.branch : {};
  const authorization = isRecord(value.authorization) ? value.authorization : {};
  const ontologyIndex = isRecord(value.ontologyIndex) ? value.ontologyIndex : {};
  const indexedObjectTypeIds = uniquePlatformAuthoritativeStrings(
    ontologyIndex.objectTypeIds,
    "ontologyIndex.objectTypeIds"
  );
  const objectTypeIndexStates = ontologyIndex.objectTypes === undefined
    ? undefined
    : readObjectTypeIndexStates(ontologyIndex.objectTypes);
  const record: PlatformActionBranchCatalogRecord = {
    source: exactText(branch.source, "global_branching", "branch.source"),
    branchName: exactText(branch.branchName, expected.branchName, "branch.branchName"),
    projectId: exactText(branch.projectId, expected.projectId, "branch.projectId"),
    organizationId: exactText(branch.organizationId, expected.organizationId, "branch.organizationId"),
    spaceId: exactText(branch.spaceId, expected.spaceId, "branch.spaceId"),
    branchOwnerId: requiredText(branch.branchOwnerId, "branch.branchOwnerId"),
    authorizedActorId: exactText(authorization.actorId, expected.actor, "authorization.actorId"),
    status: branch.status === "active" || branch.status === "closed"
      ? branch.status
      : invalid("branch.status"),
    indexedObjectTypeIds,
    ...(objectTypeIndexStates ? { objectTypeIndexStates } : {}),
    catalogRevision: requiredText(branch.catalogRevision, "branch.catalogRevision")
  };
  if (authorization.allowed !== true) {
    throw new Error("Global Branching resolve did not authorize the requesting actor");
  }
  return record;
}

function readObjectTypeIndexStates(value: unknown): OntologyBranchObjectIndexEntry[] {
  if (!Array.isArray(value)) return invalid("ontologyIndex.objectTypes");
  const seen = new Set<string>();
  return value.map((entry): OntologyBranchObjectIndexEntry => {
    if (!isRecord(entry)) return invalid("ontologyIndex.objectTypes[]");
    const objectTypeId = requiredText(entry.objectTypeId, "ontologyIndex.objectTypes[].objectTypeId");
    const resourceId = entry.resourceId === undefined
      ? undefined : requiredText(entry.resourceId, "ontologyIndex.objectTypes[].resourceId");
    const resourceType = entry.resourceType === undefined
      ? undefined : requiredText(entry.resourceType, "ontologyIndex.objectTypes[].resourceType");
    const { status } = entry;
    if (status !== "ready" && status !== "indexing" && status !== "not_indexed" && status !== "failed") {
      return invalid("ontologyIndex.objectTypes[].status");
    }
    const key = ontologyScopedResourceKey({ id: objectTypeId, resourceId, resourceType });
    if (seen.has(key)) return invalid("ontologyIndex.objectTypes duplicate identity");
    seen.add(key);
    return {
      objectTypeId,
      ...(resourceId ? { resourceId } : {}),
      ...(resourceType ? { resourceType } : {}),
      status
    };
  });
}

function invalid(field: string): never {
  throw new Error(`Global Branching response has invalid ${field}`);
}
