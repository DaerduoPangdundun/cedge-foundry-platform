import { isDeepStrictEqual } from "node:util";
import type { LogicFunctionDefinition } from "#shared/logic";
import { LogicServiceError } from "../models/platform_logic_errors.js";

/** A dynamic provider is not a historical executable store. Never fall forward behind a pinned version. */
export function assertDynamicLogicPublication(selected: LogicFunctionDefinition, current: LogicFunctionDefinition): void {
  const executable = (definition: LogicFunctionDefinition) => ({ id: definition.id, version: definition.version, source: definition.source,
    inputs: definition.inputs, outputs: definition.outputs, blocks: definition.blocks, execution: definition.execution,
    toolBindings: definition.toolBindings, actionBindings: definition.actionBindings, ontologyBinding: definition.ontologyBinding, projectBinding: definition.projectBinding });
  if (!isDeepStrictEqual(executable(selected), executable(current))) throw new LogicServiceError("Dynamic Function provider cannot execute the requested immutable publication; republish or attach its exact executable", 409);
}
