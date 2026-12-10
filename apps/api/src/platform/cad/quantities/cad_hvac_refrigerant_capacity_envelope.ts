import {cadHvacCapacityRules} from "./cad_hvac_interbranch_materials.js";
import {cadHvacSheetLabel} from "./cad_hvac_sheet_scope.js";
import type {CadHvacTakeoff} from "./cad_hvac_takeoff.js";

type EnvelopeInputs=Pick<CadHvacTakeoff,"checks"|"floorScenario"|"terminalContacts"|"verticalRisers">;

/** Bound the design-table load using every drawn indoor unit, even if its branch is not traced. */
export function cadHvacRefrigerantCapacityEnvelope({checks,floorScenario,terminalContacts,verticalRisers}:EnvelopeInputs){
  if(!floorScenario||!terminalContacts||!verticalRisers||!checks.indoorSymbols||
     checks.indoorSymbols!==checks.indoorMatched||terminalContacts.rows.length!==checks.indoorSymbols||
     verticalRisers.refrigerant.length!==checks.outdoorIdentifiers)return;
  const views=new Map(floorScenario.views.map(v=>[v.frame,v]));
  const allFloors=floorScenario.views.flatMap(v=>v.floors);
  if(views.size!==floorScenario.views.length||new Set(allFloors).size!==allFloors.length||
     allFloors.length!==floorScenario.floorCount||(verticalRisers.highestKnownFloor??0)>Math.max(...allFloors)||
     verticalRisers.views.length!==views.size||new Set(verticalRisers.views.map(v=>v.frame)).size!==views.size||
     verticalRisers.views.some(r=>{
       const v=views.get(r.frame);
       return !v||r.label!==v.label||r.floors.join()!==v.floors.join();
     }))return;
  const labels=new Set<string>(),inserts=new Set<string>();
  const units=new Map<string,{label:string;kw:number}[]>();
  for(const unit of terminalContacts.rows){
    if(!unit.frame||!views.has(unit.frame)||!unit.capacityLabel||!unit.capacityKw||
       labels.has(unit.capacityLabel)||inserts.has(unit.equipment))return;
    labels.add(unit.capacityLabel);inserts.add(unit.equipment);
    const group=units.get(unit.frame)??[];
    group.push({label:unit.capacityLabel,kw:unit.capacityKw});
    units.set(unit.frame,group);
  }
  if(floorScenario.views.some(view=>view.quantities.indoorUnits!==(units.get(view.frame)?.length??0)))return;
  const expectedProjection=floorScenario.views.reduce((count,view)=>count+view.floors.length*(units.get(view.frame)?.length??0),0);
  if(floorScenario.drawn.indoorUnits!==inserts.size||floorScenario.projected.indoorUnits!==expectedProjection)return;

  const byFloor=new Map(floorScenario.views.flatMap(view=>view.floors.map(floor=>[floor,view] as const)));
  const accounted=new Set<number>(),names=new Set<string>(),roofTags=new Set<string>(),planTags=new Set<string>();
  const systems=[];
  for(const system of verticalRisers.refrigerant){
    const roofTag=system.top.tag?.label;
    if(system.top.frame!==verticalRisers.roof.frame||!roofTag||names.has(system.identifier)||roofTags.has(roofTag))return;
    names.add(system.identifier);roofTags.add(roofTag);
    const sourceLabels=new Set<string>(),sourcePlans=new Set<string>(),floorLoads=[];
    for(const floor of system.serving){
      const view=byFloor.get(floor),stations=system.plans.filter(plan=>plan.frame===view?.frame&&plan.tag);
      const station=stations[0],planTag=station?.tag?.label,group=view&&units.get(view.frame);
      if(!view||!group?.length||accounted.has(floor)||stations.length!==1||!planTag||
         (planTags.has(planTag)&&!sourcePlans.has(planTag)))return;
      if(!station?.route&&!view.corroboration.some(proof=>proof.floor===floor&&proof.identifier===system.identifier&&
        proof.inside===planTag&&proof.independent.includes(roofTag)))return;
      accounted.add(floor);sourcePlans.add(planTag);planTags.add(planTag);
      group.forEach(unit=>sourceLabels.add(unit.label));
      floorLoads.push({floor,units:group.length,kw:group.reduce((sum,unit)=>sum+unit.kw,0)});
    }
    systems.push({identifier:system.identifier,floorLoads,roofTag,planTags:[...sourcePlans],capacityLabels:[...sourceLabels],
      unitCount:floorLoads.reduce((sum,floor)=>sum+floor.units,0),kw:floorLoads.reduce((sum,floor)=>sum+floor.kw,0)});
  }
  if(accounted.size!==allFloors.length)return;
  return {systems,projectedIndoorUnits:expectedProjection,drawnIndoorUnits:inserts.size,
    maximumKw:Math.max(...systems.map(system=>system.kw))};
}

export function cadHvacUnassignedCopperSizeReason(t:CadHvacTakeoff,diameter:number,referenceFrames?:string[],
  envelope=cadHvacRefrigerantCapacityEnvelope(t)){
  const tables=t.pipeSizing?.tables.filter(table=>table.rules.length)??[];
  if(!tables.length||t.roofSchematic?.branches.some(({diameter:mark})=>mark?.firstMm===diameter||mark?.secondMm===diameter))return;
  const matches=tables.flatMap(table=>table.rules.filter(rule=>rule.gasMm===diameter||rule.liquidMm===diameter));
  const placements=tables.flatMap(table=>table.placementHandles).slice(0,6).join("、");
  if(!matches.length){
    const references=t.sheetScope?.referenceSheets.filter(sheet=>referenceFrames?.includes(sheet.frame))??[];
    return (references.length?`此规格来自参照图 ${references.map(cadHvacSheetLabel).join("、")} 的材料表；`:"")+
      `本图配管表 ${placements} 的气管、液管和末端选径规则均未列 Φ${diameter} mm，未据参照表计量。`;
  }
  if(!envelope||!cadHvacCapacityRules(t.pipeSizing).length||matches.some(rule=>rule.selector.kind!=="total_capacity_kw"))return;
  const thresholds=matches.flatMap(rule=>rule.selector.kind==="total_capacity_kw"?[rule.selector.minimumKw]:[]);
  const threshold=Math.min(...thresholds);
  if(envelope.maximumKw>=threshold-1e-8)return;
  const rules=matches.map(rule=>rule.conditionHandle).join("、");
  return `按配管表 ${placements}（${rules}），Φ${diameter} mm 至少需 ${threshold} kW；图示 ${envelope.systems.length} 套系统中最大 ${envelope.maximumKw.toFixed(1)} kW（共用平面按标注楼层展开）。在本图设备容量口径下未达到选径门槛，不将安装量填 0。`;
}
