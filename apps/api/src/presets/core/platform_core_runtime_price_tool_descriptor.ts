import type { RegisteredToolDescriptor } from "#shared";
import { PRICE_CALCULATION_INPUT_SCHEMA } from "#shared/price-calculation";

export const PLATFORM_AGENT_CALCULATE_PRICE_TOOL: RegisteredToolDescriptor = {
  name: "agent.calculate_price",
  description: "Calculate a filled price table using exact decimal arithmetic. Declare currency once at the top level. For every line supply item name, optional specification, quantity, engineering quantity unit, unit price, and pricingUnit. pricingUnit is only the engineering denominator of the unit price: write m for 20 CNY/m, never CNY/m. pricingUnit must exactly match unit. Never change a user-supplied pricing unit to fit a CAD quantity, and do not calculate when they differ. Copy observed CAD quantities and units exactly, or use values explicitly supplied by the user; never infer missing values. No unit conversion is performed. Use priceMode fictional_demo for invented demonstration prices. Each line is rounded HALF_UP to two decimal places, then rounded lines are summed. Quote the returned amounts and total exactly instead of recalculating. This calculates supplied rows; it does not establish completeness, physical deduplication or verified installed quantities. Do not combine overlapping or alternative candidate scopes unless the user explicitly requests that table of supplied values.",
  permission: "read",
  category: "calculation",
  toolboxId: "platform.agent-studio",
  uiSurface: "price_calculator",
  // Agent/tool invocations must declare context explicitly. The pure arithmetic
  // engine retains its standalone defaults; a retry must not silently relabel a
  // fictional price or select a different currency.
  inputSchema: {...PRICE_CALCULATION_INPUT_SCHEMA, required: ["currency", "priceMode", "lines"]},
  outputHint: "Returns kind price_calculation, a stable calculationId, exact decimal-string line amounts, subtotal and total, currency, supplied-value basis and rounding policy. On invalid input returns field errors and no amount. Preserve fictional_demo labeling."
};
