export function marketplaceVersionSatisfiesRange(
  version: string,
  range: string
): boolean {
  const exact = parseVersion(version);
  const normalizedRange = range.trim();
  if (!exact) return false;
  if (!normalizedRange.startsWith("^")) {
    const required = parseVersion(normalizedRange);
    return Boolean(required && compareVersions(exact, required) === 0);
  }
  const minimum = parseVersion(normalizedRange.slice(1));
  if (!minimum || compareVersions(exact, minimum) < 0) return false;
  if (minimum[0] > 0) return exact[0] === minimum[0];
  if (minimum[1] > 0) return exact[0] === 0 && exact[1] === minimum[1];
  return exact[0] === 0 && exact[1] === 0 && exact[2] === minimum[2];
}

export function marketplaceVersionRangeIsValid(range: string): boolean {
  const normalized = range.trim();
  return Boolean(parseVersion(normalized.startsWith("^") ? normalized.slice(1) : normalized));
}

export function marketplaceVersionIsValid(version: string): boolean {
  return Boolean(parseVersion(version));
}

type ParsedVersion = [number, number, number];

function parseVersion(value: string): ParsedVersion | null {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/.exec(value.trim());
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function compareVersions(left: ParsedVersion, right: ParsedVersion): number {
  for (let index = 0; index < left.length; index += 1) {
    if (left[index] !== right[index]) return left[index]! - right[index]!;
  }
  return 0;
}
