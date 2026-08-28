import type { I18nApi } from "../../../i18n";
import type { LogicFunctionDefinition, LogicRunProblem } from "../../../shared/types";
import { logicDisplayText } from "../shared/logic-format";
import type { LogicDraftBuilderConfig } from "./logic-models";

export function validateLogicDraft(
  definition: LogicFunctionDefinition,
  config: LogicDraftBuilderConfig,
  inputDrafts: Record<string, string>,
  i18n: I18nApi,
  options: { validateInputDrafts?: boolean } = {}
): LogicRunProblem[] {
  const validateInputDrafts = options.validateInputDrafts ?? true;
  const problems: LogicRunProblem[] = [];
  if (!definition.blocks.length) {
    problems.push(draftProblem("error", "draft_no_blocks", i18n.t("logic.validationNoBlocks")));
  }
  if (!definition.outputs.length) {
    problems.push(draftProblem("error", "draft_no_outputs", i18n.t("logic.validationNoOutputs")));
  }

  if (validateInputDrafts) {
    for (const input of definition.inputs) {
      if (!input.required) continue;
      const value = inputDrafts[input.id]?.trim() ?? "";
      if (!value) {
        problems.push(draftProblem(
          "error",
          `draft_required_input_${input.id}`,
          i18n.t("logic.validationMissingInput", { field: logicDisplayText(input.label, i18n, input.id) })
        ));
      }
    }
  }

  const llmBlock = definition.blocks.find((block) => block.kind === "use_llm");
  if (llmBlock) {
    if (!config.systemPrompt.trim()) {
      problems.push(draftProblem("warning", "draft_missing_system_prompt", i18n.t("logic.validationMissingSystemPrompt"), llmBlock.id));
    }
    if (!config.taskPrompt.trim()) {
      problems.push(draftProblem("warning", "draft_missing_task_prompt", i18n.t("logic.validationMissingTaskPrompt"), llmBlock.id));
    }
    const hasToolBackedSemanticSearch = definition.blocks.some((block) =>
      block.id === "semantic-search" && !block.semanticSearch
    );
    if (hasToolBackedSemanticSearch && !config.evidenceToolEnabled) {
      problems.push(draftProblem("warning", "draft_missing_evidence_tool", i18n.t("logic.validationMissingEvidenceTool"), "semantic-search"));
    }
  }

  return problems;
}

function draftProblem(
  severity: LogicRunProblem["severity"],
  code: string,
  message: string,
  blockId?: string
): LogicRunProblem {
  return {
    id: `draft.${code}`,
    severity,
    code,
    message,
    blockId
  };
}
