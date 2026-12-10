import type { AipModelAccessContext } from "../../../aip_control/aip_model_access.js";
import type { PlatformAuthService } from "../../../platform/identity/platform_auth.js";
import type { PlatformProjectService } from "../../../platform/projects/platform_project_contract.js";
import type { ModelAuthorityCredentialReference, ModelAuthorityCredentialSnapshot } from "../../../platform/identity/credentials/platform_model_authority_credential.js";
import {resolveExternalModelCredential} from "../../../platform/identity/credentials/platform_external_model_credential.js";

// Native services survive composition clones. Identity is bound to that instance, never a global or default tenant.
const identities = new WeakMap<PlatformProjectService, PlatformAuthService>();
export function bindPlatformRuntimeModelAuthority(projects: PlatformProjectService | undefined, auth: PlatformAuthService | undefined): void {
  if (projects && auth) identities.set(projects, auth);
}
export function platformRuntimeModelPrincipalResolver(projects: PlatformProjectService | undefined): AipModelAccessContext["resolvePrincipal"] {
  return async (actor, tenant) => projects ? await identities.get(projects)?.resolveObjectSecurityPrincipal?.(actor, tenant) ?? null : null;
}

/** Background consumers revalidate the canonical credential without retaining a request or bearer token. */
export function platformRuntimeModelCredentialResolver(projects: PlatformProjectService | undefined) {
  return async (reference: ModelAuthorityCredentialReference): Promise<ModelAuthorityCredentialSnapshot | null> => {
    const auth=projects?identities.get(projects):undefined;
    if(!auth)return null;
    if(reference.kind==="mcp_oauth")return resolveExternalModelCredential(auth,reference);
    return await auth.resolveModelAuthorityCredential?.(reference)??null;
  };
}
