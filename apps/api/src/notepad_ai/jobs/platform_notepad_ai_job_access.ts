import type { PlatformPrincipal } from "#shared/identity";
import type { NotepadAiJobRecord } from "#shared/notepad-ai";
import type { PlatformProjectAccessOptions } from "../../platform/projects/platform_project_contract.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";

export type PlatformNotepadAiPrincipalResolver = (
  actor: string,
  tenant: Required<PlatformTenantScope>
) => Promise<PlatformPrincipal | null>;

/** Resolves current group membership without storing grants in the durable job. */
export async function currentNotepadAiJobProjectAccess(
  job: Pick<NotepadAiJobRecord, "requestedBy">,
  tenant: Required<PlatformTenantScope>,
  resolvePrincipal: PlatformNotepadAiPrincipalResolver | undefined
): Promise<PlatformProjectAccessOptions> {
  const actor = job.requestedBy.trim();
  if (!actor) throw new Error("Notepad AI job requester identity is missing");
  if (!resolvePrincipal) return { actor, ...tenant };
  const principal = await resolvePrincipal(actor, tenant);
  if (!principal) throw new Error("Notepad AI job requester is no longer active");
  if (!principal.id?.trim() || principal.id.trim() !== actor) {
    throw new Error("Notepad AI job requester does not match the current principal");
  }
  const actorGroups = Array.from(new Set(
    (principal.groups ?? []).map((group) => group.trim()).filter(Boolean)
  ));
  return {
    actor,
    ...tenant,
    ...(actorGroups.length ? { actorGroups } : {})
  };
}
