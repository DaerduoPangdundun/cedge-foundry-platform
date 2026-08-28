import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { evaluateCalculation, parseCalculationExpression } from "#shared";

const definition = JSON.parse(readFileSync(
  new URL("../../../../../docs/logic/singapore-maritime-weather-adjusted-speed-advisory.json", import.meta.url),
  "utf8"
)) as {
  id: string;
  apiName: string;
  blocks: Array<{
    outputKey: string;
    inputBindings?: Record<string, string>;
    calculationSource: string;
  }>;
};

function calculate(input: Record<string, unknown>) {
  const outputs: Record<string, unknown> = {};
  for (const block of definition.blocks) {
    const bindings = Object.fromEntries(Object.entries(block.inputBindings ?? {}).map(
      ([binding, inputId]) => [binding, input[inputId]]
    ));
    const result = evaluateCalculation(parseCalculationExpression(block.calculationSource), {
      ...input,
      bindings,
      blocks: outputs
    });
    if (!result.ok) return { ok: false as const, outputs, problems: result.problems };
    outputs[block.outputKey] = result.value;
  }
  return { ok: true as const, outputs, problems: [] };
}

describe("Singapore maritime weather-adjusted speed advisory", () => {
  it("reduces the operator target deterministically for a direct headwind", () => {
    const response = calculate({
      basespeedknots: 12,
      windspeedknots: 20,
      winddirectiondegrees: 90,
      coursedegrees: 90,
      grosstonnagesourcevalue: 10000
    });

    assert.equal(response.ok, true);
    assert.deepEqual(response.outputs, { variableResult: 10.4 });
  });

  it("keeps the target unchanged for an exact following wind", () => {
    const response = calculate({
      basespeedknots: 12,
      windspeedknots: 20,
      winddirectiondegrees: 270,
      coursedegrees: 90,
      grosstonnagesourcevalue: 10000
    });

    assert.equal(response.ok, true);
    assert.equal(response.outputs.variableResult, 12);
  });

  it("fails closed when a required observed input is not numeric", () => {
    const response = calculate({
      basespeedknots: 12,
      windspeedknots: "unknown",
      winddirectiondegrees: 90,
      coursedegrees: 90,
      grosstonnagesourcevalue: 10000
    });

    assert.equal(response.ok, false);
    assert.equal(response.problems[0]?.code, "calculation_invalid_number");
  });
});
