export function compareSchemaBaselineVersions(left, right) {
  const leftPrefix = /^\d+/u.exec(left)?.[0];
  const rightPrefix = /^\d+/u.exec(right)?.[0];
  if (leftPrefix && rightPrefix) {
    const leftNumber = BigInt(leftPrefix);
    const rightNumber = BigInt(rightPrefix);
    if (leftNumber !== rightNumber) return leftNumber < rightNumber ? -1 : 1;
    // Use code units for same-number prerequisites, including differently padded prefixes.
    const leftSuffix = left.slice(leftPrefix.length);
    const rightSuffix = right.slice(rightPrefix.length);
    if (leftSuffix !== rightSuffix) return leftSuffix < rightSuffix ? -1 : 1;
  }
  if (left === right) return 0;
  return left < right ? -1 : 1;
}
