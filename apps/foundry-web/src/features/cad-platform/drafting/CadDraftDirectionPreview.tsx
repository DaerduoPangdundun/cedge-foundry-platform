import {useId} from 'react';
import type {CadModelComponent} from '../modeling/cadModelingContracts';
import type {CadDraftDimensionAnchor} from './cadDraftDrivingDimensions';
import {cadDraftDirection} from './cadDraftDirection';
import {cadDraftPath} from './cadDraftGeometry';

/** A local preview only: all points come from the same world geometry used by Apply. */
export function CadDraftDirectionPreview({before,after,index,anchor,locale}:{before:CadModelComponent;after:CadModelComponent;index:number;anchor:CadDraftDimensionAnchor;locale:string}){
 const arrow=`cad-direction-${useId().replace(/[^a-zA-Z0-9_-]/g,'')}`,source=cadDraftDirection(before,index),candidate=cadDraftDirection(after,index),a=cadDraftPath(before),b=cadDraftPath(after);
 if(!source||!candidate||!a||!b)return null;
 const all=[...a.footprint,...b.footprint],xs=all.map(p=>p[0]),ys=all.map(p=>p[1]),minX=Math.min(...xs),minY=Math.min(...ys),width=Math.max(...xs)-minX,height=Math.max(...ys)-minY,scale=Math.min(226/Math.max(width,1e-9),100/Math.max(height,1e-9));
 const point=(p:readonly number[])=>[130+(p[0]!-minX-width/2)*scale,84-(p[1]!-minY-height/2)*scale],polygon=(points:readonly (readonly number[])[])=>points.map(p=>point(p).join(',')).join(' ');
 const fixed=anchor==='start'?source.start:anchor==='end'?source.end:[source.start[0]+(source.end[0]-source.start[0])/2,source.start[1]+(source.end[1]-source.start[1])/2],pivot=point(fixed),from=point(source.start),to=point(source.end),nextFrom=point(candidate.start),nextTo=point(candidate.end),zh=locale.startsWith('zh');
 const anchorName=zh?{start:'固定起点',end:'固定终点',center:'固定中点'}[anchor]:{start:'Fixed start',end:'Fixed end',center:'Fixed midpoint'}[anchor],number=(value:number)=>Number(value.toPrecision(8));
 const title=zh?`方向对齐预览（尚未应用）：${number(source.degrees)}° → ${number(candidate.degrees)}°`:`Direction preview (not applied): ${number(source.degrees)}° → ${number(candidate.degrees)}°`;
 return <svg className="cad-draft-direction-preview" viewBox="0 0 260 164" width="100%" style={{display:'block',height:'auto',margin:'6px 0'}} role="img" aria-label={title} data-direction-preview={candidate.degrees}>
  <title>{title}</title>
  <rect x=".5" y=".5" width="259" height="163" fill="#f6f8fa" stroke="#d4dce3"/>
  <defs><marker id={arrow} viewBox="0 0 6 6" refX="5" refY="3" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0 0 L6 3 L0 6 Z" fill="#2879bd"/></marker></defs>
  <line x1="8" y1="14" x2="28" y2="14" stroke="#7d8995" strokeDasharray="4 3"/><text x="34" y="18" fontSize="10" fill="#52606b">{zh?'当前位置':'Current'}</text>
  <line x1="132" y1="14" x2="152" y2="14" stroke="#2879bd" strokeWidth="2"/><text x="158" y="18" fontSize="10" fill="#2879bd">{zh?'旋转后':'Proposed'}</text>
  <polygon data-direction-before={JSON.stringify(a.footprint)} points={polygon(a.footprint)} fill="none" stroke="#7d8995" strokeDasharray="4 3"/>
  {a.openings?.map((opening,i)=><polygon key={i} points={polygon(opening.outline)} fill="none" stroke="#7d8995" strokeDasharray="3 2"/>)}
  <polygon data-direction-after={JSON.stringify(b.footprint)} points={polygon(b.footprint)} fill="#deebf5" fillOpacity=".6" stroke="#2879bd"/>
  {b.openings?.map((opening,i)=><polygon data-direction-opening={opening.kind} key={i} points={polygon(opening.outline)} fill="#f6f8fa" stroke="#2879bd" strokeDasharray="3 2"/>)}
  <line x1={from[0]} y1={from[1]} x2={to[0]} y2={to[1]} stroke="#7d8995" strokeDasharray="4 3"/>
  <line data-direction-axis x1={nextFrom[0]} y1={nextFrom[1]} x2={nextTo[0]} y2={nextTo[1]} stroke="#2879bd" strokeWidth="2" markerEnd={`url(#${arrow})`}/>
  <circle data-direction-fixed-point={JSON.stringify(fixed)} cx={pivot[0]} cy={pivot[1]} r="3.5" fill="#27856c" stroke="#fff"/>
  <text x="8" y="156" fontSize="10" fill="#30363d">{anchorName} · {number(source.degrees)}° → {number(candidate.degrees)}°</text>
 </svg>;
}
