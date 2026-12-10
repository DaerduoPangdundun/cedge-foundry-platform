import type {CadHvacTakeoff} from "./cad_hvac_takeoff.js";
import {cadHvacRiserSchedule} from "./cad_hvac_vertical_risers.js";
import type {CadDrainSchedule} from "./cad_hvac_drain_schedule.js";

const verticalMain=[{size:40,capacity:730},{size:50,capacity:1440},{size:63,capacity:2760},
  {size:75,capacity:5710},{size:90,capacity:8280}];
const rounded=(n:number)=>Number(n.toFixed(9));

export function cadHvacVerticalMainSize(lowerLph:number,upperLph:number){
  if(!Number.isFinite(lowerLph)||!Number.isFinite(upperLph)||lowerLph<=0||upperLph<lowerLph)return null;
  const lower=verticalMain.find(band=>lowerLph<=band.capacity),upper=verticalMain.find(band=>upperLph<=band.capacity);
  return lower&&lower===upper?lower:null;
}

export function cadHvacDrainStackScenario(risers:NonNullable<CadHvacTakeoff["verticalRisers"]>,drain:CadDrainSchedule){
  if(!drain.complete||!drain.benchmark)return [];
  const byFrame=new Map(drain.floors.map(floor=>[floor.n.frame,floor]));
  if(byFrame.size!==drain.floors.length)return [];
  const result=[];
  const schedule=cadHvacRiserSchedule(risers);
  for(const [index,group] of risers.condensate.entries()){
    const stack=schedule.water[index];
    if(!stack?.floors.length||!group.alignmentSystem)continue;
    const byLevel=new Map<number,{circle:string;rim:string;known:number;full:number;count:number;unplaced:string[]}>();
    let valid=true;
    for(const plan of group.plans){
      const row=byFrame.get(plan.frame);
      if(!row?.floors?.length||!risers.views.some(view=>view.frame===plan.frame&&view.floors.join()===row.floors!.join())||
         !plan.route||plan.route!==row.n.rimPipe||!plan.circles.includes(row.n.circle)||
         row.frameKw===null||row.flow.knownKw===null||row.frameKw<row.flow.knownKw||
         new Set(row.flow.paths.map(path=>path.unit)).size!==row.flow.paths.length||
         row.floors.some(level=>byLevel.has(level))){valid=false;break;}
      for(const level of row.floors)byLevel.set(level,{circle:row.n.circle,rim:row.n.rimPipe,known:row.flow.knownKw,
        full:row.frameKw,count:row.flow.paths.length,unplaced:row.flow.unplaced});
    }
    const levels=[...byLevel.keys()].sort((a,b)=>a-b);
    if(!valid||levels.length!==stack.floors.length+1||stack.floors.some((floor,i)=>floor!==levels[i]||floor+1!==levels[i+1]))continue;
    const inletLoads=levels.map(level=>({level,...byLevel.get(level)!}));
    const sections=stack.floors.map(lower=>{
      const upper=lower+1,inputs=inletLoads.filter(floor=>floor.level>=upper);
      const knownKw=rounded(inputs.reduce((total,input)=>total+input.known,0));
      const boundKw=rounded(inputs.reduce((total,input)=>total+input.full,0));
      const lowerLph=knownKw*2/2.8,upperLph=boundKw*2/2.8;
      const sizing=cadHvacVerticalMainSize(lowerLph,upperLph);
      return {upper,lower,knownKw,boundKw,lowerLph:rounded(lowerLph),upperLph:rounded(upperLph),sizing,
        tracedUnits:inputs.reduce((total,input)=>total+input.count,0),
        unplaced:[...new Set(inputs.flatMap(input=>input.unplaced))]};
    });
    result.push({id:stack.id,inletLoads,sections});
  }
  if(new Set(result.flatMap(stack=>stack.inletLoads.map(inlet=>inlet.level))).size!==result.reduce((n,stack)=>n+stack.inletLoads.length,0))return [];
  return result;
}
