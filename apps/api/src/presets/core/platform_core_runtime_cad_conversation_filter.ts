import { cadCandidateConstraintsFromMessage } from "./platform_core_runtime_cad_quantity_expression.js";

type Filter = Record<string, unknown>;
const continuity = /(?:沿用上一[轮輪]|(?:同一[张張]|同[张張])[图圖]|[单單]位.{0,8}不[变變]|[上下]限.{0,8}不[变變])/u;
const invalid = () => { throw Error("CAD follow-up quantity conditions cannot be resolved from explicit user requests; restate the unit and bounds. No quantity filter was executed."); };

/** History supplies user intent only, never result evidence. Failed turns still
 * change intent. Assistant answers and model-supplied inherited values are ignored.
 * This deliberately supports a bounded grammar, not arbitrary conversational NLU. */
export function cadConversationCandidateFilter(message: string, history: unknown = []): {
  constraints: Filter; authoritative: boolean;
} {
  function apply(text: string, previous: Filter): { constraints: Filter; authoritative: boolean } {
    if (!/(?:候[选選]|数量|數量|[上下]限|quantity|candidates?)/iu.test(text))
      return { constraints: cadCandidateConstraintsFromMessage(text), authoritative: false };
    const follows = continuity.test(text);
    const updates: Filter = {};
    const removed = new Set<string>();
    let remaining = text.replace(/(?:撤[销銷]|取消|移除)\s*([上下])限/gu, (_, side: string) => {
      removed.add(side === "下" ? "minQuantity" : "maxQuantity"); return "";
    });
    remaining = remaining.replace(/(?:候[选選](?:数量|數量)\s*)?([上下])限\s*(?:改[为為]|[恢还還][复復]为|恢復為|[设設][为為])\s*(-?\d+(?:\.\d+)?)\s*[（(]\s*(不含|含)\s*(-?\d+(?:\.\d+)?)\s*[）)]/gu,
      (_, side: string, value: string, inclusive: string, repeated: string) => {
        const key = side === "下" ? "minQuantity" : "maxQuantity";
        if (Number(value) !== Number(repeated) || Number(value) < 0 || updates[key] !== undefined) invalid();
        updates[key] = Number(value); updates[`${key}Inclusive`] = inclusive === "含";
        return "";
      });
    if (/[上下]限\s*(?:改|恢[复復]|[设設]|[为為]|=)/u.test(remaining)) invalid();
    const explicit = { ...cadCandidateConstraintsFromMessage(remaining), ...updates };
    const changes = Object.keys(updates).length > 0 || removed.size > 0;
    // Referring to the same drawing and discussing physical/reference counts
    // does not request an inherited engineering interval. Keep actual bound,
    // unit and filter continuation requests fail-closed as before.
    if (follows && !changes && !Object.keys(explicit).length
      && !/(?:[单單]位|[上下]限|[条條]件|[筛篩][选選]|(?:数量|數量).{0,8}(?:不变|不變)|quantityUnit|minQuantity|maxQuantity)/u.test(text))
      return { constraints: explicit, authoritative: false };
    if (!follows && !changes) return { constraints: explicit, authoritative: false };
    const constraints: Filter = {};
    const keepAll = /(?:其他|其它|其[余餘])[条條]件沿用上一[轮輪]/u.test(text);
    if (follows) {
      if (keepAll || /[单單]位.{0,8}不[变變]/u.test(text)) constraints.quantityUnit = previous.quantityUnit;
      for (const [side, pattern] of [["minQuantity", /下限.{0,5}不[变變]/u], ["maxQuantity", /上限.{0,5}不[变變]/u]] as const) {
        if (keepAll || pattern.test(text)) {
          if (previous[side] !== undefined) {
            constraints[side] = previous[side]; constraints[`${side}Inclusive`] = previous[`${side}Inclusive`];
          }
        }
      }
      if (!constraints.quantityUnit && !explicit.quantityUnit) invalid();
    }
    Object.assign(constraints, explicit);
    for (const side of removed) {
      if (explicit[side] !== undefined) invalid();
      delete constraints[side]; delete constraints[`${side}Inclusive`];
    }
    for (const [side, pattern] of [["minQuantity", /下限.{0,5}不[变變]/u], ["maxQuantity", /上限.{0,5}不[变變]/u]] as const) {
      // An absent bound is known only when an explicit earlier request removed
      // it. The caller must not fill it with a model guess.
      if (pattern.test(text) && !Object.keys(previous).length) invalid();
      if (pattern.test(text) && (explicit[side] !== undefined || removed.has(side))) invalid();
    }
    if (!constraints.quantityUnit && (constraints.minQuantity !== undefined || constraints.maxQuantity !== undefined)) invalid();
    if (typeof constraints.minQuantity === "number" && typeof constraints.maxQuantity === "number"
      && (constraints.minQuantity > constraints.maxQuantity || (constraints.minQuantity === constraints.maxQuantity
        && (constraints.minQuantityInclusive === false || constraints.maxQuantityInclusive === false)))) invalid();
    return { constraints, authoritative: true };
  }
  if (!continuity.test(message) || !/(?:候[选選]|数量|數量|[上下]限|quantity|candidates?)/iu.test(message)) return apply(message, {});
  if (!Array.isArray(history) || history.length > 12) invalid();
  let previous: Filter = {};
  for (const turn of history as unknown[]) {
    if (!turn || typeof turn !== "object" || typeof (turn as { input?: unknown }).input !== "string") invalid();
    try { previous = apply((turn as { input: string }).input, previous).constraints; }
    catch { previous = {}; } // A later standalone request may establish a new scope.
  }
  return apply(message, previous);
}
