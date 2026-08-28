export function canonicalObjectSetDerivation(value) {
  if (!value || value.kind !== "link_targets") return null;
  const sourceObjectSetId = cleanText(value.sourceObjectSetId);
  const targetObjectTypeId = cleanText(value.targetObjectTypeId);
  const linkTypeIds = Array.isArray(value.linkTypeIds)
    ? Array.from(new Set(value.linkTypeIds.map(cleanText).filter(Boolean))).sort()
    : [];
  if (!sourceObjectSetId || !targetObjectTypeId || linkTypeIds.length === 0) return null;
  if (value.direction !== undefined && value.direction !== "outgoing") return null;
  return {
    kind: "link_targets",
    sourceObjectSetId,
    linkTypeIds,
    targetObjectTypeId,
    direction: "outgoing"
  };
}

export function objectSetDerivationMatches(left, right) {
  const canonicalLeft = canonicalObjectSetDerivation(left);
  const canonicalRight = canonicalObjectSetDerivation(right);
  return canonicalLeft !== null
    && canonicalRight !== null
    && JSON.stringify(canonicalLeft) === JSON.stringify(canonicalRight);
}

function cleanText(value) {
  return typeof value === "string" ? value.trim() : "";
}
