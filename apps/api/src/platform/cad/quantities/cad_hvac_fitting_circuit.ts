type Frame={frame:string;fittings:ReadonlyMap<string,unknown>};
type Edge={from:string;to:string;outlet:1|2};
type Source={
  systems:readonly {frame:string;anchor:{label:string}}[];
  units:readonly {frame:string|null;equipment:string;capacityKw?:number|null;capacityLabel?:string|null}[];
  entries:readonly {frame:string;label:string;first:string}[];
};

/** Prove that one drawing inlet reaches each fitting and each independently labelled indoor unit exactly once. */
export function cadHvacFittingCircuit(frame:Frame,label:string,input:Source,edges:readonly Edge[]){
  const fittings=frame.fittings,units=input.units.filter(u=>u.frame===frame.frame),systems=input.systems.filter(s=>s.frame===frame.frame);
  const entries=input.entries.filter(e=>e.frame===frame.frame),entry=entries[0];
  if(systems.length!==1||systems[0]!.anchor.label!==label||entries.length!==1||entry?.label!==label||
    !fittings.has(entry.first)||units.length!==fittings.size+1||units.some(u=>!u.capacityLabel||!u.capacityKw||!Number.isFinite(u.capacityKw)||u.capacityKw<=0||fittings.has(u.equipment))||
    new Set(units.map(u=>u.capacityLabel)).size!==units.length)return;
  const terminals=new Set(units.map(u=>u.equipment)),incoming=new Set<string>(),used=new Set<string>(),children=new Map<string,string[]>();
  if(terminals.size!==units.length)return;
  for(const e of edges){
    const port=e.from+"/"+e.outlet;
    if(!fittings.has(e.from)||(!fittings.has(e.to)&&!terminals.has(e.to))||used.has(port)||incoming.has(e.to))return;
    used.add(port);incoming.add(e.to);
    const row=children.get(e.from)??[];row.push(e.to);children.set(e.from,row);
  }
  if(incoming.has(entry.first)||used.size!==2*fittings.size)return;
  const reached=new Set<string>(),queue=[entry.first];
  while(queue.length){
    const vertex=queue.pop()!;
    if(reached.has(vertex))return;
    reached.add(vertex);queue.push(...(children.get(vertex)??[]));
  }
  if(reached.size===fittings.size+terminals.size)
    return {firstFitting:entry.first,fittings:fittings.size,units:units.length,capacityKw:Number(units.reduce((s,u)=>s+u.capacityKw!,0).toFixed(9))};
}
