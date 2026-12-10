import type { SqlStudioServiceError } from "../support/platform_sql_studio_internal.js";
import {
  sqlCompileBooleanExpression,
  type SqlCompiledBooleanPredicate
} from "./platform_sql_studio_filter_sql.js";

type InvalidCaseExpression = () => SqlStudioServiceError;

interface CaseBranch<T> {
  predicate: SqlCompiledBooleanPredicate;
  result: T;
}

export interface SqlCaseExpression<T> {
  branches: Array<CaseBranch<T>>;
  elseResult: T | null;
}

export interface SqlIfExpression<T> {
  predicate: SqlCompiledBooleanPredicate;
  thenResult: T;
  elseResult: T;
}

interface CaseKeyword {
  end: number;
  name: "when" | "then" | "else" | "end";
  start: number;
}

export function sqlParseCaseExpression<T>(
  value: string,
  parseResult: (result: string) => T,
  invalid: InvalidCaseExpression
): SqlCaseExpression<T> | null {
  const sql = value.trim();
  const opening = /^case\b/iu.exec(sql);
  if (!opening) return null;

  const keywords = scanCaseKeywords(sql, opening[0].length, invalid);
  if (keywords[0]?.name !== "when") throw invalid();

  const branches: Array<CaseBranch<T>> = [];
  let elseResult: T | null = null;
  let index = 0;
  while (keywords[index]?.name === "when") {
    const when = keywords[index]!;
    const then = keywords[index + 1];
    const next = keywords[index + 2];
    if (then?.name !== "then" || !next || !["when", "else", "end"].includes(next.name)) {
      throw invalid();
    }
    const condition = sql.slice(when.end, then.start).trim();
    const result = sql.slice(then.end, next.start).trim();
    if (!condition || !result) throw invalid();
    branches.push({
      predicate: sqlCompileBooleanExpression(condition, invalid),
      result: parseResult(result)
    });
    index += 2;
  }

  const closing = keywords[index];
  if (closing?.name === "else") {
    const end = keywords[index + 1];
    if (end?.name !== "end" || keywords.length !== index + 2) throw invalid();
    const result = sql.slice(closing.end, end.start).trim();
    if (!result) throw invalid();
    elseResult = parseResult(result);
  } else if (closing?.name !== "end" || keywords.length !== index + 1) {
    throw invalid();
  }

  if (!branches.length) throw invalid();
  return { branches, elseResult };
}

export function sqlParseIfExpression<T>(
  value: string,
  parseResult: (result: string) => T,
  invalid: InvalidCaseExpression
): SqlIfExpression<T> | null {
  const match = /^if\s*\(([\s\S]*)\)$/iu.exec(value.trim());
  if (!match || match[1] === undefined) return null;
  const args = splitIfArguments(match[1], invalid);
  if (args.length !== 3) throw invalid();
  return {
    predicate: sqlCompileBooleanExpression(args[0]!, invalid),
    thenResult: parseResult(args[1]!),
    elseResult: parseResult(args[2]!)
  };
}

function splitIfArguments(
  value: string,
  invalid: InvalidCaseExpression
): string[] {
  const args: string[] = [];
  let start = 0;
  let depth = 0;
  let nestedCases = 0;
  let quote: "'" | "\"" | "`" | "]" | null = null;
  for (let index = 0; index < value.length;) {
    const character = value[index] ?? "";
    if (quote) {
      if (quote === "]" ? character === "]" : character === quote) {
        if ((quote === "'" || quote === "\"") && value[index + 1] === character) {
          index += 2;
          continue;
        }
        quote = null;
      }
      index += 1;
      continue;
    }
    if (character === "'" || character === "\"" || character === "`") {
      quote = character;
      index += 1;
      continue;
    }
    if (character === "[") {
      quote = "]";
      index += 1;
      continue;
    }
    if (character === "(") depth += 1;
    else if (character === ")") {
      depth -= 1;
      if (depth < 0) throw invalid();
    }
    const word = /^[A-Za-z_][A-Za-z_0-9]*/u.exec(value.slice(index))?.[0]?.toLowerCase();
    if (word === "case") nestedCases += 1;
    else if (word === "end" && nestedCases > 0) nestedCases -= 1;
    if (character === "," && depth === 0 && nestedCases === 0) {
      const arg = value.slice(start, index).trim();
      if (!arg) throw invalid();
      args.push(arg);
      start = index + 1;
    }
    index += word?.length ?? 1;
  }
  if (quote || depth !== 0 || nestedCases !== 0) throw invalid();
  const last = value.slice(start).trim();
  if (!last) throw invalid();
  args.push(last);
  return args;
}

function scanCaseKeywords(
  sql: string,
  start: number,
  invalid: InvalidCaseExpression
): CaseKeyword[] {
  const keywords: CaseKeyword[] = [];
  let nestedCases = 0;
  let parentheses = 0;
  let quote: "'" | "\"" | "`" | "]" | null = null;

  for (let index = start; index < sql.length;) {
    const character = sql[index] ?? "";
    if (quote) {
      if (quote === "]" ? character === "]" : character === quote) {
        if ((quote === "'" || quote === "\"") && sql[index + 1] === character) {
          index += 2;
          continue;
        }
        quote = null;
      }
      index += 1;
      continue;
    }
    if (character === "'" || character === "\"" || character === "`") {
      quote = character;
      index += 1;
      continue;
    }
    if (character === "[") {
      quote = "]";
      index += 1;
      continue;
    }
    if (character === "(") {
      parentheses += 1;
      index += 1;
      continue;
    }
    if (character === ")") {
      parentheses -= 1;
      if (parentheses < 0) throw invalid();
      index += 1;
      continue;
    }

    const word = /^[A-Za-z_][A-Za-z_0-9]*/u.exec(sql.slice(index))?.[0];
    if (!word) {
      index += 1;
      continue;
    }
    const name = word.toLowerCase();
    const end = index + word.length;
    if (name === "case") {
      nestedCases += 1;
    } else if (name === "end") {
      if (nestedCases > 0) {
        nestedCases -= 1;
      } else {
        keywords.push({ name: "end", start: index, end });
        if (sql.slice(end).trim()) throw invalid();
        if (parentheses !== 0 || quote) throw invalid();
        return keywords;
      }
    } else if (
      parentheses === 0
      && nestedCases === 0
      && (name === "when" || name === "then" || name === "else")
    ) {
      keywords.push({ name, start: index, end });
    }
    index = end;
  }

  throw invalid();
}
