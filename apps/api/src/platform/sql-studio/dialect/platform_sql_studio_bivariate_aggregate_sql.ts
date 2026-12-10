import type { SqlStudioValue } from "#shared/sql-studio";
import type {
  SqlAggregateFunctionName,
  SqlBivariateAggregateFunctionName
} from "./platform_sql_studio_aggregate_kernel.js";

type InvalidAggregate = () => Error;

export interface SqlBivariateAggregateInput {
  name: SqlBivariateAggregateFunctionName;
  yValues: SqlStudioValue[];
  xValues: SqlStudioValue[];
}

export function sqlIsBivariateAggregate(
  name: SqlAggregateFunctionName
): name is SqlBivariateAggregateFunctionName {
  return name === "corr"
    || name === "covar_pop"
    || name === "covar_samp"
    || name === "regr_slope"
    || name === "regr_intercept";
}

export function sqlBivariateAggregateEvaluate(
  input: SqlBivariateAggregateInput,
  invalid: InvalidAggregate
): SqlStudioValue {
  const pairs: Array<{ x: number; y: number }> = [];
  for (let index = 0; index < input.yValues.length; index += 1) {
    const y = input.yValues[index] ?? null;
    const x = input.xValues[index] ?? null;
    if (y === null || x === null) continue;
    if (
      typeof y !== "number"
      || typeof x !== "number"
      || !Number.isFinite(y)
      || !Number.isFinite(x)
    ) throw invalid();
    pairs.push({ x, y });
  }
  if (!pairs.length) return null;

  const meanX = pairs.reduce((total, pair) => total + pair.x, 0) / pairs.length;
  const meanY = pairs.reduce((total, pair) => total + pair.y, 0) / pairs.length;
  const sums = pairs.reduce((result, pair) => {
    const dx = pair.x - meanX;
    const dy = pair.y - meanY;
    return {
      cross: result.cross + (dx * dy),
      xSquared: result.xSquared + (dx ** 2),
      ySquared: result.ySquared + (dy ** 2)
    };
  }, { cross: 0, xSquared: 0, ySquared: 0 });

  if (input.name === "covar_pop") return sums.cross / pairs.length;
  if (input.name === "covar_samp") {
    return pairs.length < 2 ? null : sums.cross / (pairs.length - 1);
  }
  if (input.name === "corr") {
    const denominator = Math.sqrt(sums.xSquared * sums.ySquared);
    return pairs.length < 2 || denominator === 0 ? null : sums.cross / denominator;
  }
  if (sums.xSquared === 0) return null;
  const slope = sums.cross / sums.xSquared;
  return input.name === "regr_slope" ? slope : meanY - (slope * meanX);
}
