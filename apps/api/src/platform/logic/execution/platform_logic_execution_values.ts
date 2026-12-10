import type {
  LogicBlockDefinition,
  LogicFunctionDefinition,
  LogicFunctionRunRequest
} from "#shared/logic";
import { previewBlockInput } from "../models/platform_logic_block_input_model.js";
import { defaultLogicText } from "../models/platform_logic_text_model.js";

export function buildNestedLogicInput(
  block: LogicBlockDefinition,
  request: LogicFunctionRunRequest,
  executionContext: Record<string, unknown>
): Record<string, unknown> {
  const input = previewBlockInput(block, request, executionContext);
  return input && typeof input === "object" && !Array.isArray(input)
    ? input as Record<string, unknown>
    : { input };
}

export function createActionProposalPreview(
  block: LogicBlockDefinition,
  definition: LogicFunctionDefinition,
  request: LogicFunctionRunRequest,
  executionContext: Record<string, unknown>
): unknown {
  return {
    proposed: true,
    actionTypeId: block.actionTypeId,
    reviewPolicy: definition.execution.reviewPolicy,
    input: previewBlockInput(block, request, executionContext),
    rationale: defaultLogicText(block.description ?? block.label, block.id)
  };
}

export function summarizeLogicBlock(block: LogicBlockDefinition): string {
  switch (block.kind) {
    case "use_llm":
      return "LLM block completed with the configured ontology and guardrails.";
    case "synthesize_speech":
      return "Speech block synthesized a durable audio artifact.";
    case "execute_function":
      return block.toolName
        ? `Executed tool binding ${block.toolName}.`
        : "Executed nested logic function binding.";
    case "condition":
      return `Condition evaluated: ${block.condition ?? "true"}.`;
    case "loop":
      return "Loop block evaluated over the provided input set.";
    case "array_to_list":
      return "Array-to-List block converted the source value into a loop-ready list.";
    case "create_array":
      return "Create Array block assembled the selected expressions into an array.";
    case "create_variable":
      return "Variable block created a reusable intermediate value.";
    case "query_objects":
      return "Query objects block read governed Ontology objects.";
    case "apply_action":
      return "Action block completed.";
  }
}
