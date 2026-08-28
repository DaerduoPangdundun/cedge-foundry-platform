export type PlatformObjectPropertyFilterOperator =
  | "equals"
  | "not_equals"
  | "contains"
  | "starts_with"
  | "phrase"
  | "phrase_prefix"
  | "prefix_on_last_token"
  | "match_any_token"
  | "match_all_tokens"
  | "fuzzy_match_any_token"
  | "fuzzy_match_all_tokens"
  | "in"
  | "lt"
  | "lte"
  | "gt"
  | "gte"
  | "has_property"
  | "not_has_property";

export type PlatformObjectPropertyFilterScalar = string | number | boolean;
export type PlatformObjectPropertyFilterFuzziness = "auto" | 0 | 1 | 2;

export type PlatformObjectPropertyFilterExpression = {
  operator: PlatformObjectPropertyFilterOperator;
  value?: PlatformObjectPropertyFilterScalar | PlatformObjectPropertyFilterScalar[];
  fuzziness?: PlatformObjectPropertyFilterFuzziness;
};

export type NormalizedPlatformObjectPropertyFilter = {
  propertyId: string;
  operator: PlatformObjectPropertyFilterOperator;
  value?: string | string[];
  comparisonType?: "number" | "string";
  fuzziness?: PlatformObjectPropertyFilterFuzziness;
};

const PROPERTY_ID_PATTERN = /^[A-Za-z0-9_-]{1,80}$/;
const FILTER_OPERATORS = new Set<PlatformObjectPropertyFilterOperator>([
  "equals",
  "not_equals",
  "contains",
  "starts_with",
  "phrase",
  "phrase_prefix",
  "prefix_on_last_token",
  "match_any_token",
  "match_all_tokens",
  "fuzzy_match_any_token",
  "fuzzy_match_all_tokens",
  "in",
  "lt",
  "lte",
  "gt",
  "gte",
  "has_property",
  "not_has_property"
]);
const TOKEN_FILTER_OPERATORS = new Set<PlatformObjectPropertyFilterOperator>([
  "phrase",
  "phrase_prefix",
  "prefix_on_last_token",
  "match_any_token",
  "match_all_tokens",
  "fuzzy_match_any_token",
  "fuzzy_match_all_tokens"
]);
const FUZZY_FILTER_OPERATORS = new Set<PlatformObjectPropertyFilterOperator>([
  "fuzzy_match_any_token",
  "fuzzy_match_all_tokens"
]);
const MAX_FILTER_TOKENS = 64;

export function normalizePlatformObjectPropertyFilters(
  filters?: Record<string, unknown>
): NormalizedPlatformObjectPropertyFilter[] {
  if (!filters) return [];
  const normalized: NormalizedPlatformObjectPropertyFilter[] = [];
  for (const [propertyId, rawFilter] of Object.entries(filters).slice(0, 20)) {
    if (!PROPERTY_ID_PATTERN.test(propertyId)) continue;
    const filter = normalizedFilter(propertyId, rawFilter);
    if (filter) normalized.push(filter);
  }
  return normalized;
}

export function validatePlatformObjectPropertyFilters(filters?: Record<string, unknown>): string | null {
  if (!filters) return null;
  const entries = Object.entries(filters);
  if (entries.length > 20) return "object filters support at most 20 properties";
  for (const [propertyId, rawFilter] of entries) {
    if (!PROPERTY_ID_PATTERN.test(propertyId)) {
      return `object filter property id is invalid: ${propertyId}`;
    }
    if (!normalizedFilter(propertyId, rawFilter)) {
      return `object filter is invalid for property: ${propertyId}`;
    }
  }
  return null;
}

export function matchesPlatformObjectPropertyFilters(
  properties: Record<string, unknown>,
  filters?: Record<string, unknown>
): boolean {
  return normalizePlatformObjectPropertyFilters(filters).every((filter) => {
    const hasProperty = Object.hasOwn(properties, filter.propertyId)
      && properties[filter.propertyId] !== null
      && properties[filter.propertyId] !== undefined;
    if (filter.operator === "has_property") return hasProperty;
    if (filter.operator === "not_has_property") return !hasProperty;
    if (TOKEN_FILTER_OPERATORS.has(filter.operator)) {
      return typeof filter.value === "string"
        && matchesTokenFilter(
          properties[filter.propertyId],
          filter.value,
          filter.operator,
          filter.fuzziness
        );
    }
    const actual = normalizedScalar(properties[filter.propertyId]);
    if (filter.operator === "in") {
      return Array.isArray(filter.value) && filter.value.includes(actual);
    }
    if (Array.isArray(filter.value)) return false;
    if (filter.value === undefined) return false;
    if (filter.operator === "not_equals") {
      return Object.hasOwn(properties, filter.propertyId) && actual !== filter.value;
    }
    if (filter.operator === "contains") return actual.includes(filter.value);
    if (filter.operator === "starts_with") return actual.startsWith(filter.value);
    if (["lt", "lte", "gt", "gte"].includes(filter.operator)) {
      const comparison = comparePropertyScalars(properties[filter.propertyId], filter.value);
      if (comparison === null) return false;
      if (filter.operator === "lt") return comparison < 0;
      if (filter.operator === "lte") return comparison <= 0;
      if (filter.operator === "gt") return comparison > 0;
      return comparison >= 0;
    }
    return actual === filter.value;
  });
}

