const TRANSIENT_OBJECT_SET_METADATA_KEYS = new Set([
  "objectSetTotal",
  "objectSetTotalMode",
  "membershipVersion",
  "objectSetSavedAt"
]);

export function stableWorkshopSavedObjectSetBinding(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return Object.fromEntries(Object.entries(value)
    .filter(([key]) => !TRANSIENT_OBJECT_SET_METADATA_KEYS.has(key))
    .sort(([left], [right]) => left.localeCompare(right)));
}

export function workshopSavedObjectSetBindingMatches(existing, desired) {
  const stableExisting = stableWorkshopSavedObjectSetBinding(existing);
  const stableDesired = stableWorkshopSavedObjectSetBinding(desired);
  return stableExisting !== null
    && stableDesired !== null
    && JSON.stringify(stableExisting) === JSON.stringify(stableDesired);
}
