import type {HvacSourceSelection} from "./cad_hvac_takeoff.js";
import {bilingualCadSourceIdentifierParts,cadHvacEquipmentLayerTerms,cadHvacEquipmentTerms,cadHvacPlanDuctLayerTerms,cadHvacPlanOutletLayerTerms,
  cadHvacTerminalUnitTerms,foldCadSourceIdentifier,indexCadSourceTerms,readCadSourceIdentifierConcept} from "../cad_source_terms.js";

export const airRoles=["supply","return","exhaust"] as const;
export type AirRole=typeof airRoles[number];
export const airRoleNames:Record<AirRole,string>={supply:"送风",return:"回风",exhaust:"排风"};
const airTokens:Record<AirRole,readonly string[]>={
  supply:["SUPPLY","SUPP","SA","送风"],return:["RETURN","RETN","RET","RA","回风"],exhaust:["EXHAUST","EXH","EA","排风"],
};
const annotation=["ANNO","ANNOTATION","TEXT","TAG","NOTE","NOTES","DIM","DIMS","LABEL","LEADER"];
const disqualified=["DEMO","DEMOLITION","REMOVED","EXIST","EXISTING","XREF","LEGEND","SCHEDULE","DETAIL","SYMBOLS"];
const centerline=["CL","CTR","CENTER","CENTRE","CENTERLINE","CENTRELINE","AXIS","FLEX","FLEXIBLE","LINING","INSULATION","HIDDEN"];
const tokens=(name:string)=>name.normalize("NFKC").trim().toUpperCase().split(/[\s_.-]+/u);
const equipmentLayers=new Map([
  ...indexCadSourceTerms({...cadHvacEquipmentTerms,...cadHvacTerminalUnitTerms},foldCadSourceIdentifier),
  ...indexCadSourceTerms(cadHvacEquipmentLayerTerms,foldCadSourceIdentifier),
  ...indexCadSourceTerms({equipment:["EQUIP","EQUIPMENT","暖通设备","空调设备","设备"]},foldCadSourceIdentifier),
]);
const ductLayers=indexCadSourceTerms(cadHvacPlanDuctLayerTerms,foldCadSourceIdentifier);
const outletLayers=indexCadSourceTerms(cadHvacPlanOutletLayerTerms,foldCadSourceIdentifier);
const outletAirRoles:Partial<Record<keyof typeof cadHvacPlanOutletLayerTerms,AirRole>>={
  supply_diffuser:"supply",supply_outlet:"supply",return_grille:"return",return_inlet:"return",
  exhaust_grille:"exhaust",exhaust_air_louver:"exhaust",exhaust_inlet:"exhaust",
};
const labelLayers=indexCadSourceTerms({label:["ANNO","ANNOTATION","TEXT","NOTES","注释","说明","标注","文字"]},foldCadSourceIdentifier);
const hvacPrefix=/^(?:M|MECH|MECHANICAL|HVAC|暖通|通风空调) (.+)$/u;
export function cadHvacAirRole(words:readonly string[]):AirRole|undefined{
  const roles=airRoles.filter(role=>words.some(word=>airTokens[role].includes(word)));
  return roles.length===1?roles[0]:undefined;
}

export function discoverCadHvacEnglishPlanLayers(layers:HvacSourceSelection,exclude:ReadonlySet<string>){
  const ducts=new Map<string,AirRole>(),outlets=new Set<string>(),equipment=new Set<string>(),labels=new Set<string>(),dampers=new Set<string>();
  const outletRoles=new Map<string,AirRole>();
  const counts=new Map<string,number>();
  for(const layer of layers.rows)if(layer.name)counts.set(layer.name,(counts.get(layer.name)??0)+1);
  for(const layer of layers.rows){
    const {name}=layer;
    if(!name||name.length>160||exclude.has(name)||name.includes("|")||counts.get(name)!==1||
      layer.isOff!=="false"||layer.isFrozen!=="false")continue;
    const words=tokens(name);
    if(words.some(word=>disqualified.includes(word)))continue;
    const descriptor=hvacPrefix.exec(foldCadSourceIdentifier(name))?.[1];
    if(descriptor){
      const direction=readCadSourceIdentifierConcept(ductLayers,descriptor);
      if(direction){ducts.set(name,direction);continue;}
      const outlet=readCadSourceIdentifierConcept(outletLayers,descriptor);
      if(outlet){
        outlets.add(name);
        const role=outletAirRoles[outlet];
        if(role)outletRoles.set(name,role);
        continue;
      }
      if(readCadSourceIdentifierConcept(equipmentLayers,descriptor)){equipment.add(name);labels.add(name);continue;}
      if(readCadSourceIdentifierConcept(labelLayers,descriptor)){labels.add(name);continue;}
      if(bilingualCadSourceIdentifierParts(descriptor).length||/\p{Script=Han}/u.test(descriptor))continue;
    }
    if(!/^[\w .-]+$/u.test(name)||
      !words.some(word=>["M","MECH","MECHANICAL","HVAC"].includes(word)))continue;
    if(words.some(word=>annotation.includes(word))){labels.add(name);continue;}
    if(words.some(word=>["DAMPER","DAMPERS","FD","SD","FSD","VCD"].includes(word))){
      dampers.add(name);continue;
    }
    const direction=cadHvacAirRole(words);
    if(direction&&words.some(word=>word==="DUCT"||word==="DUCTS")&&!words.some(word=>centerline.includes(word))){
      ducts.set(name,direction);continue;
    }
    const equipmentName=foldCadSourceIdentifier(name).replace(/^(?:M|MECH|MECHANICAL|HVAC) /u,"");
    const namedEquipment=equipmentLayers.has(equipmentName);
    if(!namedEquipment&&(words.some(word=>["DIFF","DIFFUSER","DIFFUSERS","GRILLE","GRILLES","REGISTER","REGISTERS","AIRDEVICE","AIRDEVICES",
      "LOUVER","LOUVERS","LOUVRE","LOUVRES"].includes(word))||
      words.includes("AIR")&&words.some(word=>word==="TERMINAL"||word==="TERMINALS"))){
      outlets.add(name);continue;
    }
    if(namedEquipment||words.some(word=>["EQUIP","EQUIPMENT","AHU","FCU","RTU","HRV","ERV","FAN","VAV","CAV"].includes(word))){
      equipment.add(name);labels.add(name);
    }
  }
  return {ducts,outlets,outletRoles,equipment,labels,dampers,limitExceeded:ducts.size+outlets.size+equipment.size+labels.size+dampers.size>24};
}
export type EnglishPlanLayers=ReturnType<typeof discoverCadHvacEnglishPlanLayers>;
