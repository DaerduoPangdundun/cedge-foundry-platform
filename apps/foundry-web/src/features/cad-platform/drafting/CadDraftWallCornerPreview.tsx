import type {CadWall} from '../modeling/cadModelingContracts';
import {cadDraftPath} from './cadDraftGeometry';
import {cadDraftWallCornerCopy,type cadDraftWallCorner,type CadWallCornerEndpoint} from './cadDraftWallCorner';
export function CadDraftWallCornerPreview({walls,plan,endpoints,locale}:{walls:readonly[CadWall,CadWall];plan?:ReturnType<typeof cadDraftWallCorner>;endpoints:readonly[CadWallCornerEndpoint,CadWallCornerEndpoint];locale:string}){
 const source=walls.map(wall=>cadDraftPath(wall)?.outline),after=plan?.candidates.map(wall=>cadDraftPath(wall)!.outline);if(source.some(points=>!points||points.length!==2))return null;
 const all=[...source.flat(),...(after?.flat()??[])].filter(p=>!!p),xs=all.map(p=>p![0]),ys=all.map(p=>p![1]),minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys),maxY=Math.max(...ys),scale=Math.min(176/Math.max(maxX-minX,1e-9),96/Math.max(maxY-minY,1e-9)),point=(p:readonly number[])=>[110+(p[0]!-minX-(maxX-minX)/2)*scale,68-(p[1]!-minY-(maxY-minY)/2)*scale],copy=cadDraftWallCornerCopy(locale);
 const selected=source.map((points,i)=>point(points![endpoints[i]==='start'?0:1]!)),labelY=[selected[0]![1]!+12,selected[1]![1]!-6];
 if(Math.abs(labelY[0]!-labelY[1]!)<16&&Math.abs(selected[0]![0]!-selected[1]![0]!)<80)labelY[1]=labelY[0]!>72?labelY[0]!-16:labelY[0]!+16;
 return <svg className="cad-draft-wall-corner-preview" viewBox="0 0 220 144" role="img" aria-label={copy.title}>
  {source.map((points,i)=>{const a=point(points![0]!),b=point(points![1]!);return <g key={i}><line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke="#8a969f" strokeDasharray="4 3"/>{points!.map((p,j)=>{const q=point(p),right=q[0]!>170,chosen=j===(endpoints[i]==='start'?0:1);return <g key={j}><circle cx={q[0]} cy={q[1]} r={chosen?3:2} fill="#a47a3d"/>{chosen?<text data-wall-corner-endpoint-label={i} x={q[0]!+(right?-4:4)} y={labelY[i]} textAnchor={right?'end':'start'} fontSize="10" fill={i===0?'#2879bd':'#27856c'}>{i+1} · {j===0?copy.start:copy.end}</text>:null}</g>;})}</g>;})}
  {after?.map((points,i)=>{const a=point(points[0]!),b=point(points[1]!);return <line key={i} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke={i===0?'#2879bd':'#27856c'} strokeWidth="2"/>;})}
  {plan?<><circle data-wall-corner-joint cx={point(plan.joint)[0]} cy={point(plan.joint)[1]} r="4" fill="#b06622"/><text x="4" y="140" fontSize="10" fill="#30363d">{copy[plan.kind]}</text></>:null}
 </svg>;
}
