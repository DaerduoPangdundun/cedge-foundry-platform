import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import type { PlatformAuthStoredIdentitySource } from "../model/platform_auth_model.js";
import type { PlatformAuthRepository } from "../repositories/platform_auth_repository.js";

const IDENTITY_SOURCE_PAGE_LIMIT = 200;
const IDENTITY_SOURCE_DIRECTORY_LIMIT = 1_000;
const IDENTITY_SOURCE_PAGE_BUDGET = Math.ceil(IDENTITY_SOURCE_DIRECTORY_LIMIT / IDENTITY_SOURCE_PAGE_LIMIT) + 1;

export async function listScopedIdentitySources(
  repository: Pick<PlatformAuthRepository, "listIdentitySourceDirectory">,
  scope: PlatformTenantScope = {}
): Promise<PlatformAuthStoredIdentitySource[]> {
  const sources: PlatformAuthStoredIdentitySource[] = [];
  const seenCursors = new Set<string>();
  let cursorName: string | undefined;
  let cursorSourceId: string | undefined;
  let pageCount = 0;
  do {
    pageCount += 1;
    if (pageCount > IDENTITY_SOURCE_PAGE_BUDGET) {
      throw new Error("identity source pagination exceeded the directory budget");
    }
    const page = await repository.listIdentitySourceDirectory(scope, {
      limit: IDENTITY_SOURCE_PAGE_LIMIT,
      ...(cursorName && cursorSourceId ? { cursorName, cursorSourceId } : {})
    });
    if (sources.length + page.length > IDENTITY_SOURCE_DIRECTORY_LIMIT) {
      throw new Error("identity source directory exceeds the configured limit");
    }
    sources.push(...page);
    if (page.length < IDENTITY_SOURCE_PAGE_LIMIT) break;
    const last = page.at(-1);
    if (!last) break;
    const cursor = `${last.name}\0${last.sourceId}`;
    if (seenCursors.has(cursor)) {
      throw new Error("identity source pagination cursor did not advance");
    }
    seenCursors.add(cursor);
    cursorName = last.name;
    cursorSourceId = last.sourceId;
  } while (true);
  return sources;
}
