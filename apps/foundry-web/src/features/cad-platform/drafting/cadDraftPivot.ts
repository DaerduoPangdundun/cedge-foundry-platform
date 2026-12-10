import type {CadModelComponent} from '../modeling/cadModelingContracts';
import {cadValidTransform} from '../modeling/cadObjectTransform';
import {cadSketchValidation,type CadSketchPoint as Point} from '../modeling/cadSketchGeometry';
import {cadDraftPath,cadDraftValidate} from './cadDraftGeometry';
import {cadDraftTransformPivot} from './cadDraftTransform';

export type CadDraftPivotMode='geometry'|'bounds'|'active'|'cursor';
export type CadDraftPivotInput={mode:CadDraftPivotMode;components:readonly CadModelComponent[];vertexIndices?:readonly number[];activeIndex?:number;activeEdgeIndex?:number;activeId?:string;cursor?:Point};
export type CadDraftSelectionPivotInput=Omit<CadDraftPivotInput,'mode'|'cursor'>;
export class CadDraftPivotError extends Error{constructor(readonly reason:'unsupported'|'vertices'|'bounds'){super(reason);}}
function point(value:Point|undefined):Point{
 if(!value||value.length!==2||!Number.isFinite(value[0])||!Number.isFinite(value[1])||Math.abs(value[0])>100000||Math.abs(value[1])>100000)throw new CadDraftPivotError('bounds');
 return [...value];
}
function bounds(points:readonly Point[]):Point{
 if(!points.length)throw new CadDraftPivotError('unsupported');
 let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
 for(const p of points){minX=Math.min(minX,p[0]);minY=Math.min(minY,p[1]);maxX=Math.max(maxX,p[0]);maxY=Math.max(maxY,p[1]);}
 return [minX/2+maxX/2,minY/2+maxY/2];
}
/** Geometry mode retains the existing per-object geometry-box-centre mean. It
 * is a drawing aid, not a custom object origin or a solid centre of mass. */
export function cadDraftResolvePivot(input:CadDraftPivotInput):Point{
 const {mode,components,vertexIndices}=input;
 for(const component of components)if(!component||typeof component.id!=='string'||!component.id)throw new CadDraftPivotError('unsupported');
 if(new Set(components.map(component=>component.id)).size!==components.length)throw new CadDraftPivotError('unsupported');
 const paths=components.map(component=>{
  if(component.transform&&!cadValidTransform(component.transform))throw new CadDraftPivotError('bounds');
  if(component.kind!=='primitive'&&(!Number.isFinite(component.base)||Math.abs(component.base)>100000||!Number.isFinite(component.height)||component.height<.001||component.height>100000))throw new CadDraftPivotError('bounds');
  const path=cadDraftPath(component);if(!path)throw new CadDraftPivotError('unsupported');
  const invalid=cadDraftValidate(component);if(invalid)throw new CadDraftPivotError(invalid==='bounds'?'bounds':invalid==='vertices'?'vertices':'unsupported');
  for(const p of [...path.outline,...path.footprint])point(p);
  if(!path.circle){const worldInvalid=cadSketchValidation(path.outline,path.closed);if(worldInvalid)throw new CadDraftPivotError(worldInvalid==='bounds'?'bounds':worldInvalid==='vertices'?'vertices':'unsupported');}
  return path;
 });
 if(input.activeIndex!==undefined&&(!Number.isInteger(input.activeIndex)||!vertexIndices?.includes(input.activeIndex)))throw new CadDraftPivotError('vertices');
 if(input.activeEdgeIndex!==undefined){const index=input.activeEdgeIndex,count=paths[0]?.outline.length??0;if(components.length!==1||components[0]?.kind!=='profile_extrusion'||!Number.isInteger(index)||index<0||index>=count||!vertexIndices?.includes(index)||!vertexIndices.includes((index+1)%count))throw new CadDraftPivotError('vertices');}
 if(mode==='cursor'&&(!vertexIndices||!vertexIndices.length))return point(input.cursor);
 let vertices:Point[]|undefined;
 if(vertexIndices!==undefined){
  if(components.length!==1||components[0]?.kind!=='profile_extrusion')throw new CadDraftPivotError('unsupported');
  if(!vertexIndices.length||new Set(vertexIndices).size!==vertexIndices.length)throw new CadDraftPivotError('vertices');
  for(const index of vertexIndices)if(!Number.isInteger(index)||index<0||index>=paths[0]!.outline.length)throw new CadDraftPivotError('vertices');
  vertices=vertexIndices.map(index=>paths[0]!.outline[index]!);
 }
 if(mode==='cursor')return point(input.cursor);
 if(!paths.length)throw new CadDraftPivotError('unsupported');
 if(mode==='active'){
  if(vertices&&input.activeEdgeIndex!==undefined){const path=paths[0]!,a=path.outline[input.activeEdgeIndex]!,b=path.outline[(input.activeEdgeIndex+1)%path.outline.length]!;return point([a[0]/2+b[0]/2,a[1]/2+b[1]/2]);}
  if(vertices){if(input.activeIndex===undefined||!Number.isInteger(input.activeIndex)||!vertexIndices!.includes(input.activeIndex))throw new CadDraftPivotError('vertices');return point(paths[0]!.outline[input.activeIndex]);}
  const active=paths.find(path=>path.component.id===input.activeId);if(!active)throw new CadDraftPivotError('unsupported');return point(cadDraftTransformPivot(active));
 }
 if(mode==='bounds')return point(bounds(vertices??paths.flatMap(path=>path.footprint.length?path.footprint:path.outline)));
 if(mode!=='geometry')throw new CadDraftPivotError('unsupported');
 const origins=vertices??paths.map(cadDraftTransformPivot);
 return point(origins.reduce<Point>((sum,p)=>[sum[0]+p[0]/origins.length,sum[1]+p[1]/origins.length],[0,0]));
}
export function cadDraftSelectionCentre(input:CadDraftSelectionPivotInput):Point{return cadDraftResolvePivot({...input,mode:'geometry'});}
export function cadDraftActivePoint(input:CadDraftSelectionPivotInput):Point{return cadDraftResolvePivot({...input,mode:'active'});}
