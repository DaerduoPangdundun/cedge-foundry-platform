/** A deliberately bounded conjunction grammar, not general natural-language understanding.
 * Exclusion complements ONE comparison. A union or a negated interval cannot be
 * represented by the tool's interval schema and must never be silently widened. */
type Bound = { side: "minQuantity" | "maxQuantity"; value: number; inclusive: boolean };
const number = "(-?\\d+(?:\\.\\d+)?)(?![\\d.eE])";
const operators: Array<[string, Bound["side"], boolean]> = [
  ["大[于於]等[于於]|不[小低少][于於]|至少|>=|≥|(?:not|no) less than|at least", "minQuantity", true],
  ["小[于於]等[于於]|不大[于於]|不超[过過]|至多|<=|≤|(?:not|no) (?:more|greater) than|at most", "maxQuantity", true],
  ["大[于於]|超[过過]|>|(?:more|greater) than", "minQuantity", false],
  ["小[于於]|低[于於]|少[于於]|<|less than", "maxQuantity", false]
];
const comparisonLanguage = /(?:[大小低少][于於]|超[过過]|至少|至多|[<>≤≥=]|\b(?:than|least|most|between)\b|不是|不等|以[内內外上下来]|或者|或是|\bor\b)/iu;
const reject = () => { throw Error("CAD quantity constraint is ambiguous or unsupported; use an explicit unit and a conjunction of lower/upper bounds. No quantity filter was executed."); };

function intersect(result: Record<string, unknown>, bound: Bound) {
  if (!Number.isFinite(bound.value) || bound.value < 0) reject();
  const prior = result[bound.side];
  if (typeof prior !== "number" || (bound.side === "minQuantity" ? bound.value > prior : bound.value < prior)) {
    result[bound.side] = bound.value; result[`${bound.side}Inclusive`] = bound.inclusive;
  } else if (bound.value === prior) result[`${bound.side}Inclusive`] = result[`${bound.side}Inclusive`] !== false && bound.inclusive;
}

export function cadCandidateConstraintsFromMessage(message: string): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  const units = [...message.matchAll(/(?:quantityUnit\s*[:=]|(?:單位|单位)\s*(?:为|為|是|=)?)\s*[`'"“”]?(平方米|平方公尺|米|公尺|m²|m2|mm|cm|m|item|count)(?![a-z])/giu)]
    .map(m => /^(?:米|公尺)$/u.test(m[1]!) ? "m" : /^(?:平方米|平方公尺|m2)$/iu.test(m[1]!) ? "m²" : m[1]!.toLowerCase());
  if (new Set(units).size > 1) reject();
  if (units.length) result.quantityUnit = units[0];
  for (const match of message.matchAll(/(?:候[选選]\s*)?(?:数量|數量|candidateQuantity|quantity)(?![a-z])\s*([^。；;\n]*)/giu)) {
    let rest = match[1]!.trim();
    const prefix = message.slice(0, match.index).split(/[。；;\n，,]/u).at(-1)!.trim();
    const exclude = /(?:排除|剔除|去掉|exclude|excluding)\s*$/iu.test(prefix);
    if (/(?:不要|并非|並非|不是|非|not)\s*$/iu.test(prefix)) reject();
    const bounds: Bound[] = [];
    const range = rest.match(new RegExp(`^(?:在|介[于於]|为|為|between)?\\s*${number}\\s*(?:[-–—~至到]|and|to)\\s*${number}`, "iu"));
    if (range) {
      bounds.push({ side: "minQuantity", value: Number(range[1]), inclusive: true }, { side: "maxQuantity", value: Number(range[2]), inclusive: true });
      rest = rest.slice(range[0].length).trim();
    }
    for (;;) {
      let found = false;
      for (const [pattern, side, inclusive] of operators) {
        const predicate = rest.match(new RegExp(`^(?:${pattern})\\s*${number}`, "iu"));
        if (!predicate) continue;
        bounds.push({ side, value: Number(predicate[1]), inclusive });
        rest = rest.slice(predicate[0].length).trim(); found = true; break;
      }
      const connector = rest.match(/^(?:[,，、]\s*)?(?:且|并且|並且|同时|同時|及|和|and)\s*(?:(?:候[选選]\s*)?(?:数量|數量|quantity)\s*)?/iu);
      if (connector && (found || range)) { rest = rest.slice(connector[0].length).trim(); continue; }
      break;
    }
    // Do not swallow an unsupported trailing predicate after a valid prefix.
    // Text after a sentence/comma may describe output, not another quantity.
    if (comparisonLanguage.test(rest) || /^(?:不|非|[()（）]|\d|[-+])/u.test(rest)) reject();
    if (!bounds.length) { if (exclude) reject(); continue; }
    if (exclude) {
      if (bounds.length !== 1) reject();
      const bound = bounds[0]!;
      bounds[0] = { side: bound.side === "minQuantity" ? "maxQuantity" : "minQuantity", value: bound.value, inclusive: !bound.inclusive };
    }
    bounds.forEach(bound => intersect(result, bound));
  }
  if (typeof result.minQuantity === "number" && typeof result.maxQuantity === "number"
    && (result.minQuantity > result.maxQuantity || (result.minQuantity === result.maxQuantity
      && (result.minQuantityInclusive === false || result.maxQuantityInclusive === false)))) reject();
  return result;
}
