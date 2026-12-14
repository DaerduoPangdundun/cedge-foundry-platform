import {candidates,type Design,type Point} from "./circuit";
type Route=ReturnType<typeof candidates>[number];
function delta(a:Point,b:Point):Point{return [a[0]-b[0],a[1]-b[1],a[2]-b[2]]}
function dot(a:Point,b:Point){return a[0]*b[0]+a[1]*b[1]+a[2]*b[2]}
function clamp(x:number){return Math.max(0,Math.min(1,x))}

// Minimize distance on the closed parameter square, including parallel segments.
export function segmentDistance(a:Point,b:Point,c:Point,d:Point){
 const u=delta(b,a),v=delta(d,c),w=delta(a,c);
 const A=dot(u,u),B=dot(u,v),C=dot(v,v),D=dot(u,w),E=dot(v,w);
 const det=A*C-B*B;
 function dist(s:number,t:number){
  return Math.hypot(w[0]+s*u[0]-t*v[0],w[1]+s*u[1]-t*v[1],w[2]+s*u[2]-t*v[2]);
 }
 if(!A)return dist(0,C?clamp(E/C):0);
 if(!C)return dist(clamp(-D/A),0);
 const edge=Math.min(dist(0,clamp(E/C)),dist(1,clamp((E+B)/C)),
  dist(clamp(-D/A),0),dist(clamp((B-D)/A),1));
 if(det<=0)return edge;
 const s=(B*E-C*D)/det,t=(A*E-B*D)/det;
 return s>=0&&s<=1&&t>=0&&t<=1?Math.min(edge,dist(s,t)):edge;
}
function separation(a:Route,b:Route){
 let gap=Infinity;
 for(let i=1;i<a.points.length;i++)for(let j=1;j<b.points.length;j++)
  gap=Math.min(gap,segmentDistance(a.points[i-1],a.points[i],b.points[j-1],b.points[j]));
 return gap;
}
export function inspect(d:Design){
 const routes=d.branches.map(b=>candidates(b).find(r=>r.mode===b.mode)!);
 let gap=Infinity,pair="";
 routes.forEach((r,i)=>{
  for(let j=0;j<i;j++){
   if(d.branches[i].phase===d.branches[j].phase)continue;
   const value=separation(r,routes[j]);
   if(value<gap){gap=value;pair=d.branches[j].from+" / "+d.branches[i].from}
  }
 });
 return {gap,pair,length:routes.reduce((s,r)=>s+r.length,0),
  hits:routes.reduce((s,r)=>s+(r.hits?.length??0),0),unknown:routes.filter(r=>!r.hits).length};
}
// Deterministic coordinate descent, no inference of electrical feasibility.
export function arrange(d:Design):Design{
 const pool=d.branches.map(b=>candidates(b).slice(1));
 const chosen=pool.map((r,i)=>r.find(v=>v.mode===d.branches[i].mode)??r[0]);
 for(let pass=0;pass<3;pass++){
  let changed=false;
  pool.forEach((rows,i)=>{
   function score(r:Route){
    let gap=Infinity,crossings=0;
    chosen.forEach((other,j)=>{
     if(d.branches[i].phase===d.branches[j].phase)return;
     const dist=separation(r,other);gap=Math.min(gap,dist);
     if(dist<1e-6)crossings++;
    });
    return [crossings+(r.hits?.length??0),-gap,r.points.length,r===chosen[i]?0:1];
   }
   const best=rows.map(r=>({r,key:score(r)})).sort((a,b)=>{
    for(let j=0;j<a.key.length;j++)if(a.key[j]!==b.key[j])return a.key[j]-b.key[j];
    return 0;
   })[0].r;
   if(chosen[i]!==best){changed=true;chosen[i]=best}
  });
  if(!changed)break;
 }
 return {...d,branches:d.branches.map((b,i)=>({...b,mode:chosen[i].mode}))};
}
