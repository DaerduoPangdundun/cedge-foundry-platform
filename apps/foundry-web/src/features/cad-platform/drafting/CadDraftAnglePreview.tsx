import type {CadModelComponent} from '../modeling/cadModelingContracts';
import {cadDraftPath} from './cadDraftGeometry';
import {cadDraftDrivingAngles,type CadDraftAngleAnchor} from './cadDraftDrivingAngles';
export function CadDraftAnglePreview({before,after,index,anchor,locale}:{before:CadModelComponent;after:CadModelComponent|null;index:number;anchor:CadDraftAngleAnchor;locale:string}){
 const source=cadDraftPath(before)?.outline,candidate=after?cadDraftPath(after)?.outline:source,measured=cadDraftDrivingAngles(after??before)[index];if(!source||!candidate||!measured)return null;
 const all=[...source,...candidate],xs=all.map(p=>p[0]),ys=all.map(p=>p[1]),minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys),maxY=Math.max(...ys),scale=Math.min(184/Math.max(maxX-minX,1e-9),108/Math.max(maxY-minY,1e-9));
 const point=(p:readonly number[])=>[110+(p[0]!-minX-(maxX-minX)/2)*scale,72-(p[1]!-minY-(maxY-minY)/2)*scale],polygon=(points:readonly (readonly number[])[])=>points.map(p=>point(p).join(',')).join(' '),count=candidate.length,previous=(index+count-1)%count,next=(index+1)%count,corner=point(candidate[index]!),a=point(candidate[previous]!),b=point(candidate[next]!);
 const la=Math.hypot(a[0]!-corner[0]!,a[1]!-corner[1]!),lb=Math.hypot(b[0]!-corner[0]!,b[1]!-corner[1]!),radius=Math.min(14,la/3,lb/3),start=[corner[0]!+(a[0]!-corner[0]!)/la*radius,corner[1]!+(a[1]!-corner[1]!)/la*radius],end=[corner[0]!+(b[0]!-corner[0]!)/lb*radius,corner[1]!+(b[1]!-corner[1]!)/lb*radius],label=`${locale.startsWith('zh')?'拐点':'Corner'} ${index+1}: ${Number(measured.degrees.toPrecision(8))}°`;
 return <svg className="cad-draft-angle-preview" viewBox="0 0 220 144" role="img" aria-label={label} data-angle-preview={measured.degrees}>
  <polygon points={polygon(source)} fill="none" stroke="#8a969f" strokeDasharray="4 3"/>
  <polygon points={polygon(candidate)} fill="#deebf5" fillOpacity=".5" stroke="#2879bd"/>
  <line x1={corner[0]} y1={corner[1]} x2={anchor==='previous'?a[0]:b[0]} y2={anchor==='previous'?a[1]:b[1]} stroke="#27856c" strokeWidth="2.5"/>
  {radius>.1?<path data-angle-arc d={`M ${start.join(' ')} A ${radius} ${radius} 0 ${measured.degrees>180?1:0} ${measured.orientation>0?0:1} ${end.join(' ')}`} fill="none" stroke="#b06622"/>:null}
  {[previous,index,next].map(i=>{const p=point(candidate[i]!);return <g key={i}><circle cx={p[0]} cy={p[1]} r={i===index?3.5:2.5} fill={i===index?'#b06622':'#2879bd'}/><text x={p[0]!+5} y={p[1]!-5} fontSize="10" fill="#30363d">{i+1}</text></g>;})}
  <text x="6" y="140" fontSize="10" fill="#30363d">{label}</text>
 </svg>;
}
