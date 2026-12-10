type Row=Record<string,unknown>;
type Witness={rawValue:string;attributeHandle:string};
const object=(value:unknown):value is Row=>Boolean(value)&&typeof value==="object"&&!Array.isArray(value);
const text=(value:unknown)=>typeof value==="string"?value.trim():"";
const terminalProperties:Record<string,string>={"17_20030":"pinOrTerminal","17_20034":"level","17_20036":"pointWithDisplayedDt",
 "17_20038":"allPointDesignations","17_20039":"allPointDescriptions"};

/** Small engineering facts from already-qualified symbol attributes. Raw audit
 * witnesses remain in references; these facts must survive model compaction. */
export function cadElectricalComponentFacts(references:readonly Row[]):Row[]{
 const result:Row[]=[];
 for(const reference of references){
  const sourceHandle=text(reference.sourceHandle),evidence=reference.fieldEvidence;
  if(!sourceHandle||!object(evidence))continue;
  const witnessed=Object.fromEntries(Object.entries(evidence).filter((entry):entry is [string,Witness]=>{
   const value=entry[1];return object(value)&&typeof value.rawValue==="string"&&Boolean(text(value.rawValue))&&Boolean(text(value.attributeHandle));
  }));
  const value=(key:string)=>text(witnessed[key]?.rawValue);
  const indexed=(pattern:RegExp)=>Object.keys(witnessed).filter(key=>pattern.test(key)).sort((a,b)=>{
   const index=(key:string)=>Number(key.match(/(?:\/|\[)(\d+)\]?$/u)?.[1]??-1);return index(a)-index(b);
  });
  const functions=indexed(/^17_20011(?:\/\d+)?$/u).map(value),terminals=indexed(/^17_20028\[\d+\]$/u).map(value);
  const descriptions=Object.fromEntries(indexed(/^17_20029\[\d+\]$/u).map(key=>[key,value(key)]));
  const properties=Object.fromEntries(Object.entries(terminalProperties).flatMap(([key,name])=>value(key)?[[name,value(key)]]:[]));
  const additional=Object.fromEntries(Object.keys(witnessed).filter(key=>!/^17_200(?:05|06|10|11(?:\/\d+)?|25|27|28\[\d+\]|29\[\d+\]|30|34|36|38|39)$/u.test(key)).map(key=>[key,value(key)]));
  const fact:Row={sourceHandle,
   ...(functions.length?{functionText:functions.join(" / ")}:{ }),
   ...(value("17_20025")?{engravingText:value("17_20025")}:{ }),
   ...(value("17_20027")?{technicalCharacteristics:value("17_20027")}:{ }),
   ...(terminals.length?{terminals}:{ }),
   ...(Object.keys(descriptions).length?{terminalDescriptions:descriptions}:{ }),
   ...(Object.keys(properties).length?{terminalProperties:properties}:{ }),
   ...(Object.keys(additional).length?{additionalProperties:additional}:{ })};
  if(Object.keys(fact).length>1)result.push(fact);
 }
 return result;
}
