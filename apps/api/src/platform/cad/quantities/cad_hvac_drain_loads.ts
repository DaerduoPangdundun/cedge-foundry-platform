import type {z} from "zod";
import type {cadHvacCondensateNetworkSchema} from "./cad_hvac_condensate_network.js";

type Network=z.infer<typeof cadHvacCondensateNetworkSchema>;
const rounded=(value:number)=>Number(value.toFixed(9));

/** Loads are the labelled cooling capacities of the indoor units linked to this planar branch. */
export function cadHvacDrainLoads(n:Network["networks"][number],equipment:Network["equipment"]){
  const p=n.plan;if(!p||!equipment)return;
  const byUnit=new Map(equipment.rows.map(u=>[u.equipment,u]));
  const nodes=Array.from({length:p.sections.length+1},()=>({units:[] as string[],open:[] as string[],drawn:0,gaps:0}));
  for(const l of p.loads){
    if(!nodes[l.node]||!byUnit.get(l.unit)?.contact)return;
    nodes[l.node]!.units.push(l.unit);
  }
  for(const e of p.openEnds){if(!nodes[e.node])return;nodes[e.node]!.open.push(e.route);}
  for(let i=p.sections.length-1;i>=0;i--){
    const parent=p.sections[i]!.parent;if(parent>i)return;
    const up=nodes[i+1]!,down=nodes[parent]!;
    down.units.push(...up.units);down.open.push(...up.open);
  }
  const capacity=(ids:string[])=>{
    let kw=0;
    for(const id of ids){const u=byUnit.get(id);if(!u||u.capacityKw==null||!u.capacityLabel)return null;kw+=u.capacityKw;}
    return rounded(kw);
  };
  let drawn=0,gaps=0;
  const sections=p.sections.map((edge,i)=>{
    const node=nodes[i+1]!,parent=nodes[edge.parent]!,length=rounded(Math.abs(edge.farMeters-edge.nearMeters));
    const extra=edge.joinTo?length:0,original=edge.joinTo?0:length;
    node.gaps=parent.gaps+extra;node.drawn=parent.drawn+original;drawn+=original;gaps+=extra;
    return {...edge,length,units:node.units,open:node.open,kw:capacity(node.units),toRiser:rounded(node.drawn+node.gaps)};
  });
  const paths=p.loads.map(l=>{
    const u=byUnit.get(l.unit)!,node=nodes[l.node]!;
    return {unit:l.unit,route:u.contact!.route,face:u.contact!.face,label:u.capacityLabel,kw:u.capacityKw,
      drawn:rounded(node.drawn),gaps:rounded(node.gaps),meters:rounded(node.drawn+node.gaps)};
  });
  const overlap=rounded(p.overlaps.reduce((total,v)=>total+v.toMeters-v.fromMeters,0));
  return {sections,paths,drawn:rounded(drawn),gaps:rounded(gaps),gapGross:rounded(gaps+overlap),overlap,
    projected:rounded(drawn+gaps),knownKw:capacity(nodes[0]!.units),openEnds:p.openEnds,
    unplaced:equipment.rows.filter(u=>u.frame===n.frame&&!u.contact).map(u=>u.equipment)};
}
