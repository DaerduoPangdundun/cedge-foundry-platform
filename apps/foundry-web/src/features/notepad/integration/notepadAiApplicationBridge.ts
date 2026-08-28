import type {
  NotepadAiOperation,
  NotepadAiProposal,
  NotepadAiProposalApplicationCheck
} from "#shared/notepad-ai";
import type {
  NotepadDocumentCommandPort,
  NotepadDocumentMutation
} from "../editor/notepadDocumentCommandPort";
import {
  defaultNotepadAiProposalApplicationCheck,
  type NotepadAiProposalApplicationPort
} from "../ai/notepadAiProposalModel";

export function createNotepadAiApplicationBridge(
  editorPort: NotepadDocumentCommandPort
): NotepadAiProposalApplicationPort {
  const check = (proposal: NotepadAiProposal): NotepadAiProposalApplicationCheck => {
    const revisionCheck = defaultNotepadAiProposalApplicationCheck(proposal, editorPort.currentRevision());
    if (revisionCheck.status !== "applicable") return revisionCheck;
    const applicableOperationIds = proposal.operations
      .filter(isSupportedOperation)
      .map((operation) => operation.operationId);
    const rejectedOperationIds = proposal.operations
      .filter((operation) => !isSupportedOperation(operation))
      .map((operation) => operation.operationId);
    return {
      status: rejectedOperationIds.length ? "partiallyApplicable" : "applicable",
      applicableOperationIds,
      rejectedOperationIds,
      reasons: rejectedOperationIds.length
        ? ["This proposal contains operations that are not yet supported by the document command bridge."]
        : []
    };
  };
  return {
    currentRevision: () => editorPort.currentRevision(),
    check,
    async apply(proposal, operationIds, options) {
      const selected = new Set(operationIds);
      const checked = check(proposal);
      const permitted = new Set(checked.applicableOperationIds);
      const operations = proposal.operations.filter((operation) => selected.has(operation.operationId));
      const rejectedOperationIds = operations
        .filter((operation) => !permitted.has(operation.operationId))
        .map((operation) => operation.operationId);
      const mutations = operations
        .filter((operation): operation is SupportedOperation => permitted.has(operation.operationId) && isSupportedOperation(operation))
        .map(toDocumentMutation);
      if (!mutations.length) return { appliedOperationIds: [], rejectedOperationIds };
      const result = options
        ? await editorPort.apply(proposal.baseRevision, mutations, options)
        : await editorPort.apply(proposal.baseRevision, mutations);
      return {
        appliedOperationIds: result.appliedMutationIds,
        rejectedOperationIds: Array.from(new Set([...rejectedOperationIds, ...result.rejectedMutationIds])),
        reasons: result.reasons
      };
    }
  };
}

type SupportedOperation = Extract<NotepadAiOperation, { type: "replaceText" | "insertBlocks" }>;

function isSupportedOperation(operation: NotepadAiOperation): operation is SupportedOperation {
  return operation.type === "replaceText" || operation.type === "insertBlocks";
}

function toDocumentMutation(operation: SupportedOperation): NotepadDocumentMutation {
  if (operation.type === "replaceText") {
    return {
      mutationId: operation.operationId,
      type: operation.type,
      targetNodeId: operation.targetNodeId,
      fromOffset: operation.fromOffset,
      toOffset: operation.toOffset,
      ...(operation.fromAffinity ? { fromAffinity: operation.fromAffinity } : {}),
      ...(operation.toAffinity ? { toAffinity: operation.toAffinity } : {}),
      text: operation.text,
      expectedTextSha256: operation.expectedTextSha256
    };
  }
  return {
    mutationId: operation.operationId,
    type: operation.type,
    anchorNodeId: operation.anchorNodeId,
    placement: operation.placement,
    blocks: operation.blocks
  };
}
