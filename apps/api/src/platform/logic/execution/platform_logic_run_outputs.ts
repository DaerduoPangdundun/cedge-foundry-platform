import type {
  LogicBlockRunRecord,
  LogicFunctionDefinition,
  LogicFunctionRunRequest,
  LogicValueType
} from "#shared/logic";
import { outputTextSummary } from "./platform_logic_output_model.js";
import { defaultLogicText } from "../models/platform_logic_text_model.js";

export function createOutputs(
  definition: LogicFunctionDefinition,
  request: LogicFunctionRunRequest,
  executionContext: Record<string, unknown>,
  blocks: LogicBlockRunRecord[]
): Record<string, unknown> {
  const outputs: Record<string, unknown> = {};
  for (const output of definition.outputs) {
    outputs[output.id] = Object.prototype.hasOwnProperty.call(executionContext, output.id)
      ? executionContext[output.id]
      : deriveOutputValue(output.id, output.type, definition, request, executionContext, blocks);
  }
  return outputs;
}

function deriveOutputValue(
  outputId: string,
  type: LogicValueType,
  definition: LogicFunctionDefinition,
  request: LogicFunctionRunRequest,
  executionContext: Record<string, unknown>,
  blocks: LogicBlockRunRecord[]
): unknown {
  const blockForOutput = blocks.find((block) => block.outputKey === outputId);
  if (blockForOutput) {
    if (blockForOutput.status === "skipped") {
      return type === "action_proposal"
        ? {
          proposed: false,
          skipped: true,
          reason: blockForOutput.summary
        }
        : null;
    }
    return blockForOutput.outputPreview ?? null;
  }
  switch (type) {
    case "string":
      return outputTextSummary({
        functionId: definition.id,
        title: defaultLogicText(definition.title, definition.id),
        input: request.input,
        blocks: blockOutputSummary(blocks)
      });
    case "number":
    case "double":
    case "float":
    case "integer":
    case "long":
    case "short":
      return blocks.filter((block) => block.status === "completed").length;
    case "boolean":
      return blocks.every((block) => block.status === "completed" || block.status === "skipped" || block.status === "proposed");
    case "date":
    case "timestamp":
      return null;
    case "object":
      return {
        functionId: definition.id,
        title: defaultLogicText(definition.title, definition.id),
        input: request.input,
        context: executionContext,
        blocks: blockOutputSummary(blocks)
      };
    case "object_set":
    case "array":
    case "list":
    case "set":
      return [];
    case "map":
      return {};
    case "range":
      return null;
    case "action_proposal":
      return blocks.find((block) => block.kind === "apply_action" && block.status === "proposed")?.outputPreview ?? {
        proposed: false,
        actionTypeIds: definition.actionBindings.map((binding) => binding.actionTypeId)
      };
    case "media":
      return null;
    case "void":
      return null;
  }
}

function blockOutputSummary(blocks: LogicBlockRunRecord[]): unknown[] {
  return blocks.map((block) => ({
    blockId: block.blockId,
    kind: block.kind,
    status: block.status,
    summary: block.summary,
    outputKey: block.outputKey,
    outputPreview: block.outputPreview
  }));
}