function normalizedFilter(
  propertyId: string,
  rawFilter: unknown
): NormalizedPlatformObjectPropertyFilter | null {
  if (isFilterExpression(rawFilter)) {
    const operator = rawFilter.operator;
    if (!FUZZY_FILTER_OPERATORS.has(operator) && rawFilter.fuzziness !== undefined) return null;
    if (operator === "has_property" || operator === "not_has_property") {
      return rawFilter.value === undefined ? { propertyId, operator } : null;
    }
    if (TOKEN_FILTER_OPERATORS.has(operator)) {
      const value = normalizedSingle(rawFilter.value);
      if (value === null || tokenizeSearchText(value).length > MAX_FILTER_TOKENS) return null;
      const fuzziness = FUZZY_FILTER_OPERATORS.has(operator)
        ? normalizedFuzziness(rawFilter.fuzziness)
        : undefined;
      return fuzziness === null
        ? null
        : {
          propertyId,
          operator,
          value,
          ...(fuzziness === undefined ? {} : { fuzziness })
        };
    }
    if (operator === "lt" || operator === "lte" || operator === "gt" || operator === "gte") {
      const value = normalizedComparableSingle(rawFilter.value);
      return value === null
        ? null
        : {
          propertyId,
          operator,
          value,
          comparisonType: typeof rawFilter.value === "number" ? "number" : "string"
        };
    }
    if (operator === "in") {
      const values = normalizedList(rawFilter.value);
      return values ? { propertyId, operator, value: values } : null;
    }
    const value = normalizedSingle(rawFilter.value);
    return value === null ? null : { propertyId, operator, value };
  }
  if (Array.isArray(rawFilter)) {
    const values = normalizedList(rawFilter);
    return values ? { propertyId, operator: "in", value: values } : null;
  }
  const value = normalizedSingle(rawFilter);
  return value === null ? null : { propertyId, operator: "equals", value };
}

function isFilterExpression(value: unknown): value is PlatformObjectPropertyFilterExpression {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return typeof record.operator === "string"
    && FILTER_OPERATORS.has(record.operator as PlatformObjectPropertyFilterOperator)
    && (
      record.operator === "has_property"
      || record.operator === "not_has_property"
      || Object.hasOwn(record, "value")
    );
}

function normalizedFuzziness(value: unknown): PlatformObjectPropertyFilterFuzziness | null | undefined {
  if (value === undefined) return undefined;
  return value === "auto" || value === 0 || value === 1 || value === 2 ? value : null;
}

function normalizedList(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length > 1000) return null;
  const values = value.map(normalizedSingle);
  if (values.some((item) => item === null)) return null;
  return [...new Set(values as string[])];
}

function normalizedSingle(value: unknown): string | null {
  if (
    typeof value !== "string"
    && typeof value !== "number"
    && typeof value !== "boolean"
  ) return null;
  if (typeof value === "number" && !Number.isFinite(value)) return null;
  const normalized = String(value).trim().toLowerCase();
  return normalized && normalized.length <= 500 ? normalized : null;
}

function normalizedComparableSingle(value: unknown): string | null {
  if (
    typeof value !== "string"
    && typeof value !== "number"
  ) return null;
  if (typeof value === "number" && !Number.isFinite(value)) return null;
  const normalized = String(value).trim();
  return normalized && normalized.length <= 500 ? normalized : null;
}

