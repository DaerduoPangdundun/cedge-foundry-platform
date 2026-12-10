import type {PlatformObjectFilterExpression} from "#shared/objects";
import {spatialBounds} from "#shared/spatial";
import {mapDenied} from "./map_definition.js";
import type {ResolvedMapLayer} from "./map_source_authority.js";
export function geometryBinding(layer:ResolvedMapLayer,requested?:string){
 const bindings=[...(layer.points??[]),...(layer.shapes??[])],id=requested??layer.plan.geometryBindingId;
 if(layer.plan.geometryBindingId&&id!==layer.plan.geometryBindingId)return mapDenied("Map geometry is fixed by its saved layer.",403);
 const selected=id?bindings.find(binding=>binding.bindingId===id):bindings.length===1?bindings[0]:undefined;
 if(!selected)return mapDenied("Select one current published Map geometry binding.",422);
 if(selected.spatialReference?.srid!==4326)return mapDenied("This Map geometry requires its native CRS transformation owner.",422);
 return selected;
}
export function layerFilter(layer:ResolvedMapLayer,geometry:ReturnType<typeof geometryBinding>,bounds?:import("#shared/spatial").SpatialBounds):PlatformObjectFilterExpression|undefined{
 const clauses:PlatformObjectFilterExpression[]=[];
 if(layer.plan.filterExpression)clauses.push(layer.plan.filterExpression);
 if(layer.plan.includedObjectIds)clauses.push({kind:"object_ids",objectIds:layer.plan.includedObjectIds});
 if(layer.plan.excludedObjectIds?.length)clauses.push({kind:"not",clause:{kind:"object_ids",objectIds:layer.plan.excludedObjectIds}});
 if(bounds){if(geometry.searchable!==true)return mapDenied("Spatial filtering requires an explicitly published Searchable geometry binding.",422);const value=spatialBounds(bounds.west,bounds.south,bounds.east,bounds.north);if(!value||value.west>value.east)return mapDenied("Map bounding box requires explicit ordered WGS84 longitude/latitude coordinates.",400);
  if("propertyId" in geometry)clauses.push({kind:"spatial_shape",propertyId:geometry.propertyId,operator:"intersects_geometry",geometry:{type:"Polygon",coordinates:[[[value.west,value.south],[value.east,value.south],[value.east,value.north],[value.west,value.north],[value.west,value.south]]]}});
  else clauses.push({kind:"spatial_point",longitudePropertyId:geometry.longitudePropertyId,latitudePropertyId:geometry.latitudePropertyId,operator:"within_bounds",bounds:value});
 }
 return clauses.length>1?{kind:"group",operator:"and",clauses}:clauses[0];
}
