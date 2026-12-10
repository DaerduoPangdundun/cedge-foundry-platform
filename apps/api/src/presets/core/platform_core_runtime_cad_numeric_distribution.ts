// Presentation buckets for already-computed native values; not geometric equivalence.
export function cadNumericDistribution(rows: Array<Record<string,string>>, field: string) {
  const groups=new Map<string,{displayValue:string;minimumRaw:number;maximumRaw:number;rowCount:number}>();
  let unavailableRows=0;
  for(const row of rows){
    const raw=row[field];const value=raw?.trim()?Number(raw):NaN;
    if(!Number.isFinite(value)){unavailableRows++;continue;}
    const displayValue=value.toPrecision(6);
    const group=groups.get(displayValue);
    if(group){group.rowCount++;group.minimumRaw=Math.min(group.minimumRaw,value);group.maximumRaw=Math.max(group.maximumRaw,value);}
    else groups.set(displayValue,{displayValue,minimumRaw:value,maximumRaw:value,rowCount:1});
  }
  return {field,sourceRows:rows.length,unavailableRows,
    groups:[...groups.values()].sort((a,b)=>a.minimumRaw-b.minimumRaw),
    groupingRule:"six significant digits for display only; raw min/max retained",
    instruction:"Counts apply only to returned rows. Different display buckets have different numerical values; do not present them as one radius. Sharing a display bucket establishes neither exact equality nor the same component type. These are raw drawing units, not verified engineering dimensions or installed counts."};
}
