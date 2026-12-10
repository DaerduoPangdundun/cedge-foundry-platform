/** Bounded identifiers only. No geometry, credentials or authorization decisions
 * are cached. A miss uses the original native head read. */
export function createBuildingQuantitySnapshotHints(now=()=>Date.now(),capacity=128,ttlMs=300_000){
  const entries=new Map<string,{native:string;expires:number}>();
  const key=(authority:string,snapshot:string)=>JSON.stringify([authority,snapshot]);
  const publicSnapshot=(value:string)=>/^cad-building-quantities:[a-f0-9]{64}$/u.test(value);
  return {
    get(authority:string,snapshot:string|undefined){
      if(!snapshot||!publicSnapshot(snapshot))return undefined;
      const id=key(authority,snapshot),entry=entries.get(id);
      if(!entry)return undefined;
      if(entry.expires<=now()){entries.delete(id);return undefined;}
      return entry.native;
    },
    remember(authority:string,snapshot:string,native:unknown){
      if(!authority||authority.length>4096||!publicSnapshot(snapshot)||typeof native!=="string"||!/^[A-Za-z0-9_.:-]{1,512}$/u.test(native))return;
      const id=key(authority,snapshot);entries.delete(id);entries.set(id,{native,expires:now()+ttlMs});
      while(entries.size>capacity)entries.delete(entries.keys().next().value!);
    },
    forget(authority:string,snapshot:string|undefined){if(snapshot)entries.delete(key(authority,snapshot));},
  };
}
