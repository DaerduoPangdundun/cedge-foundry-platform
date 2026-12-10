import type {CadModelComponent} from '../modeling/cadModelingContracts';
import type {CadSketchPoint as Point} from '../modeling/cadSketchGeometry';
import {cadDraftPath} from './cadDraftGeometry';

export type CadDraftDuplicateOverlayProps={copies:readonly CadModelComponent[];screen:(point:Point)=>Point;zoom:number};
const finitePoint=(point:Point)=>point&&point.length===2&&Number.isFinite(point[0])&&Number.isFinite(point[1]);
/** Preview only. Accepted scene geometry and interaction stay owned by Canvas. */
export function CadDraftDuplicateOverlay({copies,screen,zoom}:CadDraftDuplicateOverlayProps){
 if(!copies.length||!Number.isFinite(zoom)||zoom<=0)return null;
 const project=(point:Point)=>screen([point[0],point[1]]);
 return <g data-testid="cad-draft-duplicate-preview" pointerEvents="none" fill="#ffe0b5" fillOpacity={.5} stroke="#d77a16" strokeWidth={2} strokeOpacity={.8} strokeLinejoin="round">
  {copies.map(copy=>{
   const path=cadDraftPath(copy);if(!path)return null;
   if([...path.outline,...path.footprint].some(point=>!finitePoint(point)))return null;
   if(path.circle){const center=project(path.circle.center),radius=path.circle.radius*zoom;if(!finitePoint(center)||!Number.isFinite(radius)||radius<=0)return null;
    return <g key={copy.id} data-duplicate-id={copy.id}><circle cx={center[0]} cy={center[1]} r={radius} vectorEffect="non-scaling-stroke"/></g>;
   }
   if(path.footprint.length<3)return null;
   const footprint=path.footprint.map(project),outline=copy.kind==='wall'?path.outline.map(project):[];
   if([...footprint,...outline].some(point=>!finitePoint(point)))return null;
   const polygon=(points:Point[])=>points.map(point=>`${point[0]},${point[1]}`).join(' ');
   return <g key={copy.id} data-duplicate-id={copy.id}>
    <polygon points={polygon(footprint)} vectorEffect="non-scaling-stroke"/>
    {copy.kind==='wall'?<polyline points={polygon(outline)} fill="none" strokeDasharray="5 3" vectorEffect="non-scaling-stroke"/>:null}
    {path.openings?.map(({kind,outline},index)=>{
     const points=outline.map(project);
     if(points.some(point=>!finitePoint(point)))return null;
     return <polygon key={index} data-opening-projection={kind} points={polygon(points)}
      fill={kind==="door"?"#fff8e6":"#e5f3fb"} stroke={kind==="door"?"#986522":"#386e91"}
      strokeWidth={1.4} strokeDasharray={kind==="door"?"4 2":undefined} vectorEffect="non-scaling-stroke"/>;
    })}
   </g>;
  })}
 </g>;
}