function comparePropertyScalars(actual: unknown, expected: string | string[] | undefined): number | null {
  if (Array.isArray(expected) || expected === undefined) return null;
  if (
    typeof actual !== "string"
    && typeof actual !== "number"
    && typeof actual !== "boolean"
  ) return null;
  if (typeof actual === "boolean") return null;
  const actualTemporal = temporalEpoch(actual);
  const expectedTemporal = temporalEpoch(expected);
  if (actualTemporal !== null || expectedTemporal !== null) {
    return actualTemporal !== null && expectedTemporal !== null
      ? compareNumbers(actualTemporal, expectedTemporal)
      : null;
  }
  const actualNumber = numericScalar(actual);
  const expectedNumber = numericScalar(expected);
  if (actualNumber !== null || expectedNumber !== null) {
    return actualNumber !== null && expectedNumber !== null
      ? compareNumbers(actualNumber, expectedNumber)
      : null;
  }
  const left = normalizedScalar(actual);
  const right = expected.trim().toLowerCase();
  return left < right ? -1 : left > right ? 1 : 0;
}

function temporalEpoch(value: string | number): number | null {
  if (typeof value !== "string") return null;
  if (!/^\d{4}-\d{2}-\d{2}(?:T.*)?$/u.test(value)) return null;
  const parsed = Date.parse(value.length === 10 ? `${value}T00:00:00.000Z` : value);
  return Number.isFinite(parsed) ? parsed : null;
}

function numericScalar(value: string | number): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/u.test(value)) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function compareNumbers(left: number, right: number): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function normalizedScalar(value: unknown): string {
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return String(value).trim().toLowerCase();
  }
  return value === null || value === undefined ? "" : JSON.stringify(value).toLowerCase();
}

function matchesTokenFilter(
  actual: unknown,
  query: string,
  operator: PlatformObjectPropertyFilterOperator,
  fuzziness: PlatformObjectPropertyFilterFuzziness | undefined
): boolean {
  const queryTokens = tokenizeSearchText(query);
  if (!queryTokens.length) return false;
  return filterTextCandidates(actual).some((candidate) => {
    const actualTokens = tokenizeSearchText(candidate);
    if (!actualTokens.length) return false;
    if (operator === "phrase" || operator === "phrase_prefix") {
      return containsTokenPhrase(actualTokens, queryTokens, operator === "phrase_prefix");
    }
    if (operator === "prefix_on_last_token") {
      return queryTokens.every((token, index) => actualTokens.some((actualToken) =>
        index === queryTokens.length - 1 ? actualToken.startsWith(token) : actualToken === token));
    }
    if (operator === "match_any_token") {
      return queryTokens.some((token) => actualTokens.includes(token));
    }
    if (operator === "match_all_tokens") {
      return queryTokens.every((token) => actualTokens.includes(token));
    }
    const match = (token: string) => actualTokens.some((actualToken) =>
      levenshteinWithin(actualToken, token, tokenFuzziness(token, fuzziness)));
    return operator === "fuzzy_match_any_token"
      ? queryTokens.some(match)
      : queryTokens.every(match);
  });
}

function filterTextCandidates(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

function tokenizeSearchText(value: string): string[] {
  return value
    .normalize("NFKC")
    .toLocaleLowerCase("en-US")
    .split(/[^\p{L}\p{N}_.]+/u)
    .filter(Boolean);
}

function containsTokenPhrase(actual: string[], query: string[], prefixLast: boolean): boolean {
  if (query.length > actual.length) return false;
  for (let offset = 0; offset <= actual.length - query.length; offset += 1) {
    const matches = query.every((token, index) => {
      const candidate = actual[offset + index]!;
      return prefixLast && index === query.length - 1
        ? candidate.startsWith(token)
        : candidate === token;
    });
    if (matches) return true;
  }
  return false;
}

function tokenFuzziness(
  token: string,
  fuzziness: PlatformObjectPropertyFilterFuzziness | undefined
): number {
  if (typeof fuzziness === "number") return fuzziness;
  return token.length <= 2 ? 0 : token.length <= 5 ? 1 : 2;
}

function levenshteinWithin(left: string, right: string, maximum: number): boolean {
  if (left === right) return true;
  if (maximum === 0 || Math.abs(left.length - right.length) > maximum) return false;
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let leftIndex = 1; leftIndex <= left.length; leftIndex += 1) {
    const current = [leftIndex];
    for (let rightIndex = 1; rightIndex <= right.length; rightIndex += 1) {
      const substitution = previous[rightIndex - 1]!
        + (left[leftIndex - 1] === right[rightIndex - 1] ? 0 : 1);
      current[rightIndex] = Math.min(
        previous[rightIndex]! + 1,
        current[rightIndex - 1]! + 1,
        substitution
      );
    }
    previous = current;
  }
  return previous[right.length]! <= maximum;
}
