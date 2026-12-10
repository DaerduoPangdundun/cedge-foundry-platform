import {cadHvacFittingCircuit} from "./cad_hvac_fitting_circuit.js";
import {bendTouchesSpan,touchesSpan,type BranchRoute} from "./cad_hvac_branch_topology.js";
import {pipeDistance,type PipePoint} from "./cad_hvac_pipe_geometry.js";
import type {CadHvacTerminalJunction} from "./cad_hvac_terminal_junctions.js";
import type {CadHvacTerminalPose,TerminalRouteFrame} from "./cad_hvac_terminal_route_alignment.js";
import type {CadHvacTakeoff} from "./cad_hvac_takeoff.js";

type Line=BranchRoute["line"];
type Tee=Extract<CadHvacTerminalJunction,{kind:"tee"}>;
type CircuitInput=Parameters<typeof cadHvacFittingCircuit>[2];
type Input=Omit<CircuitInput,"units">&{frames:TerminalRouteFrame[];units:NonNullable<CadHvacTakeoff["terminalContacts"]>["rows"];
  edges:{frame:string;from:string;to:string;outlet:1|2}[];marks:{center:PipePoint;radius:number;handle:string;owner?:string}[];
  poses:Map<string,CadHvacTerminalPose>;scale:number};
const rounded=(v:number)=>Number(v.toFixed(9));

function clearance([a,b]:Line,p:PipePoint){
  const dx=b[0]-a[0],dy=b[1]-a[1],s=Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/(dx*dx+dy*dy)));
  return Math.hypot(a[0]+s*dx-p[0],a[1]+s*dy-p[1]);
}
function crossesCasing(pose:CadHvacTerminalPose,line:Line,tol:number){
  const project=(p:PipePoint):PipePoint=>[p[0],p[1],line[0][2]];
  const o=project(pose.origin),x=project(pose.xCorner),y=project(pose.yCorner);
  const far:PipePoint=[x[0]+y[0]-o[0],x[1]+y[1]-o[1],line[0][2]];
  const corners=[o,x,far,y];
  const inside=(p:PipePoint)=>[x,y].every(c=>{
    const dx=c[0]-o[0],dy=c[1]-o[1],len=Math.hypot(dx,dy),v=(p[0]-o[0])*dx+(p[1]-o[1])*dy;
    return v>=-tol*len&&v<=len*len+tol*len;
  });
  return line.some(inside)||corners.some((c,i)=>touchesSpan(line,[c,corners[(i+1)%4]!],tol));
}

function freeExtension(j:Tee,frame:TerminalRouteFrame,input:Input){
  const tol=.00002/input.scale,tail=frame.routes.get(j.tailRoute),stem=frame.routes.get(j.stemRoute);
  const end=frame.runs.find(r=>r.from===j.from&&r.port===j.outlet)?.spans.at(-1);
  const unit=input.units.find(u=>u.equipment===j.equipment),contact=unit?.contact;
  if(!tail||!stem||end?.route!==j.stemRoute||!contact||!j.tailRoutes.includes(contact.route)||unit?.frame!==frame.frame)return;
  const direction=end.toMeters>end.fromMeters?1:0,tip=stem.line[direction],whole=pipeDistance(...stem.line);
  const ratio=end.toMeters/(input.scale*whole);
  if(!(ratio>0&&ratio<1))return;
  const at=stem.line[0].map((v,i)=>v+ratio*(stem.line[1][i]!-v)) as PipePoint;
  const extension:Line=[at,tip],remaining=pipeDistance(at,tip);
  if(remaining<=tol||Math.abs(remaining*input.scale*1000-j.excessMm)>.02||
     tail.line.filter(p=>pipeDistance(p,at)<=tol).length!==1||touchesSpan(tail.line,[tip,tip],tol))return;
  if(input.marks.some(m=>m.owner===frame.owner&&bendTouchesSpan(m,extension,tol))||
     [...frame.fittings.values()].some(f=>touchesSpan([f.ports[0],f.ports[1]],extension,tol)||touchesSpan([f.mateStart,f.ports[2]],extension,tol)))return;
  for(const u of input.units.filter(u=>u.frame===frame.frame)){
    const pose=input.poses.get(u.equipment);
    if(!pose||pose.frame!==frame.frame||pose.owner!==frame.owner||crossesCasing(pose,extension,tol))return;
  }
  let nearestRoute:string|undefined,distance=Infinity;
  for(const r of frame.routes.values()){
    if(r===stem||r===tail||r.line.every(p=>Math.abs(p[2]-at[2])>tol))continue;
    if(touchesSpan(r.line,extension,tol))return;
    const gap=Math.min(...extension.map(p=>clearance(r.line,p)),...r.line.map(p=>clearance(extension,p)));
    if(gap<=tol)return;
    if(gap<distance){distance=gap;nearestRoute=r.handle;}
  }
  if(nearestRoute)return {fromMeters:end.toMeters,toMeters:direction?rounded(whole*input.scale):0,face:contact.face,
    nearestRoute,clearanceMm:Number((distance*input.scale*1000).toFixed(6))};
}

/** A free line end beyond the takeoff can be excluded from the terminal path when the visible circuit balances. */
export function closeCadHvacTerminalTips(junctions:CadHvacTerminalJunction[],input:Input){
  for(const frame of input.frames){
    const tees=junctions.filter((j):j is Tee=>j.frame===frame.frame&&j.kind==="tee");
    const label=tees[0]?.systemLabel;
    if(!label||tees.some(j=>j.systemLabel!==label))continue;
    const circuit=cadHvacFittingCircuit(frame,label,input,input.edges.filter(e=>e.frame===frame.frame));
    if(!circuit)continue;
    const tips=tees.map(j=>freeExtension(j,frame,input));
    if(tips.every(p=>!!p))for(const [i,j] of tees.entries())j.closedPlan={...circuit,...tips[i]!};
  }
}
