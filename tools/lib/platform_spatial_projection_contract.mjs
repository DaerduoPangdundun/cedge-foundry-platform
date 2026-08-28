export function canonicalSpatialProjection(value) {
  if (!value || !Array.isArray(value.pointBindings)) return null;
  const pointBindings = value.pointBindings.map((binding) => ({
    bindingId: text(binding?.bindingId),
    longitudePropertyId: text(binding?.longitudePropertyId),
    latitudePropertyId: text(binding?.latitudePropertyId),
    spatialReference: {
      srid: Number(binding?.spatialReference?.srid ?? 4326),
      axisOrder: text(binding?.spatialReference?.axisOrder) || "longitude_latitude"
    }
  })).sort((left, right) => left.bindingId.localeCompare(right.bindingId));
  if (pointBindings.some((binding) =>
    !binding.bindingId || !binding.longitudePropertyId || !binding.latitudePropertyId
    || binding.spatialReference.srid !== 4326
    || binding.spatialReference.axisOrder !== "longitude_latitude")) return null;
  return { pointBindings };
}

export function spatialProjectionMatches(left, right) {
  const canonicalLeft = canonicalSpatialProjection(left);
  const canonicalRight = canonicalSpatialProjection(right);
  return canonicalLeft !== null
    && canonicalRight !== null
    && JSON.stringify(canonicalLeft) === JSON.stringify(canonicalRight);
}

function text(value) {
  return typeof value === "string" ? value.trim() : "";
}
