import {isCadWallEdgeRanges,isCadWallSourceSegment,type CadWallSourceSegmentEndpoints,type CadWallEdgeRange} from "#shared/agents";

type CadHatchReviewSource = {
  projectId: string;
  resourceId: string;
  fileId: string;
  sourceSha256: string;
};
const wallFocusHandle=/^[a-f0-9]{1,16}$/iu;
function wallFocusHandles(handles:readonly string[]):string[]|undefined {
  if(handles.length<1||handles.length>2||handles.some(handle=>!wallFocusHandle.test(handle)))return;
  const normalized=handles.map(handle=>handle.toUpperCase());
  if(new Set(normalized).size===normalized.length)return normalized;
}

function cadReviewHref(source: CadHatchReviewSource,kind:"hatch"|"wall") {
  const query = new URLSearchParams({
    section: 'cad',
    projectId: source.projectId,
    cadReview: kind,
    cadReviewProjectId: source.projectId,
    cadReviewResourceId: source.resourceId,
    cadReviewFileId: source.fileId,
    cadReviewSha256: source.sourceSha256,
  });
  return `/foundry/?${query}`;
}

function readCadReviewLink(search: string, projectId: string,kind:"hatch"|"wall"): CadHatchReviewSource | undefined {
  const query = new URLSearchParams(search);
  if (query.get('section') !== 'cad' || query.get('cadReview') !== kind || query.get('cadReviewProjectId') !== projectId) return;

  const resourceId = query.get('cadReviewResourceId');
  const fileId = query.get('cadReviewFileId');
  const sourceSha256 = query.get('cadReviewSha256');
  if (!resourceId || !fileId || !sourceSha256 || !/^[a-f0-9]{64}$/u.test(sourceSha256)) return;
  return {projectId, resourceId, fileId, sourceSha256};
}
export const cadHatchReviewHref=(source:CadHatchReviewSource)=>cadReviewHref(source,"hatch");
export const cadWallUnitReviewHref=(source:CadHatchReviewSource)=>`${cadReviewHref(source,"wall")}&cadReviewUnits=1`;
export function cadWallOpeningReviewHref(source:CadHatchReviewSource,openingHandle:string,wallHandles:readonly string[]){
  const href=cadWallReviewHref(source,wallHandles),walls=wallFocusHandles(wallHandles),opening=openingHandle.toUpperCase();
  return walls&&wallFocusHandle.test(opening)&&!walls.includes(opening)?`${href}&cadReviewOpeningHandle=${opening}`:href;
}
export function cadWallReviewHref(source:CadHatchReviewSource,handles:readonly string[]=[],edge?:CadWallSourceSegmentEndpoints,ranges?:readonly CadWallEdgeRange[]){
  const href=cadReviewHref(source,"wall"),focus=wallFocusHandles(handles);
  if(!focus)return href;
  const query=new URLSearchParams({cadReviewWallHandles:focus.join(',')});
  if(focus.length===1&&isCadWallSourceSegment(edge)){
    query.set('cadReviewWallEdge',JSON.stringify(edge));
    if(isCadWallEdgeRanges(ranges))query.set('cadReviewWallRanges',JSON.stringify(ranges));
  }
  return `${href}&${query}`;
}
export const readCadHatchReviewLink=(search:string,projectId:string)=>readCadReviewLink(search,projectId,"hatch");
export function readCadWallReviewLink(search:string,projectId:string){
  const source=readCadReviewLink(search,projectId,"wall");
  if(!source)return;
  const query=new URLSearchParams(search),values=query.getAll('cadReviewWallHandles');
  const handles=values.length===1?wallFocusHandles(values[0]!.split(',')):undefined;
  const candidates=query.getAll('cadReviewWallEdge');
  let edge:CadWallSourceSegmentEndpoints|undefined;
  if(handles?.length===1&&candidates.length===1&&candidates[0]!.length<=128){
    try{const value:unknown=JSON.parse(candidates[0]!);if(isCadWallSourceSegment(value))edge=value;}catch{/* Keep the entity link. */}
  }
  const segments=query.getAll('cadReviewWallRanges');
  let ranges:CadWallEdgeRange[]|undefined;
  if(edge&&segments.length===1&&segments[0]!.length<=512){
    try{const value:unknown=JSON.parse(segments[0]!);if(isCadWallEdgeRanges(value))ranges=value;}catch{/* Keep the edge link. */}
  }
  const unitReview=query.getAll('cadReviewUnits');
  const openingValues=query.getAll('cadReviewOpeningHandle'),opening=openingValues[0]?.toUpperCase();
  const openingHandle=handles&&!candidates.length&&!segments.length&&openingValues.length===1&&opening&&wallFocusHandle.test(opening)&&!handles.includes(opening)?opening:undefined;
  return {...source,handles,edge,ranges,openingHandle,...(!values.length&&unitReview.length===1&&unitReview[0]==='1'?{openUnits:true as const}:{})};
}
