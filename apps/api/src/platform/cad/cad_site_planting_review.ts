import {cadSitePlantingLayerTerms,foldCadSourceIdentifier,indexCadSourceTerms,readCadSourceIdentifierConcept} from "./cad_source_terms.js";
import {cadModelLayersOnPage,finiteModelPoint,type CadModelPoint,type CadModelGeometryRow,type CadModelGeometrySource} from "./cad_source_model_geometry.js";

const plantingLayers=indexCadSourceTerms(cadSitePlantingLayerTerms,foldCadSourceIdentifier);
function isPlantingLayer(name:string){
  return !name.includes("|")&&Boolean(readCadSourceIdentifierConcept(plantingLayers,foldCadSourceIdentifier(name)));
}

export function cadSitePlantingLayersOnPage(records:CadModelGeometryRow[],filters:Record<string,string|string[]>|undefined){
  return cadModelLayersOnPage(records,filters,["CIRCLE"],isPlantingLayer);
}

type Circle={entityId:string;handle:string;layer:string;centerRaw:CadModelPoint;radiusRaw:number};
type PlantingSymbol={layer:string;centerRaw:CadModelPoint;outerCircle:Circle;innerCircle:Circle;candidateKind:"concentric_planting_symbol"};
export async function reviewCadSitePlanting(layers:string[],sha:string,source:CadModelGeometrySource){
  if(!layers.length)return;
  const visible=await source.readVisibleLengths(name=>layers.includes(name)&&isPlantingLayer(name),["CIRCLE"]);
  if(!visible)return;
  const groups=new Map<string,Circle[]>();
  for(const {row,length,primitiveCount} of visible.entries){
    if(primitiveCount!=="1")continue;
    const circle=JSON.parse(row.geometryJson||"null");
    if(circle?.type!=="CIRCLE"||circle.extrusion!==undefined||!finiteModelPoint(circle.center)||
      typeof circle.radius!=="number"||!Number.isFinite(circle.radius)||circle.radius<=0||
      !Number.isFinite(2*Math.PI*circle.radius)||Math.abs(2*Math.PI*circle.radius-length)>length*1e-6)continue;
    const centerRaw=circle.center,radiusRaw=circle.radius;
    const key=JSON.stringify([row.ownerHandle,row.layer,centerRaw]);
    const members=groups.get(key)??[];
    members.push({entityId:row.entityId!,handle:row.handle!,layer:row.layer!,centerRaw,radiusRaw});
    groups.set(key,members);
  }
  const items:PlantingSymbol[]=[];
  const unresolved:Array<{reason:"single_circle"|"multiple_coincident_circles"|"similar_radii";circles:Circle[]}>=[];
  for(const members of groups.values()){
    if(members.length!==2){
      unresolved.push({reason:members.length===1?"single_circle":"multiple_coincident_circles",circles:members});
      continue;
    }
    const [outer,inner]=members[0]!.radiusRaw>=members[1]!.radiusRaw?[members[0]!,members[1]!]:[members[1]!,members[0]!];
    if(outer.radiusRaw<2*inner.radiusRaw){unresolved.push({reason:"similar_radii",circles:members});continue;}
    items.push({layer:outer.layer,centerRaw:outer.centerRaw,outerCircle:outer,innerCircle:inner,candidateKind:"concentric_planting_symbol"});
  }
  return {schemaVersion:"cad-site-planting-review.v1" as const,sourceSha256:sha,
    geometrySnapshotId:visible.geometrySnapshotId,visibilitySnapshotId:visible.visibilitySnapshotId,
    scope:"model_circles_on_selected_planting_layers" as const,selectedLayers:layers,items,
    plantingSymbolCandidates:items.length,unresolvedCircleGroups:unresolved.length,unresolved,
    speciesConfirmed:false as const,plantingInventoryComplete:false as const,
    quantityEligible:false as const,installationQuantity:null};
}
