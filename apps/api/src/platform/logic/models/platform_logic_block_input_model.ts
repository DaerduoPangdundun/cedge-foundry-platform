import type { LogicBlockDefinition, LogicFunctionRunRequest } from "#shared/logic";

const LOGIC_LITERAL_BINDING_PREFIX = "literal:";

export function previewBlockInput(
  block: LogicBlockDefinition,
  request: LogicFunctionRunRequest,
  executionContext: Record<string, unknown>
): unknown {
  if (block.inputBindings && Object.keys(block.inputBindings).length) {
    return Object.fromEntries(Object.entries(block.inputBindings).map(([parameterId, valueRef]) => [
      parameterId,
      resolveBlockInputBindingValue(valueRef, request, executionContext)
    ]));
  }
  const inputRefs = block.inputRefs ?? [];
  return Object.fromEntries(inputRefs.map((key) => [key, resolveBlockInputRefValue(key, request, executionContext)]));
}

export function resolveBlockInputBindingValue(
  valueRef: string,
  request: LogicFunctionRunRequest,
  executionContext: Record<string, unknown>
): unknown {
  if (valueRef.startsWith(LOGIC_LITERAL_BINDING_PREFIX)) {
    return parseLiteralBindingValue(valueRef.slice(LOGIC_LITERAL_BINDING_PREFIX.length));
  }
  const contextual = resolveLogicValueRef(executionContext, valueRef);
  return contextual !== undefined ? contextual : resolveLogicValueRef(request.input, valueRef);
}

function resolveBlockInputRefValue(
  valueRef: string,
  request: LogicFunctionRunRequest,
  executionContext: Record<string, unknown>
): unknown {
  const direct = resolveBlockInputBindingValue(valueRef, request, executionContext);
  return direct;
}

export function resolveLogicValueRef(source: Record<string, unknown>, valueRef: string): unknown {
  const segments = valueRef.split(".");
  if (segments.some((segment) =>
    !segment
    || segment === "__proto__"
    || segment === "prototype"
    || segment === "constructor"
  )) {
    return undefined;
  }
  if (Object.prototype.hasOwnProperty.call(source, valueRef)) return source[valueRef];
  if (!valueRef.includes(".")) return undefined;
  return segments.reduce<unknown>((value, key) => {
    if (
      value
      && typeof value === "object"
      && !Array.isArray(value)
      && Object.prototype.hasOwnProperty.call(value, key)
    ) {
      return (value as Record<string, unknown>)[key];
    }
    return undefined;
  }, source);
}

function parseLiteralBindingValue(encoded: string): unknown {
  try {
    return JSON.parse(encoded) as unknown;
  } catch {
    return encoded;
  }
}
