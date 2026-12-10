import {pipeDistance,type PipePoint} from "./cad_hvac_pipe_geometry.js";

export type CadHvacTerminalEnd={route:string;end:0|1;penetration?:{stationMeters:number;insideMeters:number}};
type Line=[PipePoint,PipePoint];

/** Trim only the piece between an interior terminal endpoint and its measured casing face.
 * The offset keeps all output stations relative to the original DWG line start. */
export function clipCadHvacTerminalRoutes<T extends {handle:string;line:Line}>(routes:T[],terminals:CadHvacTerminalEnd[],scale:number){
  if(!(scale>0)||!Number.isFinite(scale))return;
  const byRoute=new Map<string,CadHvacTerminalEnd[]>();
  for(const t of terminals)if(t.penetration){
    const items=byRoute.get(t.route)??[];items.push(t);byRoute.set(t.route,items);
  }
  const clipped:Array<T&{sourceStartMeters:number}>=[];
  for(const route of routes){
    const items=byRoute.get(route.handle);
    if(!items){clipped.push({...route,sourceStartMeters:0});continue;}
    const [a,b]=route.line,length=pipeDistance(a,b)*scale,range=[0,length];
    if(new Set(items.map(t=>t.end)).size!==items.length||!Number.isFinite(length))return;
    for(const t of items){
      const {stationMeters,insideMeters}=t.penetration!;
      if(!(stationMeters>0&&stationMeters<length&&insideMeters>0)||
        Math.abs(insideMeters-(t.end===0?stationMeters:length-stationMeters))>0.00000001)return;
      range[t.end]=stationMeters;
    }
    const lo=range[0]!,hi=range[1]!;
    if(hi-lo<=0.00002)return;
    const at=(m:number):PipePoint=>[a[0]+(b[0]-a[0])*m/length,a[1]+(b[1]-a[1])*m/length,a[2]+(b[2]-a[2])*m/length];
    clipped.push({...route,sourceStartMeters:lo,line:[lo===0?a:at(lo),hi===length?b:at(hi)]});
    byRoute.delete(route.handle);
  }
  return byRoute.size?undefined:clipped;
}
