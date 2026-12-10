/**
 * Exact prices for a table of supplied values. This module has no CAD, network,
 * persistence, tax, discount, or professional quantity-validation authority.
 * All arithmetic is bounded integer arithmetic; Number is never used for money.
 */
export const PRICE_CALCULATION_LIMITS = Object.freeze({
  maximumLines: 500,
  maximumDecimalCharacters: 64,
  maximumIntegerDigits: 18,
  maximumFractionDigits: 18,
  maximumAmount: "999999999999999999.99",
  maximumAmountMinor: "99999999999999999999",
  maximumIdCharacters: 128,
  maximumNameCharacters: 512,
  maximumUnitCharacters: 64,
  maximumSpecificationCharacters: 2048,
  maximumSourceNoteCharacters: 4096
});

export type PriceCalculationCurrency = "CNY" | "HKD" | "USD" | "EUR";
export type PriceCalculationPriceMode = "fictional_demo" | "provided";

export interface PriceCalculationLineInput {
  id: string;
  name: string;
  specification?: string;
  quantity: string;
  unit: string;
  unitPrice: string;
  /** Engineering quantity unit to which unitPrice applies, e.g. "m". Currency is declared separately. */
  pricingUnit: string;
  sourceNote?: string;
}

export interface PriceCalculationInput {
  currency?: PriceCalculationCurrency;
  priceMode?: PriceCalculationPriceMode;
  lines: PriceCalculationLineInput[];
}

export interface PriceCalculationLineResult extends PriceCalculationLineInput {
  /** Nonnegative major currency units, always with exactly two decimal places. */
  amount: string;
  /** Nonnegative integer minor currency units; string even beyond Number's safe range. */
  amountMinor: string;
}

export interface PriceCalculationResult {
  currency: PriceCalculationCurrency;
  priceMode: PriceCalculationPriceMode;
  roundingPolicy: "half_up_per_line_to_2_decimal_places_then_sum";
  calculationBasis: "based_on_supplied_values";
  lines: PriceCalculationLineResult[];
  subtotal: string;
  subtotalMinor: string;
  total: string;
  totalMinor: string;
}

export type PriceCalculationErrorCode =
  | "invalid_object"
  | "unknown_field"
  | "required"
  | "invalid_type"
  | "invalid_choice"
  | "invalid_decimal"
  | "decimal_precision_exceeded"
  | "integer_digits_exceeded"
  | "string_too_long"
  | "control_character"
  | "unit_mismatch"
  | "duplicate_id"
  | "line_limit_exceeded"
  | "line_amount_limit_exceeded"
  | "total_amount_limit_exceeded";

export interface PriceCalculationError {
  code: PriceCalculationErrorCode;
  /** Root "$", top-level field, or e.g. "lines[2].unitPrice"; indexes are zero based. */
  path: string;
  message: string;
  lineIndex?: number;
  lineId?: string;
}

/** A failed calculation deliberately contains neither partial amounts nor a total. */
export type PriceCalculationResponse =
  | { ok: true; result: PriceCalculationResult }
  | { ok: false; errors: PriceCalculationError[] };

const CURRENCIES = ["CNY", "HKD", "USD", "EUR"] as const;
const PRICE_MODES = ["fictional_demo", "provided"] as const;
const ROUNDING_POLICY = "half_up_per_line_to_2_decimal_places_then_sum" as const;
const MAXIMUM_AMOUNT_MINOR = BigInt(PRICE_CALCULATION_LIMITS.maximumAmountMinor);
const INPUT_KEYS = new Set(["currency", "priceMode", "lines"]);
const LINE_KEYS = new Set(["id", "name", "specification", "quantity", "unit", "unitPrice", "pricingUnit", "sourceNote"]);
const ERROR_CODES: PriceCalculationErrorCode[] = [
  "invalid_object", "unknown_field", "required", "invalid_type", "invalid_choice",
  "invalid_decimal", "decimal_precision_exceeded", "integer_digits_exceeded",
  "string_too_long", "control_character", "unit_mismatch", "duplicate_id", "line_limit_exceeded",
  "line_amount_limit_exceeded", "total_amount_limit_exceeded"
];

