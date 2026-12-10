import type { LogicBlockDefinition, LogicFunctionRunRequest } from "#shared/logic";
import { previewBlockInput } from "../models/platform_logic_block_input_model.js";

/** Explicit bindings are the LLM block's input boundary. Older blocks without
 * any declared inputs retain their execution-context fallback. */
export function logicLlmInputScope(
  block: LogicBlockDefinition,
  request: LogicFunctionRunRequest,
  executionContext: Record<string, unknown>
): { input: unknown; context?: Record<string, unknown> } {
  const declared = Boolean(Object.keys(block.inputBindings ?? {}).length
    || block.inputRefs?.length || block.contentInputRefs?.length);
  return {
    input: previewBlockInput(block, request, executionContext),
    ...(!declared ? { context: executionContext } : {})
  };
}
