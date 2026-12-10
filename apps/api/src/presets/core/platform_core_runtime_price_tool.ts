import { createHash } from "node:crypto";
import { calculatePrice, type PriceCalculationError, type PriceCalculationResponse } from "#shared/price-calculation";
import type { PlatformToolRun } from "../../core/runtime/platform_runtime_services.js";
import { PLATFORM_AGENT_CALCULATE_PRICE_TOOL } from "./platform_core_runtime_price_tool_descriptor.js";
import { toolCall } from "./platform_core_runtime_tool_helpers.js";

// The normal tool route / Agent runner adds execution context around tool arguments.
// Remove only known context keys; unsupported pricing inputs (tax, discount, etc.)
// must still reach strict validation instead of being silently ignored.
const EXECUTION_CONTEXT_KEYS = new Set([
  "source", "agentId", "agentName", "projectId", "resourceId", "resourceType",
  "projectBinding", "applicationBinding", "taskBinding", "query", "message", "toolBinding", "toolConfig", "mode",
  "variables", "previousToolCalls", "applicationVariables", "actor", "credentialActor",
  "organizationId", "spaceId"
]);

function explicitPromptPricingUnit(input: unknown): string | undefined {
  if (!input || typeof input !== "object" || Array.isArray(input)) return undefined;
  const record = input as Record<string, unknown>;
  const text = [record.message, record.query].find(value => typeof value === "string" && value.trim()) as string | undefined;
  if (!text) return undefined;
  const units = new Set<string>();
  const pattern = /(?:元|CNY|HKD|USD|EUR)\s*\/\s*([^\s,，;；。.!！?？)）]+)/giu;
  for (const match of text.matchAll(pattern)) {
    const unit = match[1]?.trim();
    if (unit && unit.length <= 64) units.add(unit);
  }
  return units.size === 1 ? [...units][0] : undefined;
}

export function createPriceCalculationToolRun(input: unknown): PlatformToolRun {
  const calculationInput = input && typeof input === "object" && !Array.isArray(input)
    ? Object.fromEntries(Object.entries(input).filter(([key]) => !EXECUTION_CONTEXT_KEYS.has(key)))
    : input;
  const explicitContextErrors: PriceCalculationError[] = [];
  const promptPricingUnit = explicitPromptPricingUnit(input);
  if (calculationInput && typeof calculationInput === "object" && !Array.isArray(calculationInput)) {
    for (const key of ["currency", "priceMode"] as const) {
      if ((calculationInput as Record<string, unknown>)[key] === undefined) explicitContextErrors.push({
        code: "required", path: key,
        message: `Supply ${key} at the top level alongside lines, not inside a line. Preserve the requested currency and fictional_demo/provided price mode when retrying; do not drop them to obtain a default.`
      });
    }
    if (promptPricingUnit && Array.isArray((calculationInput as Record<string, unknown>).lines)) {
      ((calculationInput as Record<string, unknown>).lines as unknown[]).forEach((line, index) => {
        if (!line || typeof line !== "object" || Array.isArray(line)) return;
        const supplied = (line as Record<string, unknown>).pricingUnit;
        if (typeof supplied === "string" && supplied.trim() !== promptPricingUnit) explicitContextErrors.push({
          code: "unit_mismatch",
          path: `lines[${index}].pricingUnit`,
          message: `The user supplied the unit price per '${promptPricingUnit}', but this line declares '${supplied.trim()}'. pricingUnit contains only the engineering unit; currency belongs in the top-level currency field. Do not relabel or convert the user's unit price.`,
          lineIndex: index,
          ...(typeof (line as Record<string, unknown>).id === "string" ? {lineId: (line as Record<string, unknown>).id as string} : {})
        });
      });
    }
  }
  const calculated = calculatePrice(calculationInput);
  const response: PriceCalculationResponse = explicitContextErrors.length
    ? {ok: false, errors: [...explicitContextErrors, ...(calculated.ok ? [] : calculated.errors)]}
    : calculated;
  const result = response.ok
    ? {
        ok: true as const,
        kind: "price_calculation" as const,
        calculationId: `price-calculation:${createHash("sha256").update(JSON.stringify(response.result)).digest("hex")}`,
        result: response.result
      }
    : { ok: false as const, kind: "price_calculation" as const, errors: response.errors };
  return {
    tool: PLATFORM_AGENT_CALCULATE_PRICE_TOOL,
    call: toolCall(PLATFORM_AGENT_CALCULATE_PRICE_TOOL, input, response.ok
      ? `Calculated ${response.result.lines.length} supplied row(s): ${response.result.currency} ${response.result.total}; ${response.result.priceMode}.`
      : `Price table has ${response.errors.length} invalid field(s); no amounts calculated.`),
    result
  };
}
