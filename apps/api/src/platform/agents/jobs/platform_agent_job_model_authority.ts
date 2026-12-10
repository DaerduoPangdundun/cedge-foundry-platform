import type {PlatformAgentJobRecord} from "#shared/agents";
import type {AipModelAccessContext} from "../../../aip_control/aip_control.js";
import {validModelAuthorityCredentialReference,type ModelAuthorityCredentialReference,type ModelAuthorityCredentialSnapshot} from "../../identity/credentials/platform_model_authority_credential.js";
import {intersectPlatformPrincipal} from "../../identity/access/platform_principal_authority.js";
import {agentPublicationDigest} from "../registry/platform_agent_publication.js";
import {PlatformAgentError} from "../models/platform_agent_model.js";

export type AgentModelCredentialResolver = (reference: ModelAuthorityCredentialReference) => Promise<ModelAuthorityCredentialSnapshot | null | undefined>;
interface InternalAgentModelAdmission extends NonNullable<PlatformAgentJobRecord["modelAdmission"]> {
  credential?: ModelAuthorityCredentialReference;
  jobId?: string;
  agentId?: string;
  publicationSha256?: string;
}
export function bindAgentJobModelCredential(job: PlatformAgentJobRecord, credential: ModelAuthorityCredentialSnapshot | undefined): void {
  if (!credential || !job.modelAdmission) return;
  const ref = credential.reference;
  if (ref.actor !== job.request.actor || ref.organizationId !== job.organizationId || ref.spaceId !== job.spaceId)
    throw new PlatformAgentError("Agent original credential does not match admission", 403);
  const admission: InternalAgentModelAdmission = {...job.modelAdmission,
    principal: intersectPlatformPrincipal(credential.principal, job.modelAdmission.principal), credential: structuredClone(ref),
    jobId: job.jobId, agentId: job.agentId, publicationSha256: agentPublicationDigest(job.publication)};
  job.modelAdmission = admission;
}
export async function resolveAgentJobModelAccess(job: PlatformAgentJobRecord, resolve: AgentModelCredentialResolver | undefined): Promise<AipModelAccessContext | undefined> {
  const admission = job.modelAdmission as InternalAgentModelAdmission | undefined;
  if (!admission?.credential) return undefined;
  const ref = admission.credential;
  if (!resolve || !validModelAuthorityCredentialReference(ref)
    || ref.kind==="mcp_oauth"&&(!job.supervisionOwner||admission.principal.source!=="mcp_oauth")
    || ref.actor !== job.request.actor || ref.organizationId !== job.organizationId || ref.spaceId !== job.spaceId
    || admission.actorId !== ref.actor || admission.principal.id !== ref.actor || admission.jobId !== job.jobId || admission.agentId !== job.agentId
    || admission.publicationSha256 !== agentPublicationDigest(job.publication)) throw new PlatformAgentError("Agent canonical credential proof is unavailable", 403);
  const fresh = async () => {
    const snapshot = await resolve(ref);
    if (!snapshot || agentPublicationDigest(snapshot.reference) !== agentPublicationDigest(ref))
      throw new PlatformAgentError("Agent original credential is no longer available", 403);
    return intersectPlatformPrincipal(snapshot.principal, admission.principal);
  };
  const principal = await fresh();
  return {actorId: ref.actor, organizationId: ref.organizationId, spaceId: ref.spaceId, principal,
    resolvePrincipal: async (actor, tenant) => {
      if (actor !== ref.actor || tenant.organizationId !== ref.organizationId || tenant.spaceId !== ref.spaceId) return null;
      return fresh();
    }};
}
