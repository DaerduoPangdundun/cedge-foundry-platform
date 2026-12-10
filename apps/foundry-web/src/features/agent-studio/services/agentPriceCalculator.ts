import type { ToolResultResponse, ToolRunResponse } from "#shared";
import type { PriceCalculationInput, PriceCalculationResponse } from "#shared/price-calculation";
import { apiGet, apiPost } from "../../../shared/api";
import { runtimeAgentRequestScope, type RuntimeAgentResourceBinding } from "../model/resourceBinding";

export type PriceCalculatorResponse = PriceCalculationResponse & { calculationId?: string };

export async function calculateAgentPrices(
  binding: RuntimeAgentResourceBinding,
  input: PriceCalculationInput,
  toolName = "agent.calculate_price"
): Promise<PriceCalculatorResponse> {
  const scope = runtimeAgentRequestScope(binding);
  const query = new URLSearchParams({ projectId: binding.projectId, resourceId: binding.resourceId, resourceType: binding.resourceType });
  const response = await apiPost<ToolRunResponse>(`/api/tools/run?${query}`, {
    name: toolName,
    input: { ...input, ...scope }
  });
  if (!response.resultRef?.resultId) throw new Error(response.error ?? "The price calculation tool did not return a stored result.");
  const stored = await apiGet<ToolResultResponse>(`/api/tool-results/${encodeURIComponent(response.resultRef.resultId)}?${query}`);
  const value = stored.record?.result;
  if (!value || typeof value !== "object" || !("kind" in value) || value.kind !== "price_calculation") {
    throw new Error("The price calculation tool returned an unexpected response.");
  }
  if ("ok" in value && value.ok === false && "errors" in value && Array.isArray(value.errors)
      && value.errors.length > 0 && value.errors.every(error => error && typeof error.code === "string" && typeof error.path === "string" && typeof error.message === "string")) {
    return { ok: false, errors: value.errors } as PriceCalculationResponse;
  }
  if (!("ok" in value) || value.ok !== true || !("result" in value) || !validResult(value.result, input)) {
    throw new Error("The price calculation tool returned an incomplete result. Please calculate again.");
  }
  return {
    ok: true,
    result: value.result,
    ...("calculationId" in value && typeof value.calculationId === "string" ? { calculationId: value.calculationId } : {})
  };
}

function validResult(value: unknown, input: PriceCalculationInput): value is Extract<PriceCalculationResponse, { ok: true }>["result"] {
  if (!value || typeof value !== "object") return false;
  const result = value as Record<string, unknown>;
  if (result.currency !== (input.currency ?? "CNY") || result.priceMode !== (input.priceMode ?? "provided")
      || result.roundingPolicy !== "half_up_per_line_to_2_decimal_places_then_sum"
      || result.calculationBasis !== "based_on_supplied_values"
      || typeof result.subtotal !== "string" || !/^\d+\.\d{2}$/.test(result.subtotal)
      || typeof result.subtotalMinor !== "string" || !/^\d+$/.test(result.subtotalMinor)
      || typeof result.total !== "string" || !/^\d+\.\d{2}$/.test(result.total)
      || typeof result.totalMinor !== "string" || !/^\d+$/.test(result.totalMinor)
      || !Array.isArray(result.lines) || result.lines.length !== input.lines.length) return false;
  const expected = new Map(input.lines.map(line => [line.id.trim(), line]));
  if (expected.size !== input.lines.length || !expected.size) return false;
  return result.lines.every(line => {
    if (!line || typeof line !== "object" || typeof line.id !== "string"
        || typeof line.quantity !== "string" || typeof line.unitPrice !== "string"
        || typeof line.amount !== "string" || !/^\d+\.\d{2}$/.test(line.amount)
        || typeof line.amountMinor !== "string" || !/^\d+$/.test(line.amountMinor)) return false;
    const supplied = expected.get(line.id);
    if (!supplied || line.name !== supplied.name.trim() || line.unit !== supplied.unit.trim()
        || line.pricingUnit !== supplied.pricingUnit.trim()
        || line.specification !== supplied.specification?.trim() || line.sourceNote !== supplied.sourceNote?.trim()
        || line.quantity !== normalizedDecimal(supplied.quantity) || line.unitPrice !== normalizedDecimal(supplied.unitPrice)) return false;
    expected.delete(line.id);
    return true;
  }) && expected.size === 0;
}

// Match the tool's normalized inputs without evaluating quantities or prices.
function normalizedDecimal(value: string): string | null {
  if (!/^[0-9]+(?:\.[0-9]+)?$/.test(value)) return null;
  const [rawInteger, rawFraction = ""] = value.split(".");
  const integer = rawInteger.replace(/^0+(?=\d)/, "");
  const fraction = rawFraction.replace(/0+$/, "");
  return fraction ? `${integer}.${fraction}` : integer;
}
