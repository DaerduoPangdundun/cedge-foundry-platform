import type {
  NotepadAiDocumentRevision,
  NotepadAiProposal,
  NotepadAiProposalApplicationCheck
} from "#shared/notepad-ai";

export interface NotepadAiProposalApplicationPort {
  currentRevision(): NotepadAiDocumentRevision;
  check(proposal: NotepadAiProposal): NotepadAiProposalApplicationCheck;
  apply(
    proposal: NotepadAiProposal,
    operationIds: readonly string[],
    options?: { signal?: AbortSignal }
  ): Promise<{
    appliedOperationIds: string[];
    rejectedOperationIds: string[];
    reasons?: string[];
  }>;
}

export function notepadAiProposalRevisionStatus(
  proposal: NotepadAiProposal,
  current: NotepadAiDocumentRevision
): "current" | "schemaMismatch" | "stateAdvanced" {
  if (proposal.baseRevision.editorSchemaVersion !== current.editorSchemaVersion
    || proposal.baseRevision.collaborationProtocolVersion !== current.collaborationProtocolVersion) {
    return "schemaMismatch";
  }
  return proposal.baseRevision.yjsStateVector === current.yjsStateVector
    ? "current"
    : "stateAdvanced";
}

export function defaultNotepadAiProposalApplicationCheck(
  proposal: NotepadAiProposal,
  current: NotepadAiDocumentRevision
): NotepadAiProposalApplicationCheck {
  const revisionStatus = notepadAiProposalRevisionStatus(proposal, current);
  const operationIds = proposal.operations.map((operation) => operation.operationId);
  if (revisionStatus === "current") {
    return {
      status: "applicable",
      applicableOperationIds: operationIds,
      rejectedOperationIds: [],
      reasons: []
    };
  }
  return {
    status: revisionStatus === "schemaMismatch" ? "invalid" : "rebaseRequired",
    applicableOperationIds: [],
    rejectedOperationIds: operationIds,
    reasons: [revisionStatus === "schemaMismatch"
      ? "The proposal does not match the current Notepad document contract."
      : "The collaborative document advanced after the proposal context was captured."]
  };
}
