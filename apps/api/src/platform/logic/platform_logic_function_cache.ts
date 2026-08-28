import type {
  LogicDraftRecord,
  LogicEvalSuiteDefinition,
  LogicFunctionDefinition
} from "#shared/logic";
import { compareFunctionVersions } from "./platform_logic_function_management.js";
import {
  publishedEvalSuiteFromDraft,
  publishedEvalSuiteIdForFunction,
  publishedFunctionDefinitionFromDraft,
  publishedFunctionIdForDraft,
  logicDraftPublishesFunction
} from "./platform_logic_function_model.js";

export interface PublishedLogicDraftCache {
  functionsById: Map<string, LogicFunctionDefinition>;
  evalSuitesById: Map<string, LogicEvalSuiteDefinition>;
  branchName?: string;
  loaded: boolean;
}

export function publishLogicDraftIntoCache(
  draft: LogicDraftRecord,
  cache: PublishedLogicDraftCache,
  branchName?: string
): void {
  if (draft.archivedAt) {
    if (!draft.publishedFunctionId && !draft.branch?.branchName) return;
    const archivedFunctionId = publishedFunctionIdForDraft(draft);
    cache.functionsById.delete(archivedFunctionId);
    cache.evalSuitesById.delete(publishedEvalSuiteIdForFunction(archivedFunctionId));
    return;
  }
  if (!logicDraftPublishesFunction(draft)) {
    // A working draft has no published identity until its first successful
    // publication. Editing it must not mutate the immutable Function registry.
    return;
  }
  if (draft.branch?.branchName) {
    if (draft.branch.branchName !== branchName) return;
  } else if (branchName && cache.functionsById.has(publishedFunctionIdForDraft(draft))) {
    return;
  }
  const publishedFunctionId = publishedFunctionIdForDraft(draft);
  const publishedEvalSuiteId = publishedEvalSuiteIdForFunction(publishedFunctionId);
  const definition = publishedFunctionDefinitionFromDraft(draft);
  const current = cache.functionsById.get(definition.id);
  if (
    current
    && current.familyId === definition.familyId
    && compareFunctionVersions(current.version, definition.version) > 0
  ) {
    return;
  }
  cache.functionsById.set(definition.id, definition);
  cache.evalSuitesById.set(
    publishedEvalSuiteId,
    publishedEvalSuiteFromDraft(draft, definition)
  );
}
