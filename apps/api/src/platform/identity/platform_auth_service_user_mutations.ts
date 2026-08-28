import type { PlatformTenantScope } from "../tenancy/platform_tenant_scope.js";
import type { PlatformAuthStoredSession } from "./platform_auth_model.js";
import type { PlatformAuthRepository } from "./platform_auth_repository.js";

export async function listAllUserSessionSnapshots(options: {
  repository: PlatformAuthRepository;
  userId: string;
  scope: PlatformTenantScope;
  activeOnly?: boolean;
}): Promise<PlatformAuthStoredSession[]> {
  const { repository, userId, scope, activeOnly } = options;
  const snapshots: PlatformAuthStoredSession[] = [];
  const seenCursors = new Set<string>();
  let cursorIssuedAt: string | undefined;
  let cursorSessionId: string | undefined;
  do {
    const page = await repository.listSessions(userId, scope, {
      ...(activeOnly ? { activeOnly: true } : {}),
      cursorIssuedAt,
      cursorSessionId,
      limit: 1000
    });
    snapshots.push(...page.map((session) => ({ ...session })));
    const last = page.length === 1000 ? page.at(-1) : undefined;
    if (!last) break;
    const cursorKey = `${last.issuedAt}\u0000${last.sessionId}`;
    if (seenCursors.has(cursorKey)) throw new Error("session cursor did not advance");
    seenCursors.add(cursorKey);
    cursorIssuedAt = last.issuedAt;
    cursorSessionId = last.sessionId;
  } while (cursorIssuedAt && cursorSessionId);
  return snapshots;
}
