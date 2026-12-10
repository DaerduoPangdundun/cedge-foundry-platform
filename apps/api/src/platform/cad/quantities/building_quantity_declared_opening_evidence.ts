import {projectBuildingOpening} from './building_quantity_openings.js';
import {projectCadWallOpeningProximity,readCadWallOpeningAnchor,type CadWallOpeningSpanProjection} from '#shared/agents';

type WallDistance={raw:number;meters?:number};

export type DeclaredOpeningEvidence =
  | {status:'matched_candidate';openingId:string;sourceEntityId:string;sourceSnapshotId:string;layout:string;
    hingeToWallSpan?:WallDistance;projection?:CadWallOpeningSpanProjection}
  | {status:'not_in_layout_candidates'|'ambiguous_candidate'|'incomplete_lookup';layout:string};

/** Verify a symbol reference in the selected layout. Dimensions and wall assignment remain declared. */
export async function readDeclaredOpeningEvidence(input:{
  handles:readonly string[];layout:string;sourceSha256:string;wallReview?:Record<string,unknown>;
  read:(handles:string[],layout:string)=>Promise<{rows:Record<string,string>[];snapshotId:string;complete:boolean}>;
}):Promise<Map<string,DeclaredOpeningEvidence>> {
  const evidence=new Map<string,DeclaredOpeningEvidence>();
  const projectAnchor=projectCadWallOpeningProximity(input.wallReview,input.sourceSha256);
  for(let i=0;i<input.handles.length;i+=20){
    const handles=input.handles.slice(i,i+20);
    const {rows,snapshotId,complete}=await input.read(handles,input.layout);
    const byHandle=new Map<string,Array<ReturnType<typeof projectBuildingOpening>>>();
    for(const row of rows){
      if(row.containerName!==input.layout||!row.handle||!handles.includes(row.handle))
        throw Error('Native opening lookup returned a different source scope');
      const candidate=projectBuildingOpening(row,input.sourceSha256,snapshotId);
      const group=byHandle.get(row.handle)??[];
      group.push(candidate);
      byHandle.set(row.handle,group);
    }
    for(const handle of handles){
      const candidates=byHandle.get(handle)??[],layout=input.layout;
      if(!complete)evidence.set(handle,{status:'incomplete_lookup',layout});
      else if(candidates.length===0)evidence.set(handle,{status:'not_in_layout_candidates',layout});
      else if(candidates.length>1)evidence.set(handle,{status:'ambiguous_candidate',layout});
      else {
        const candidate=candidates[0]!;
        const row=candidate.sourceInstanceReview.originalNativeRow;
        const anchor=projectAnchor&&readCadWallOpeningAnchor(input.wallReview,input.sourceSha256,row);
        const proximity=anchor?.basis==='hinge'?projectAnchor?.(anchor.point):undefined;
        evidence.set(handle,{status:'matched_candidate',openingId:candidate.objectId,
          sourceEntityId:row.entityId!,sourceSnapshotId:snapshotId,layout,
          ...(proximity?{hingeToWallSpan:proximity.distance,
            projection:{position:proximity.position,offset:proximity.offset,beyondEnd:proximity.beyondEnd}}:{})});
      }
    }
  }
  return evidence;
}
