import type {PlatformAgentSessionRecord} from "#shared/agents";
import type {PlatformAgentSessionFileContentRecord, PlatformAgentSessionFileReadRequest, PlatformAgentSessionFileTextDocument} from "../sessions/platform_agent_session_file_store.js";
import type {AipModelAccessContext} from "../../../aip_control/aip_control.js";
import type {MemoryRuntimeAuthorityOptions} from "../../../memory/retrieval/memory_runtime_authority.js";
import {intersectPlatformPrincipal} from "../../identity/access/platform_principal_authority.js";
import {PlatformAgentError} from "../models/platform_agent_model.js";

export type AgentMemorySessionRequest = import("../../projects/platform_project_contract.js").PlatformProjectAccessOptions & {projectId: string; resourceId?: string};

export function createAgentMemorySourceAuthority(options: {
  session(agentId: string, sessionId: string, request: AgentMemorySessionRequest): Promise<PlatformAgentSessionRecord>;
  read(session: PlatformAgentSessionRecord, request: PlatformAgentSessionFileReadRequest): Promise<PlatformAgentSessionFileContentRecord>;
  extract(session: PlatformAgentSessionRecord, file: PlatformAgentSessionFileContentRecord): Promise<PlatformAgentSessionFileTextDocument>;
}): Pick<MemoryRuntimeAuthorityOptions, "authorizeIndexOwner" | "readAgentSessionFile" | "authorizeIndexDeletion"> {
  const denied = (): never => {throw new PlatformAgentError("Agent session memory source is unavailable", 403);};
  async function current(consumer: AipModelAccessContext) {
    const fresh = await consumer.resolvePrincipal(consumer.actorId, {organizationId: consumer.organizationId, spaceId: consumer.spaceId});
    if (!fresh || fresh.id !== consumer.actorId || consumer.principal.id !== consumer.actorId) return denied();
    const principal = intersectPlatformPrincipal(fresh, consumer.principal);
    if (!principal.permissions?.includes("agent.run")) return denied();
    return {actor: consumer.actorId, organizationId: consumer.organizationId, spaceId: consumer.spaceId,
      actorGroups: principal.groups, actorPermissions: principal.permissions, actorMarkingIds: principal.markingIds};
  }
  return {
    authorizeIndexDeletion: async (scope, consumer) => {
      if (scope.resourceType !== "runtime-agent-session" || !scope.resourceId?.startsWith("agent-session:")) return denied();
      const parts = scope.resourceId.slice("agent-session:".length).split(":");
      if (parts.length !== 2 || parts.some(part => !part)) return denied();
      const request = await current(consumer);
      if (scope.organizationId !== request.organizationId || scope.spaceId !== request.spaceId) return denied();
      const session = await options.session(parts[0]!, parts[1]!, {...request, projectId: scope.projectId});
      if (!["active", "closing", "cleanup_failed", "expired", "deleted"].includes(session.status) || session.projectId !== scope.projectId
        || session.knowledgeResourceId !== scope.resourceId) return denied();
    },
    authorizeIndexOwner: async (scope, consumer) => {
      if (scope.resourceType !== "runtime-agent-session" || !scope.resourceId?.startsWith("agent-session:")) return denied();
      const parts = scope.resourceId.slice("agent-session:".length).split(":");
      if (parts.length !== 2 || parts.some(part => !part)) return denied();
      const request = await current(consumer);
      if (scope.organizationId !== request.organizationId || scope.spaceId !== request.spaceId) return denied();
      const session = await options.session(parts[0]!, parts[1]!, {...request, projectId: scope.projectId});
      if (session.status !== "active" || session.projectId !== scope.projectId || session.knowledgeResourceId !== scope.resourceId) return denied();
    },
    readAgentSessionFile: async (selection, consumer) => {
      const request = await current(consumer);
      if (selection.organizationId !== request.organizationId || selection.spaceId !== request.spaceId) return denied();
      const binding = {projectId: selection.projectId, resourceId: selection.agentResourceId, resourceType: "runtime-agent" as const};
      const scoped = {...request, ...binding, projectBinding: binding, fileId: selection.fileId};
      const session = await options.session(selection.agentId, selection.sessionId, scoped);
      if (session.status !== "active" || session.projectId !== selection.projectId || session.resourceId !== selection.agentResourceId) return denied();
      const file = await options.read(session, scoped);
      const extracted = await options.extract(session, file);
      if (!extracted.document) return denied();
      // Extraction can await OCR; recheck native owner and byte identity before returning its text.
      const finalSession = await options.session(selection.agentId, selection.sessionId, {...scoped, ...await current(consumer)});
      if (finalSession.status !== "active" || finalSession.resourceId !== session.resourceId) return denied();
      const verified = await options.read(session, {...scoped, ...await current(consumer)});
      if (verified.sha256 !== file.sha256 || verified.sizeBytes !== file.sizeBytes) return denied();
      return {sha256: file.sha256, sizeBytes: file.sizeBytes, text: extracted.document.text};
    }
  };
}
