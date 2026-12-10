import type { SqlStudioColumn } from "#shared/sql-studio";

type InvalidGrouping = () => Error;
type ResolveColumn = (value: string) => SqlStudioColumn;

const MAX_CUBE_COLUMNS = 8;
const MAX_GROUPING_SETS = 256;

export interface SqlGroupingSet {
  activeColumnIds: ReadonlySet<string>;
}

export interface SqlGroupingPlan {
  advanced: boolean;
  columns: SqlStudioColumn[];
  sets: SqlGroupingSet[];
}

export function sqlGroupingPlan(
  clause: string,
  resolveColumn: ResolveColumn,
  invalid: InvalidGrouping
): SqlGroupingPlan {
  const elements = splitSqlList(clause, invalid);
  const allColumns = new Map<string, SqlStudioColumn>();
  let advanced = false;
  let combinations: SqlStudioColumn[][] = [[]];

  for (const element of elements) {
    const parsed = parseGroupingElement(element, resolveColumn, invalid);
    advanced ||= parsed.advanced;
    for (const columns of parsed.sets) {
      for (const column of columns) allColumns.set(column.id, column);
    }
    combinations = combineGroupingSets(combinations, parsed.sets, invalid);
  }

  return {
    advanced,
    columns: [...allColumns.values()],
    sets: combinations.map((columns) => ({
      activeColumnIds: new Set(columns.map((column) => column.id))
    }))
  };
}

function parseGroupingElement(
  value: string,
  resolveColumn: ResolveColumn,
  invalid: InvalidGrouping
): { advanced: boolean; sets: SqlStudioColumn[][] } {
  const functionMatch = /^(rollup|cube|grouping\s+sets)\s*\(([\s\S]*)\)$/iu.exec(value.trim());
  if (!functionMatch?.[1] || functionMatch[2] === undefined) {
    if (/[()]/u.test(value)) throw invalid();
    return { advanced: false, sets: [[resolveColumn(value)]] };
  }

  const name = functionMatch[1].replace(/\s+/gu, " ").toLowerCase();
  const body = functionMatch[2].trim();
  if (!body) throw invalid();
  if (name === "grouping sets") {
    const sets = splitSqlList(body, invalid).map((item) =>
      parseGroupingTuple(item, resolveColumn, invalid)
    );
    if (!sets.length || sets.length > MAX_GROUPING_SETS) throw invalid();
    return { advanced: true, sets };
  }

  const columns = splitSqlList(body, invalid).map(resolveColumn);
  ensureUniqueColumns(columns, invalid);
  if (name === "rollup") {
    return {
      advanced: true,
      sets: Array.from(
        { length: columns.length + 1 },
        (_, index) => columns.slice(0, columns.length - index)
      )
    };
  }
  if (columns.length > MAX_CUBE_COLUMNS) throw invalid();
  const sets = Array.from({ length: 2 ** columns.length }, (_, mask) =>
    columns.filter((_, index) => (mask & (1 << (columns.length - index - 1))) !== 0)
  ).reverse();
  return { advanced: true, sets };
}

function parseGroupingTuple(
  value: string,
  resolveColumn: ResolveColumn,
  invalid: InvalidGrouping
): SqlStudioColumn[] {
  const trimmed = value.trim();
  if (trimmed === "()") return [];
  if (!trimmed.startsWith("(")) {
    if (/[()]/u.test(trimmed)) throw invalid();
    return [resolveColumn(trimmed)];
  }
  const body = enclosingParenthesesBody(trimmed, invalid);
  if (!body) return [];
  const columns = splitSqlList(body, invalid).map(resolveColumn);
  ensureUniqueColumns(columns, invalid);
  return columns;
}

function combineGroupingSets(
  leftSets: SqlStudioColumn[][],
  rightSets: SqlStudioColumn[][],
  invalid: InvalidGrouping
): SqlStudioColumn[][] {
  const combined: SqlStudioColumn[][] = [];
  for (const left of leftSets) {
    for (const right of rightSets) {
      const columns = [...left, ...right];
      ensureUniqueColumns(columns, invalid);
      combined.push(columns);
      if (combined.length > MAX_GROUPING_SETS) throw invalid();
    }
  }
  return combined;
}

function ensureUniqueColumns(
  columns: SqlStudioColumn[],
  invalid: InvalidGrouping
): void {
  if (new Set(columns.map((column) => column.id)).size !== columns.length) throw invalid();
}

function enclosingParenthesesBody(value: string, invalid: InvalidGrouping): string {
  let depth = 0;
  let quote: "'" | "\"" | "`" | "]" | null = null;
  for (let index = 0; index < value.length; index += 1) {
    const character = value[index] ?? "";
    if (quote) {
      if (quote === "]" ? character === "]" : character === quote) quote = null;
      continue;
    }
    if (character === "'" || character === "\"" || character === "`") quote = character;
    else if (character === "[") quote = "]";
    else if (character === "(") depth += 1;
    else if (character === ")") {
      depth -= 1;
      if (depth === 0 && index !== value.length - 1) throw invalid();
    }
    if (depth < 0) throw invalid();
  }
  if (quote || depth !== 0 || !value.endsWith(")")) throw invalid();
  return value.slice(1, -1).trim();
}

function splitSqlList(value: string, invalid: InvalidGrouping): string[] {
  const items: string[] = [];
  let current = "";
  let depth = 0;
  let quote: "'" | "\"" | "`" | "]" | null = null;
  for (let index = 0; index < value.length; index += 1) {
    const character = value[index] ?? "";
    if (quote) {
      current += character;
      if (quote === "]" ? character === "]" : character === quote) quote = null;
      continue;
    }
    if (character === "'" || character === "\"" || character === "`") quote = character;
    else if (character === "[") quote = "]";
    else if (character === "(") depth += 1;
    else if (character === ")") depth -= 1;
    if (depth < 0) throw invalid();
    if (character === "," && depth === 0) {
      if (!current.trim()) throw invalid();
      items.push(current.trim());
      current = "";
    } else current += character;
  }
  if (quote || depth !== 0 || !current.trim()) throw invalid();
  items.push(current.trim());
  return items;
}