const decimalSchema = {
  type: "string",
  minLength: 1,
  maxLength: PRICE_CALCULATION_LIMITS.maximumDecimalCharacters,
  pattern: "^0*[0-9]{1,18}(?:\\.[0-9]{1,18})?$",
  description: "Nonnegative plain decimal string: at most 18 significant integer digits and 18 fractional digits. No exponent, sign, commas, or whitespace."
};
const textSchema = (maxLength: number, required: boolean) => ({
  type: "string",
  maxLength,
  ...(required ? { minLength: 1, pattern: "\\S" } : {})
});
const lineProperties = {
  id: textSchema(PRICE_CALCULATION_LIMITS.maximumIdCharacters, true),
  name: textSchema(PRICE_CALCULATION_LIMITS.maximumNameCharacters, true),
  specification: textSchema(PRICE_CALCULATION_LIMITS.maximumSpecificationCharacters, false),
  quantity: decimalSchema,
  unit: {
    ...textSchema(PRICE_CALCULATION_LIMITS.maximumUnitCharacters, true),
    description: "Engineering quantity unit, for example m, m², kg or item."
  },
  unitPrice: {
    ...decimalSchema,
    description: "Price in the top-level currency for one pricingUnit."
  },
  pricingUnit: {
    ...textSchema(PRICE_CALCULATION_LIMITS.maximumUnitCharacters, true),
    description: "Engineering unit to which unitPrice applies. Write m, not CNY/m; currency is declared by the top-level currency field. Must exactly match unit."
  },
  sourceNote: textSchema(PRICE_CALCULATION_LIMITS.maximumSourceNoteCharacters, false)
};
const lineRequired = ["id", "name", "quantity", "unit", "unitPrice", "pricingUnit"];
const amountSchema = { type: "string", pattern: "^(0|[1-9][0-9]{0,17})\\.[0-9]{2}$" };
const minorSchema = { type: "string", pattern: "^(0|[1-9][0-9]{0,19})$" };

/** JSON-serializable schema for a form or an Agent tool; runtime validation is authoritative. */
export const PRICE_CALCULATION_INPUT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["lines"],
  properties: {
    currency: { type: "string", enum: [...CURRENCIES], default: "CNY" },
    priceMode: { type: "string", enum: [...PRICE_MODES], default: "provided" },
    lines: {
      type: "array", minItems: 1, maxItems: PRICE_CALCULATION_LIMITS.maximumLines,
      items: { type: "object", additionalProperties: false, required: lineRequired, properties: lineProperties }
    }
  }
};

export const PRICE_CALCULATION_RESPONSE_SCHEMA = {
  oneOf: [
    {
      type: "object", additionalProperties: false, required: ["ok", "result"],
      properties: {
        ok: { const: true },
        result: {
          type: "object", additionalProperties: false,
          required: ["currency", "priceMode", "roundingPolicy", "calculationBasis", "lines", "subtotal", "subtotalMinor", "total", "totalMinor"],
          properties: {
            currency: { type: "string", enum: [...CURRENCIES] },
            priceMode: { type: "string", enum: [...PRICE_MODES] },
            roundingPolicy: { const: ROUNDING_POLICY },
            calculationBasis: { const: "based_on_supplied_values" },
            lines: {
              type: "array", minItems: 1, maxItems: PRICE_CALCULATION_LIMITS.maximumLines,
              items: {
                type: "object", additionalProperties: false,
                required: [...lineRequired, "amount", "amountMinor"],
                properties: { ...lineProperties, amount: amountSchema, amountMinor: minorSchema }
              }
            },
            subtotal: amountSchema, subtotalMinor: minorSchema, total: amountSchema, totalMinor: minorSchema
          }
        }
      }
    },
    {
      type: "object", additionalProperties: false, required: ["ok", "errors"],
      properties: {
        ok: { const: false },
        errors: {
          type: "array", minItems: 1,
          items: {
            type: "object", additionalProperties: false, required: ["code", "path", "message"],
            properties: {
              code: { type: "string", enum: [...ERROR_CODES] },
              path: { type: "string" }, message: { type: "string" },
              lineIndex: { type: "integer", minimum: 0, maximum: PRICE_CALCULATION_LIMITS.maximumLines - 1 },
              lineId: { type: "string", maxLength: PRICE_CALCULATION_LIMITS.maximumIdCharacters }
            }
          }
        }
      }
    }
  ]
};

interface ParsedDecimal { value: bigint; scale: number; normalized: string }
type ErrorContext = Pick<PriceCalculationError, "lineIndex" | "lineId">;
type AddError = (code: PriceCalculationErrorCode, path: string, message: string, context?: ErrorContext) => void;

function isDataRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return false;
  // Inputs are JSON records. Do not evaluate getters or accept hidden/symbol fields.
  if (Object.getOwnPropertySymbols(value).length) return false;
  return Object.values(Object.getOwnPropertyDescriptors(value))
    .every((descriptor) => descriptor.enumerable && "value" in descriptor);
}

