import type {
  PlatformControlPanelIdentityAccessProvider
} from "../core/runtime/platform_runtime_services.js";
import type { PlatformAuthService } from "../platform/identity/platform_auth.js";

export function createControlPanelIdentityAccessProvider(
  auth: PlatformAuthService
): PlatformControlPanelIdentityAccessProvider {
  return {
    auditEvents: (actor, limit) => auth.listEvents(actor, { limit }),
    authorizationModel: (actor) => auth.authorizationModel(actor),
    groups: (actor) => auth.listGroups(actor),
    identitySources: (actor) => auth.listIdentitySources(actor),
    serviceAccounts: (actor) => auth.listServiceAccounts(actor),
    sessions: (actor) => auth.listSessions(actor),
    status: () => auth.status(),
    users: (actor) => auth.listUsers(actor)
  };
}
