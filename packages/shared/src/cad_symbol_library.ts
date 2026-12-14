/** Declarative, millimetre based, 2D block definitions. Port indices refer to
 * the first endpoint of a line, never to an inferred physical terminal. */
export type CadSymbolDefinition = {
  key:string; prefix:string; zh:string; en:string; aliases:string[];
  lines:[number,number,number,number][]; circles:[number,number,number][];
  ports:Record<string,number>;
};
export type CadSymbolLibrary = {
  schema:"foundry.symbol-library.v1"; id:string; revision:number; symbols:CadSymbolDefinition[];
};
const invalid=():never=>{throw Error("Invalid symbol library")};
const word=(x:unknown)=>typeof x==="string"&&x.trim()===x&&!!x&&x.length<=80&&!/[\p{Cc}\p{Cf}]/u.test(x);
const key=(x:unknown)=>word(x)&&/^[a-z][a-z0-9.-]{0,47}$/u.test(String(x));
const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==="object"&&!Array.isArray(x);
const fields=(x:unknown,names:string[])=>object(x)&&Object.keys(x).length===names.length&&names.every(n=>Object.hasOwn(x,n));
const points=(x:unknown,n:number)=>Array.isArray(x)&&x.length===n&&x.every(v=>Number.isFinite(v)&&Math.abs(v)<=10000);

export function readCadSymbolLibrary(value:unknown):CadSymbolLibrary {
  const pack=value as CadSymbolLibrary;
  if(!fields(pack,["schema","id","revision","symbols"])||pack.schema!=="foundry.symbol-library.v1"||
     !key(pack.id)||!Number.isSafeInteger(pack.revision)||pack.revision<1||
     !Array.isArray(pack.symbols)||!pack.symbols.length||pack.symbols.length>512)invalid();
  const ids=new Set<string>();
  for(const s of pack.symbols){
    if(!fields(s,["key","prefix","zh","en","aliases","lines","circles","ports"])||
       !key(s.key)||ids.has(s.key)||!word(s.zh)||!word(s.en)||!word(s.prefix)||!/^[A-Za-z][A-Za-z0-9]{0,11}$/u.test(s.prefix)||
       !Array.isArray(s.aliases)||s.aliases.length>32||!s.aliases.every(word)||
       !Array.isArray(s.lines)||!Array.isArray(s.circles)||s.lines.length+s.circles.length>128||
       !s.lines.every(l=>points(l,4)&&(l[0]!==l[2]||l[1]!==l[3]))||
       !s.circles.every(c=>points(c,3)&&c[2]>0)||!object(s.ports))invalid();
    const ports=Object.entries(s.ports),positions=new Set<string>();
    if(!ports.length||ports.length>32)invalid();
    for(const [id,i] of ports){
      if(!/^[a-z0-9][a-z0-9_.-]{0,23}$/iu.test(id)||!Number.isInteger(i)||i<0||i>=s.lines.length)invalid();
      const p=s.lines[i]!.slice(0,2).join(",");
      if(positions.has(p))invalid();
      positions.add(p);
    }
    ids.add(s.key);
  }
  return structuredClone(pack);
}

/** An alias is a review hint only. Never fuzzy-match equipment tags, dimensions
 * or free text. Multiple definitions with the same alias remain ambiguous. */
export function indexCadSymbolAliases(pack:CadSymbolLibrary){
  const aliases=new Map<string,Set<string>>();
  for(const symbol of pack.symbols)for(const alias of symbol.aliases){
    const name=alias.toUpperCase(),keys=aliases.get(name)??new Set<string>();
    keys.add(symbol.key);aliases.set(name,keys);
  }
  return (name:string)=>name.trim().startsWith("*")?[]:[...(aliases.get(name.trim().toUpperCase())??[])];
}

/** Stream pinned INSERT rows without retaining the drawing. Ambiguities remain explicit. */
export function cadSymbolReviewer(pack:CadSymbolLibrary,onUnmatched?:(name:string,handle:string)=>void){
  const match=indexCadSymbolAliases(pack);
  const candidates:{sourceEntityId:string;sourceHandle:string;sourceBlockName:string;keys:string[]}[]=[];
  let count=0,eligible=0;
  return {
    add(row:Record<string,unknown>){
      const {blockName,handle,entityId}=row;
      if(row.containerName!=="Model"||Number(row.rowCount)!==1||Number(row.columnCount)!==1||
         typeof blockName!=="string"||typeof handle!=="string"||!handle||typeof entityId!=="string"||!entityId)return;
      eligible++;
      const keys=match(blockName);
      if(!keys.length){
        const name=blockName.trim();
        if(onUnmatched&&word(name)&&!name.startsWith("*"))onUnmatched(name,handle);
        return;
      }
      count++;
      if(candidates.length<200)candidates.push({sourceEntityId:entityId,sourceHandle:handle,sourceBlockName:blockName,keys});
    },
    result:()=>({library:pack.id,revision:pack.revision,match:"exact_block_alias",eligible,count,truncated:count>candidates.length,
      candidates:[...candidates],establishesConnectivity:false,automaticPromotionAllowed:false})
  };
}