function unknownFields(record: Record<string, unknown>, allowed: ReadonlySet<string>, prefix: string,
  addError: AddError, context?: ErrorContext): void {
  for (const key of Object.keys(record)) {
    if (!allowed.has(key)) addError("unknown_field", `${prefix}${key}`, "This field is not accepted by the price calculator.", context);
  }
}

function readText(value: unknown, path: string, maximum: number, required: boolean,
  addError: AddError, context?: ErrorContext): string | undefined {
  if (value === undefined && !required) return undefined;
  if (typeof value !== "string") {
    addError(value === undefined ? "required" : "invalid_type", path, "A text string is required.", context);
    return undefined;
  }
  if (value.length > maximum) {
    addError("string_too_long", path, `Text must not exceed ${maximum} characters.`, context);
    return undefined;
  }
  const normalized = value.trim();
  if (required && !normalized) {
    addError("required", path, "This field must not be blank.", context);
    return undefined;
  }
  // Tabs/newlines are ordinary literal text; other ASCII controls are not table data.
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value)) {
    addError("control_character", path, "Text contains an unsupported control character.", context);
    return undefined;
  }
  return normalized;
}

function parseDecimal(value: unknown, path: string, addError: AddError, context: ErrorContext): ParsedDecimal | undefined {
  if (typeof value !== "string") {
    addError(value === undefined ? "required" : "invalid_type", path, "Supply a decimal string, not a numeric value.", context);
    return undefined;
  }
  if (value.length > PRICE_CALCULATION_LIMITS.maximumDecimalCharacters) {
    addError("string_too_long", path, "A decimal string must not exceed 64 characters.", context);
    return undefined;
  }
  if (!value.trim()) {
    addError("required", path, "A decimal value is required; blank is not zero.", context);
    return undefined;
  }
  if (!/^[0-9]+(?:\.[0-9]+)?$/u.test(value)) {
    addError("invalid_decimal", path, "Use a nonnegative plain decimal string without signs, exponents, separators, or whitespace.", context);
    return undefined;
  }
  const [rawInteger, rawFraction = ""] = value.split(".");
  const integer = rawInteger.replace(/^0+(?=\d)/u, "");
  if (integer.length > PRICE_CALCULATION_LIMITS.maximumIntegerDigits) {
    addError("integer_digits_exceeded", path, "At most 18 significant integer digits are supported.", context);
    return undefined;
  }
  if (rawFraction.length > PRICE_CALCULATION_LIMITS.maximumFractionDigits) {
    addError("decimal_precision_exceeded", path, "At most 18 fractional digits are supported.", context);
    return undefined;
  }
  const fraction = rawFraction.replace(/0+$/u, "");
  return {
    value: BigInt(integer + fraction),
    scale: fraction.length,
    normalized: fraction ? `${integer}.${fraction}` : integer
  };
}

function roundedProductMinor(quantity: ParsedDecimal, unitPrice: ParsedDecimal): bigint {
  const product = quantity.value * unitPrice.value;
  const scale = quantity.scale + unitPrice.scale;
  if (scale <= 2) return product * 10n ** BigInt(2 - scale);
  const divisor = 10n ** BigInt(scale - 2);
  const whole = product / divisor;
  return whole + (product % divisor * 2n >= divisor ? 1n : 0n);
}

function money(minor: bigint): string {
  return `${minor / 100n}.${(minor % 100n).toString().padStart(2, "0")}`;
}

/**
 * Round each exact quantity × unitPrice half-up to two decimal places, then sum
 * those displayed line amounts. Subtotal and total coincide: no taxes/discounts.
 * Text is retained as text, never evaluated. Validation failures return no result.
 */
