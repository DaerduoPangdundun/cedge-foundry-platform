// Price result formatting only. Amount strings come from the calculator;
// visible rows never determine, revise or approximate its totals.
import type {AgentToolCallPreview} from "../runtime/platform_agent_runtime_types.js";
import {recordValue} from "../runtime/platform_agent_runtime_values.js";
import {jsonCharCount, selectedRecordFields, type ToolResultModelBudget} from "../models/platform_agent_tool_result_model_support.js";

const TOTAL_FIELDS = ["currency", "priceMode", "roundingPolicy", "calculationBasis",
  "subtotal", "subtotalMinor", "total", "totalMinor"];
const LINE_FIELDS = ["id", "name", "specification", "quantity", "unit", "unitPrice", "pricingUnit", "sourceNote", "amount", "amountMinor"];
const ERROR_FIELDS = ["code", "path", "message", "lineIndex", "lineId"];
// Typical CAD pricing batches are larger than the generic 25-row result
// preview. Keep the result bounded, but let a normal 36-line calculation stay
// complete inside the dedicated price-result budget.
const MAXIMUM_VISIBLE_RECORDS = 100;

export function priceToolCallResultForModel(
  call: AgentToolCallPreview,
  baseBudget: ToolResultModelBudget,
  sharedPayloadLimit?: number
): Record<string, unknown> {
  const limit = Math.max(1_800, Math.min(baseBudget.maxPayloadChars,
    sharedPayloadLimit === undefined ? Number.POSITIVE_INFINITY : Math.floor(sharedPayloadLimit)));
  const source = recordValue(call.resultPreview), result = recordValue(source.result);
  let includeReference = Boolean(call.resultRef);
  const envelope = (preview: Record<string, unknown>, ok: boolean): Record<string, unknown> => ({
    ok, name: call.name,
    ...(includeReference ? {resultRef: call.resultRef} : call.resultRef ? {resultRefOmitted: true} : {}),
    resultPreview: preview
  });
  const unavailable = (reason: string): Record<string, unknown> => {
    includeReference = Boolean(call.resultRef);
    const preview = {kind: "price_calculation", modelPreviewUnavailable: true, reason,
      instruction: "The price result cannot be displayed within this evidence budget. Read the sealed result or increase the budget; no amount or empty error list is established by this unavailable preview."};
    let packet = envelope(preview, false);
    if (jsonCharCount(packet) > limit) {includeReference = false; packet = envelope(preview, false);}
    return packet;
  };

  if (source.kind !== "price_calculation") return unavailable("price_result_contract_unavailable");
  if (source.ok === false) {
    if (!Array.isArray(source.errors) || !source.errors.length) return unavailable("price_errors_unavailable");
    const sourceErrors = source.errors;
    const errors = sourceErrors.slice(0, MAXIMUM_VISIBLE_RECORDS).map(error => selectedRecordFields(error, ERROR_FIELDS));
    const packet = () => envelope({ok: false, kind: "price_calculation", errors,
      errorCount: sourceErrors.length, modelVisibleErrorCount: errors.length,
      modelOmittedErrorCount: sourceErrors.length - errors.length,
      errorsComplete: errors.length === sourceErrors.length,
      instruction: "Calculation failed; no partial amounts or total were produced. Correct the displayed error paths and retry. Omitted errors remain at resultRef, resultPath=errors; an omitted error is not a corrected field."
    }, false);
    let fitted = packet();
    while (errors.length && jsonCharCount(fitted) > limit) {errors.pop(); fitted = packet();}
    if (jsonCharCount(fitted) > limit) {includeReference = false; fitted = packet();}
    return jsonCharCount(fitted) <= limit ? fitted : unavailable("price_errors_exceed_model_budget");
  }

  if (source.ok !== true || call.ok === false || typeof source.calculationId !== "string"
    || !source.calculationId || !Array.isArray(result.lines)
    || TOTAL_FIELDS.some(field => typeof result[field] !== "string"))
    return unavailable("price_result_contract_incomplete");

  const sourceLines = result.lines;
  const totals = selectedRecordFields(result, TOTAL_FIELDS);
  const lines = sourceLines.slice(0, MAXIMUM_VISIBLE_RECORDS).map(line => selectedRecordFields(line, LINE_FIELDS));
  const packet = () => envelope({ok: true, kind: "price_calculation", calculationId: source.calculationId,
    result: {...totals, lines}, totalLineCount: sourceLines.length,
    modelVisibleLineCount: lines.length, modelOmittedLineCount: sourceLines.length - lines.length,
    linesComplete: lines.length === sourceLines.length,
    lineDetailsComplete: lines.length === sourceLines.length && lines.every(line => !line.deferredFields),
    totalsScope: "all_supplied_rows_including_omitted_rows",
    instruction: lines.length === sourceLines.length
      ? "Subtotal and total are the calculator's exact results for ALL supplied rows. Copy these amount strings; do not recalculate from visible rows. Quantities, prices and amounts are supplied values; do not invent or alter them."
      : "Subtotal and total are the calculator's exact results for ALL supplied rows, including omitted rows. Copy these amount strings; do not recalculate from visible rows. Only the displayed line prefix is available here; do not list, infer or invent omitted line quantities, prices or amounts. Full line details remain at resultRef, resultPath=result.lines."
  }, true);
  let fitted = packet();
  if (jsonCharCount(fitted) > limit) {
    // Defer whole optional text fields before omitting any line. Never cut a
    // quantity, unit price, amount, source identifier or source name in half.
    lines.forEach((line, index) => {
      const deferredFields = ["specification", "sourceNote"].filter(field => Object.hasOwn(line, field));
      if (!deferredFields.length) return;
      for (const field of deferredFields) delete line[field];
      line.deferredFields = deferredFields;
      line.detailsResultPath = `result.lines[${index}]`;
    });
    fitted = packet();
  }
  while (lines.length && jsonCharCount(fitted) > limit) {lines.pop(); fitted = packet();}
  // A pathological seal must not evict otherwise representable exact totals.
  // Normal references are preserved verbatim; omissions are explicit.
  if (jsonCharCount(fitted) > limit) {includeReference = false; fitted = packet();}
  return jsonCharCount(fitted) <= limit ? fitted : unavailable("price_totals_or_identity_exceed_model_budget");
}
