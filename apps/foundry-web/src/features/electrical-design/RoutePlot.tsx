import type {Branch, Hit, Point} from "./circuit";

export const colors={A:"var(--ed-a, #1469ac)",B:"var(--ed-b, #00816b)",C:"var(--ed-c, #bf5919)"};
export type DrawRoute = {
  phase:Branch["phase"]; points:Point[]; edges?:[Point,Point][]; hits?:Hit[];
  label?:string; side?:"from"|"to"; intent?:boolean;
};
export function RoutePlot({paths,index,view,select}:{paths:DrawRoute[];index:number;view:number;select:(i:number)=>void}){
 const project=([x,y,z]:Point)=>[[.866*(x-y),.5*(x+y)-z],[x,-z],[x,-y],[y,-z]][view];
 const cloud=paths.flatMap(p=>[...p.points,...(p.edges??[]).flat()]).map(project);
 const min=[Infinity,Infinity],max=[-Infinity,-Infinity];
 for(const p of cloud)for(let j=0;j<2;j++){min[j]=Math.min(min[j],p[j]);max[j]=Math.max(max[j],p[j])}
 const scale=Math.min(640/Math.max(1,max[0]-min[0]),330/Math.max(1,max[1]-min[1]));
 const xy=(p:Point)=>project(p).map((v,i)=>(i?200:360)+scale*(v-(min[i]+max[i])/2));
 return <svg viewBox="0 0 720 400" role="img" aria-label="XYZ / mm">
 {paths.map((b,i)=><path key={i} stroke="#98acba" fill="none" opacity={i===index?1:.4} d={b.edges?.map(([a,z])=>"M"+xy(a)+"L"+xy(z)).join("")}/>)}
 {paths.map((p,i)=>{
  const color=colors[p.phase],a=xy(p.points[0]),z=xy(p.points[p.points.length-1]);
  return <g key={i} opacity={i===index?1:.6} onClick={()=>select(i)} style={{cursor:"pointer"}}>
   <title>{p.label??p.phase}</title>
   {p.side&&<circle cx={a[0]} cy={a[1]} r="12" fill="transparent" stroke={i===index?color:"none"} strokeWidth="2"/>}
   <polyline strokeDasharray={p.intent?"6 5":undefined} fill="none" stroke={color} strokeWidth={i===index?5:3} points={p.points.map(xy).join(" ")}/>
   {p.side!=="to"&&<circle cx={a[0]} cy={a[1]} r="6" fill={color}/>}
   {p.side!=="from"&&<rect x={z[0]-5} y={z[1]-5} width="10" height="10" fill={color}/>}
   <text x={a[0]+11} y={a[1]-10} fill={color} fontWeight="bold">{p.phase}</text>
   {p.hits?.map((h,j)=><circle key={j} cx={xy(h[2])[0]} cy={xy(h[2])[1]} r="7" stroke="#d12a20" strokeWidth="3" fill="white"/>)}
  </g>
 })}
 </svg>
}