export function calculatePrice(input: unknown): PriceCalculationResponse {
  const errors: PriceCalculationError[] = [];
  const addError: AddError = (code, path, message, context) => errors.push({ code, path, message, ...context });
  if (!isDataRecord(input)) {
    return { ok: false, errors: [{ code: "invalid_object", path: "$", message: "Expected a JSON object containing lines." }] };
  }
  unknownFields(input, INPUT_KEYS, "", addError);
  const currency = input.currency === undefined ? "CNY" : input.currency;
  const priceMode = input.priceMode === undefined ? "provided" : input.priceMode;
  if (!CURRENCIES.some((value) => value === currency)) addError("invalid_choice", "currency", "Currency must be CNY, HKD, USD, or EUR.");
  if (!PRICE_MODES.some((value) => value === priceMode)) addError("invalid_choice", "priceMode", "Price mode must be fictional_demo or provided.");
  if (!Array.isArray(input.lines)) {
    addError(input.lines === undefined ? "required" : "invalid_type", "lines", "Supply an array of price lines.");
    return { ok: false, errors };
  }
  if (input.lines.length === 0 || input.lines.length > PRICE_CALCULATION_LIMITS.maximumLines) {
    addError("line_limit_exceeded", "lines", "Supply between 1 and 500 lines.");
    return { ok: false, errors };
  }
  const ids = new Set<string>();
  const lines: PriceCalculationLineResult[] = [];
  let totalMinor = 0n;
  for (let index = 0; index < input.lines.length; index += 1) {
    const line: unknown = input.lines[index];
    const prefix = `lines[${index}]`;
    if (!isDataRecord(line)) {
      addError("invalid_object", prefix, "Each line must be a JSON object.", { lineIndex: index });
      continue;
    }
    const errorsBefore = errors.length;
    const id = readText(line.id, `${prefix}.id`, PRICE_CALCULATION_LIMITS.maximumIdCharacters, true, addError, { lineIndex: index });
    const context: ErrorContext = { lineIndex: index, ...(id !== undefined ? { lineId: id } : {}) };
    unknownFields(line, LINE_KEYS, `${prefix}.`, addError, context);
    if (id !== undefined) {
      if (ids.has(id)) addError("duplicate_id", `${prefix}.id`, "Line IDs must be unique after trimming.", context);
      ids.add(id);
    }
    const name = readText(line.name, `${prefix}.name`, PRICE_CALCULATION_LIMITS.maximumNameCharacters, true, addError, context);
    const unit = readText(line.unit, `${prefix}.unit`, PRICE_CALCULATION_LIMITS.maximumUnitCharacters, true, addError, context);
    const pricingUnit = readText(line.pricingUnit, `${prefix}.pricingUnit`, PRICE_CALCULATION_LIMITS.maximumUnitCharacters, true, addError, context);
    const specification = readText(line.specification, `${prefix}.specification`, PRICE_CALCULATION_LIMITS.maximumSpecificationCharacters, false, addError, context);
    const sourceNote = readText(line.sourceNote, `${prefix}.sourceNote`, PRICE_CALCULATION_LIMITS.maximumSourceNoteCharacters, false, addError, context);
    const quantity = parseDecimal(line.quantity, `${prefix}.quantity`, addError, context);
    const unitPrice = parseDecimal(line.unitPrice, `${prefix}.unitPrice`, addError, context);
    if (unit !== undefined && pricingUnit !== undefined && unit !== pricingUnit) {
      addError("unit_mismatch", `${prefix}.pricingUnit`, "Pricing unit must exactly match the quantity unit; use only the engineering unit (for example m, not CNY/m). Currency is declared separately and no unit conversion is performed.", context);
    }
    if (errors.length !== errorsBefore || id === undefined || name === undefined || unit === undefined || pricingUnit === undefined || !quantity || !unitPrice) continue;
    const amountMinor = roundedProductMinor(quantity, unitPrice);
    if (amountMinor > MAXIMUM_AMOUNT_MINOR) {
      addError("line_amount_limit_exceeded", `${prefix}.amount`, `Rounded line amount must not exceed ${PRICE_CALCULATION_LIMITS.maximumAmount}.`, context);
      continue;
    }
    totalMinor += amountMinor;
    lines.push({
      id, name, unit, quantity: quantity.normalized, unitPrice: unitPrice.normalized, pricingUnit,
      ...(specification !== undefined ? { specification } : {}),
      ...(sourceNote !== undefined ? { sourceNote } : {}),
      amount: money(amountMinor), amountMinor: amountMinor.toString()
    });
  }
  if (errors.length) return { ok: false, errors };
  if (totalMinor > MAXIMUM_AMOUNT_MINOR) {
    return { ok: false, errors: [{ code: "total_amount_limit_exceeded", path: "total", message: `Total must not exceed ${PRICE_CALCULATION_LIMITS.maximumAmount}.` }] };
  }
  return {
    ok: true,
    result: {
      currency: currency as PriceCalculationCurrency,
      priceMode: priceMode as PriceCalculationPriceMode,
      roundingPolicy: ROUNDING_POLICY,
      calculationBasis: "based_on_supplied_values",
      lines,
      subtotal: money(totalMinor), subtotalMinor: totalMinor.toString(),
      total: money(totalMinor), totalMinor: totalMinor.toString()
    }
  };
}
