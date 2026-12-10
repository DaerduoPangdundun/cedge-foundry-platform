/** Existing public selectors which really exist in each selected native source.
 * This is a filter contract, not permission to publish additional native columns. */
const sourceFields:Readonly<Record<string,ReadonlySet<string>>>=Object.freeze({
  spec_segments:new Set(["drawingId","sourceFrameId","targetEntityId"]),
  spaces:new Set(["drawingId","entityType","containerType","containerName","layer","unitSource","sourceFrameId","spaceId"]),
  walls:new Set(["drawingId","layer","centerX","centerY"]),
  // INSERT selection is applied to entities before the verified INSERT join.
  inserts:new Set(["entityType","containerType","containerName","layer","handle"]),
  openings:new Set(["containerName","layer","handle"]),
  electrical_routes:new Set(["layer"]),
  plumbing_routes:new Set(["layer"]),
  structural_routes:new Set(["layer"]),
  wall_routes:new Set(["layer"]),
  source_frames:new Set(["drawingId","layoutName","status"]),
  annotation_specs:new Set(["drawingId","layer","containerName"]),
  spec_networks:new Set(["drawingId","containerName","layer","entityCount"]),
  quantity_primitives:new Set(["quantityId","drawingId","entityId","sourceInstanceEntityId","handle","containerType","containerName","layer",
    "entityType","definitionName","quantityScope","quantityKind","sourceValue","sourceUnitCode","normalizedValue","normalizedUnit","calculation","geometrySource","methodVersion","evidenceJson"])
});
export function buildingQuantityFilterFields(source:unknown):ReadonlySet<string>|undefined {
  if(source==="slab_volumes"||source==="strip_footing_volumes"||source==="raft_foundation_volumes")return sourceFields.spaces;
  return typeof source==="string"&&Object.hasOwn(sourceFields,source)?sourceFields[source]:undefined;
}
export function validateBuildingQuantityFilters(source:unknown,filters:Record<string,string|string[]>){
  if(filters.targetEntityId!==undefined&&(source!=="spec_segments"||typeof filters.targetEntityId!=="string"
    ||!/^cad-entity:[a-f0-9]{32}$/u.test(filters.targetEntityId)))throw Error("Invalid building quantity target selection");
  if(filters.spaceId!==undefined&&(source!=="spaces"||typeof filters.spaceId!=="string"
    ||!/^cad-space:[a-f0-9]{32}$/u.test(filters.spaceId)))throw Error("Invalid exact building area selection");
  const allowed=buildingQuantityFilterFields(source),entries=Object.entries(filters);
  if(!allowed||entries.length>16||entries.some(([key,value])=>!allowed.has(key)
    ||(Array.isArray(value)?value.length>20||value.some(item=>typeof item!=="string"||item.length>256):typeof value!=="string"||value.length>256)))
    throw Error("Unsupported native building quantity source filter");
}
