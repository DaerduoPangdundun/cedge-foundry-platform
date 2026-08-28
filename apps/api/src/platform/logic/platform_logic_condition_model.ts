export interface LogicConditionEvaluation {
  supported: boolean;
  passed: boolean;
  expression: string;
  actual?: unknown;
  expected?: unknown;
  operator?: string;
}

export function evaluateCondition(
  condition: string | undefined,
  executionContext: Record<string, unknown>
): LogicConditionEvaluation {
  const expression = condition?.trim() || "true";
  if (expression === "true") return { supported: true, passed: true, expression, actual: true, expected: true };
  if (expression === "false") return { supported: true, passed: false, expression, actual: false, expected: true };
  const comparison = expression.match(/^([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)\s*(===|==|!==|!=)\s*(true|false|null|undefined|[-]?\d+(?:\.\d+)?|"[^"]*"|'[^']*')$/);
  if (comparison) {
    const [, path, operator, rawExpected] = comparison;
    const actual = resolvePath(executionContext, path);
    const expected = parseConditionLiteral(rawExpected);
    const equal = compareConditionValues(actual, expected, operator);
    return {
      supported: true,
      passed: operator === "==" || operator === "===" ? equal : !equal,
      expression,
      actual,
      expected,
      operator
    };
  }
  const value = resolvePath(executionContext, expression);
  if (value !== undefined) {
    return {
      supported: true,
      passed: Boolean(value),
      expression,
      actual: value,
      expected: true
    };
  }
  return {
    supported: false,
    passed: false,
    expression
  };
}

function resolvePath(source: Record<string, unknown>, path: string): unknown {
  return path.split(".").reduce<unknown>((value, key) => {
    if (value && typeof value === "object" && key in value) {
      return (value as Record<string, unknown>)[key];
    }
    return undefined;
  }, source);
}

function compareConditionValues(actual: unknown, expected: unknown, operator: string): boolean {
  if (operator === "==" || operator === "!=") {
    return looselyEqualConditionValues(actual, expected);
  }
  return Object.is(actual, expected);
}

function looselyEqualConditionValues(actual: unknown, expected: unknown): boolean {
  if (typeof actual === "string" && typeof expected === "string") {
    return actual.trim().toLowerCase() === expected.trim().toLowerCase();
  }
  return Object.is(actual, expected);
}

function parseConditionLiteral(value: string): unknown {
  if (value === "true") return true;
  if (value === "false") return false;
  if (value === "null") return null;
  if (value === "undefined") return undefined;
  if (/^-?\d+(?:\.\d+)?$/.test(value)) return Number(value);
  if ((value.startsWith("\"") && value.endsWith("\"")) || (value.startsWith("'") && value.endsWith("'"))) {
    return value.slice(1, -1);
  }
  return value;
}
