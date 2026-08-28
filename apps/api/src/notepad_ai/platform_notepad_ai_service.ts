import {
  isNotepadAiProposal,
  isNotepadAiRequest,
  type NotepadAiProgressEvent,
  type NotepadAiProposal,
  type NotepadAiRequest
} from "#shared/notepad-ai";

export interface PlatformNotepadAiRunHooks {
  signal?: AbortSignal;
  progress?: (event: NotepadAiProgressEvent) => Promise<void>;
  conversationContext?: string;
}

export interface PlatformNotepadAiOrchestrationPort {
  generateProposal(request: NotepadAiRequest, hooks?: PlatformNotepadAiRunHooks): Promise<unknown>;
}

export interface PlatformNotepadAiService {
  generateProposal(request: NotepadAiRequest, hooks?: PlatformNotepadAiRunHooks): Promise<NotepadAiProposal>;
}

export class PlatformNotepadAiError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
    this.name = "PlatformNotepadAiError";
  }
}

export function createPlatformNotepadAiService(
  orchestration: PlatformNotepadAiOrchestrationPort
): PlatformNotepadAiService {
  return {
    async generateProposal(request, hooks) {
      if (!isNotepadAiRequest(request)) {
        throw new PlatformNotepadAiError("Notepad AI request does not satisfy the platform contract");
      }
      await hooks?.progress?.({
        phase: "context",
        status: "completed",
        message: "Validated bounded Notepad document context."
      });
      let generated: unknown;
      try {
        generated = await orchestration.generateProposal(request, hooks);
      } catch (error) {
        await hooks?.progress?.({
          phase: "error",
          status: "failed",
          message: "Platform AI orchestration failed before producing a proposal.",
          metadata: { error: error instanceof Error ? error.message : String(error) }
        });
        if (isNotepadAiCandidateRejection(error)) {
          throw new PlatformNotepadAiError(error.message, 422);
        }
        if (error instanceof Error
          && error.message === "The authoritative Notepad selection changed before polishing") {
          throw new PlatformNotepadAiError(error.message, 409);
        }
        throw error;
      }
      if (!isNotepadAiProposal(generated)) {
        throw new PlatformNotepadAiError("Platform AI output is not a valid Notepad proposal", 502);
      }
      assertProposalMatchesRequest(generated, request);
      await hooks?.progress?.({
        phase: "proposal",
        status: "completed",
        message: `Validated ${String(generated.operations.length)} structured Notepad operation(s).`,
        metadata: {
          proposalId: generated.proposalId,
          operationCount: generated.operations.length,
          evidenceCount: generated.evidence.length
        }
      });
      return generated;
    }
  };
}

function isNotepadAiCandidateRejection(error: unknown): error is Error {
  if (!(error instanceof Error)) return false;
  return error.message.startsWith("Platform writing model ")
    || error.message.startsWith("NOTEPAD_AI_UNGROUNDED_CONTINUATION:")
    || error.message.startsWith("NOTEPAD_AI_POLISH_SEMANTIC_DRIFT:");
}

function assertProposalMatchesRequest(proposal: NotepadAiProposal, request: NotepadAiRequest): void {
  if (proposal.requestId !== request.requestId
    || proposal.projectId !== request.projectId
    || proposal.documentId !== request.documentId) {
    throw new PlatformNotepadAiError("Notepad AI proposal escaped its request resource scope", 502);
  }
  if (proposal.operations.length > request.maxProposalOperations) {
    throw new PlatformNotepadAiError("Notepad AI proposal exceeds the requested operation budget", 502);
  }
  const allowed = new Set(request.allowedOperations);
  if (proposal.operations.some((operation) => !allowed.has(operation.type))) {
    throw new PlatformNotepadAiError("Notepad AI proposal contains an operation outside the request capability envelope", 502);
  }
  const base = proposal.baseRevision;
  const requested = request.revision;
  if (base.editorSchemaVersion !== requested.editorSchemaVersion
    || base.collaborationProtocolVersion !== requested.collaborationProtocolVersion
    || base.yjsStateVector !== requested.yjsStateVector) {
    throw new PlatformNotepadAiError("Notepad AI proposal does not target the captured document revision", 409);
  }
}
