import type { SqlStudioValue } from "#shared/sql-studio";

export type SqlPercentileAggregateFunctionName =
  | "percentile"
  | "percentile_approx"
  | "approx_percentile";

type InvalidPercentile = () => Error;

export interface SqlPercentileInput {
  name: SqlPercentileAggregateFunctionName;
  values: SqlStudioValue[];
  percentages: number[];
  percentageArray: boolean;
  frequencies?: SqlStudioValue[];
  accuracy?: number;
}

interface QuantileTuple {
  value: number;
  g: number;
  delta: number;
}

export function sqlIsPercentileAggregate(
  name: string
): name is SqlPercentileAggregateFunctionName {
  return name === "percentile"
    || name === "percentile_approx"
    || name === "approx_percentile";
}

export function sqlPercentilePercentages(
  expression: string,
  invalid: InvalidPercentile
): { percentages: number[]; percentageArray: boolean } {
  const trimmed = expression.trim();
  const arrayMatch = /^array\s*\(([\s\S]*)\)$/iu.exec(trimmed);
  const values = arrayMatch
    ? splitLiteralList(arrayMatch[1] ?? "", invalid)
    : [trimmed];
  if (!values.length) throw invalid();
  const percentages = values.map((value) => numericLiteral(value, invalid));
  if (percentages.some((value) => value < 0 || value > 1)) throw invalid();
  return { percentages, percentageArray: Boolean(arrayMatch) };
}

export function sqlPercentileAccuracy(
  expression: string | undefined,
  invalid: InvalidPercentile
): number {
  if (expression === undefined) return 10_000;
  const accuracy = numericLiteral(expression, invalid);
  if (!Number.isSafeInteger(accuracy) || accuracy < 1 || accuracy > 2_147_483_647) {
    throw invalid();
  }
  return accuracy;
}

export function sqlPercentileEvaluate(
  input: SqlPercentileInput,
  invalid: InvalidPercentile
): SqlStudioValue {
  const pairs = input.values.flatMap((value, index) => {
    if (value === null) return [];
    if (typeof value !== "number" || !Number.isFinite(value)) throw invalid();
    const frequency = input.frequencies
      ? input.frequencies[index] ?? null
      : 1;
    if (
      frequency === null
      || typeof frequency !== "number"
      || !Number.isSafeInteger(frequency)
      || frequency < 1
    ) throw invalid();
    return [{ value, frequency }];
  });
  if (!pairs.length) return null;

  const result = input.name === "percentile"
    ? exactPercentiles(pairs, input.percentages, invalid)
    : approximatePercentiles(
      pairs.map(({ value }) => value),
      input.percentages,
      input.accuracy ?? 10_000
    );
  return input.percentageArray ? result : result[0] ?? null;
}

function exactPercentiles(
  pairs: Array<{ value: number; frequency: number }>,
  percentages: number[],
  invalid: InvalidPercentile
): number[] {
  const ordered = [...pairs].sort((left, right) => left.value - right.value);
  const total = ordered.reduce((sum, pair) => sum + pair.frequency, 0);
  if (!Number.isSafeInteger(total) || total > 10_000_000) throw invalid();
  return percentages.map((percentage) => {
    const position = percentage * (total - 1);
    const lowerRank = Math.floor(position);
    const upperRank = Math.ceil(position);
    const lower = weightedValueAt(ordered, lowerRank);
    const upper = weightedValueAt(ordered, upperRank);
    return lower + ((upper - lower) * (position - lowerRank));
  });
}

function weightedValueAt(
  ordered: Array<{ value: number; frequency: number }>,
  rank: number
): number {
  let cumulative = 0;
  for (const pair of ordered) {
    cumulative += pair.frequency;
    if (rank < cumulative) return pair.value;
  }
  return ordered.at(-1)!.value;
}

function approximatePercentiles(
  values: number[],
  percentages: number[],
  accuracy: number
): number[] {
  const summary = new GreenwaldKhannaSummary(1 / accuracy);
  for (const value of values) summary.insert(value);
  return percentages.map((percentage) => summary.query(percentage));
}

class GreenwaldKhannaSummary {
  private readonly tuples: QuantileTuple[] = [];
  private count = 0;

  constructor(private readonly epsilon: number) {}

  insert(value: number): void {
    const position = lowerBound(this.tuples, value);
    this.count += 1;
    const boundary = position === 0 || position === this.tuples.length;
    const delta = boundary
      ? 0
      : Math.max(0, Math.floor(2 * this.epsilon * this.count) - 1);
    this.tuples.splice(position, 0, { value, g: 1, delta });
    if (this.tuples.length > Math.max(2, Math.ceil(1 / this.epsilon))) {
      this.compress();
    }
  }

  query(percentage: number): number {
    if (!this.tuples.length) throw new Error("Cannot query an empty quantile summary.");
    if (percentage <= 0) return this.tuples[0]!.value;
    if (percentage >= 1) return this.tuples.at(-1)!.value;
    const desiredRank = Math.ceil(percentage * this.count);
    const allowance = this.epsilon * this.count;
    let rankMinimum = 0;
    let previous = this.tuples[0]!;
    for (const tuple of this.tuples) {
      rankMinimum += tuple.g;
      if (rankMinimum + tuple.delta > desiredRank + allowance) return previous.value;
      previous = tuple;
    }
    return this.tuples.at(-1)!.value;
  }

  private compress(): void {
    const threshold = Math.floor(2 * this.epsilon * this.count);
    for (let index = this.tuples.length - 2; index > 0; index -= 1) {
      const current = this.tuples[index]!;
      const next = this.tuples[index + 1]!;
      if (current.g + next.g + next.delta <= threshold) {
        next.g += current.g;
        this.tuples.splice(index, 1);
      }
    }
  }
}

function lowerBound(tuples: QuantileTuple[], value: number): number {
  let low = 0;
  let high = tuples.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (tuples[middle]!.value <= value) low = middle + 1;
    else high = middle;
  }
  return low;
}

function numericLiteral(value: string, invalid: InvalidPercentile): number {
  const trimmed = value.trim();
  if (!/^-?(?:\d+\.?\d*|\.\d+)$/u.test(trimmed)) throw invalid();
  const number = Number(trimmed);
  if (!Number.isFinite(number)) throw invalid();
  return number;
}

function splitLiteralList(value: string, invalid: InvalidPercentile): string[] {
  if (!value.trim()) return [];
  const values = value.split(",").map((item) => item.trim());
  if (values.some((item) => !item)) throw invalid();
  return values;
}
