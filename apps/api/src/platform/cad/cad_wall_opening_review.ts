import {prepareCadWallOpeningHinge,projectCadWallOpeningProximity,type AgentCadWallOpeningReview,type CadWallAnchorProximity} from '#shared/agents';

type Row=Readonly<Record<string,string>>;
export const CAD_WALL_OPENING_SAMPLE_LIMIT=32;
const wallLimit=512;
const handlePattern=/^[a-f0-9]{1,16}$/iu;

/** Rank source graphics within the sampled walls. Physical assignment is left for review. */
export function projectCadWallOpeningReview(input:{sourceSha256:string;wallRows:readonly Row[];
  openingRows:readonly Row[];openingSnapshotId:string;openingTotal:number}):AgentCadWallOpeningReview{
  const walls=input.wallRows.slice(0,wallLimit).flatMap(row=>{
    const review=JSON.parse(row.rawMeasurementJson??'null')?.wallReview;
    if(review?.sourceScope?.containerType!=='layout'||review.sourceScope.containerName!=='Model'||
      !/^cad-wall:[a-f0-9]{32}$/u.test(row.objectId??''))return [];
    const handles=[...new Set<string>([review.primaryHandle,review.secondaryHandle])];
    if(!handles.every(handle=>typeof handle==='string'&&handlePattern.test(handle)))return [];
    const project=projectCadWallOpeningProximity(review,input.sourceSha256);
    return project?[{id:row.objectId!,review,handles,project}]:[];
  });
  const pairs=[];
  for(const row of input.openingRows){
    const native=JSON.parse(row.sourceInstanceReviewJson??'null')?.originalNativeRow;
    if(native?.containerName!=='Model'||
      typeof native.handle!=='string'||!handlePattern.test(native.handle)||!/^cad-opening:[a-f0-9]{32}$/u.test(row.objectId??''))continue;
    const hinge=prepareCadWallOpeningHinge(input.sourceSha256,native);
    if(!hinge)continue;
    let best:typeof walls[number]|undefined,proximity:CadWallAnchorProximity|undefined;
    for(const wall of walls){
      const measured=hinge.matchesWall(wall.review)?wall.project(hinge.point):undefined;
      if(measured&&(!proximity||measured.distance.raw<proximity.distance.raw)){best=wall;proximity=measured;}
    }
    if(best&&proximity){
      const {distance,...projection}=proximity;
      pairs.push({openingHandle:native.handle as string,openingId:row.objectId!,wallId:best.id,
        wallHandles:best.handles,distanceRaw:distance.raw,distanceMeters:distance.meters??null,projection});
    }
    if(pairs.length===8)break;
  }
  return {openingSnapshotId:input.openingSnapshotId,openingTotal:input.openingTotal,openingRowsSampled:input.openingRows.length,
    scannedWallCandidates:walls.length,totalWallCandidates:input.wallRows.length,pairs,geometryOnly:true as const};
}
