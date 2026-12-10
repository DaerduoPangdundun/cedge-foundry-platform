import {buildingQuantityPage,buildingQuantityRequest,type BuildingPage} from './buildingQuantities';
import {decimalIdentity} from './value';

type Source={fileId?:string;sourceScope:string;sourceResourceId?:string};
const maximumRows=2000;
const fail=():never=>{throw Error('Complete target interval review changed or exceeded its budget');};
function decimal(value:unknown){
  if(typeof value!=='string'||value.length>80) return fail();
  const raw=/^\+?\d{1,32}(?:\.(\d{1,32}))?(?:[eE]([+-]?\d{1,2}))?$/u.exec(value);
  if(!raw||Math.abs((raw[1]?.length??0)-Number(raw[2]??0))>48)return fail();
  const result=decimalIdentity(value.replace(/^\+/u,''));
  if(!result||result.power< -48||result.power>80||result.digits.length>80)return fail();
  return result;
}

/** Exact source-station diagnostics across an entire filtered native target.
 * No conversion, physical-object identity or installation quantity is inferred. */
export function reviewBuildingTargetPages(pages:readonly BuildingPage[],sourceSha256:string,targetEntityId:string){
  if(!pages.length||pages.length>maximumRows||!/^[a-f0-9]{64}$/u.test(sourceSha256)||!/^cad-entity:[a-f0-9]{32}$/u.test(targetEntityId))return fail();
  const first=pages[0]!,items=pages.flatMap(page=>page.items),seen=new Set<string>();
  if(!items.length||items.length>maximumRows||first.offset!==0||items.length!==first.total||pages.at(-1)!.next!==null)return fail();
  let offset=0,nativeSnapshot='',scope:string|undefined;
  for(const page of pages){
    if(page.sourceSha256!==sourceSha256||page.snapshot!==first.snapshot||page.total!==first.total||page.offset!==offset
      ||page.next!==(offset+page.items.length<first.total?offset+page.items.length:null)||!page.items.length)return fail();
    for(const item of page.items){
      if(item.sourceSha256!==sourceSha256||item.sourceTable!=='spec_segments'||item.targetEntityId!==targetEntityId||!item.nativeInterval
        ||!item.sourceSnapshotId||!item.sourceRowId||seen.has(item.sourceRowId))return fail();
      seen.add(item.sourceRowId);nativeSnapshot ||= item.sourceSnapshotId;
      if(item.sourceSnapshotId!==nativeSnapshot)return fail();
      const identity=JSON.stringify([item.targetHandle??null,item.layer??null,item.nativeScope??null]);scope ??= identity;
      if(identity!==scope)return fail();
    }
    offset+=page.items.length;
  }
  const lengths=items.map(item=>decimal(item.nativeInterval!.targetLengthRaw));
  if(lengths.some(value=>value.digits!==lengths[0]!.digits||value.power!==lengths[0]!.power)||lengths[0]!.digits==='0')return fail();
  const candidates=items.filter(item=>item.nativeInterval!.rowKind==='candidate_segment');
  if(items.some(item=>!['candidate_segment','blocked_target'].includes(item.nativeInterval!.rowKind)))return fail();
  const positions=candidates.map(item=>({item,start:decimal(item.nativeInterval!.startStationRaw),end:decimal(item.nativeInterval!.endStationRaw)}));
  const power=Math.min(0,lengths[0]!.power,...positions.flatMap(value=>[value.start.power,value.end.power]));
  const integer=(value:ReturnType<typeof decimal>)=>BigInt(value.digits)*10n**BigInt(value.power-power);
  const format=(value:bigint)=>{const digits=value.toString().padStart(-power+1,'0');return power===0?digits:(digits.slice(0,power)+'.'+digits.slice(power)).replace(/(\.\d*?[1-9])0+$|\.0+$/u,'$1');};
  const targetLength=integer(lengths[0]!);
  const events=new Map<bigint,{add:string[];remove:string[]}>();
  const at=(station:bigint)=>{let event=events.get(station);if(!event){event={add:[],remove:[]};events.set(station,event);}return event;};
  at(0n);at(targetLength);
  let endpointLengthSum=0n;const runIndexes=new Set<number>(),runCounts=new Set<number>();
  for(const {item,start,end}of positions){
    const a=integer(start),b=integer(end),interval=item.nativeInterval!,spec=item.specification;
    if(b<=a||b>targetLength||!spec||!['diameter_nominal','diameter_external','section_size'].includes(spec.kind)||!spec.unit)return fail();
    const number=(value:string|null)=>{if(!value||!/^\d{1,6}$/u.test(value)||Number(value)<1)return fail();return Number(value);};
    const index=number(interval.runIndex),count=number(interval.runCount);if(index>count)return fail();
    runIndexes.add(index);runCounts.add(count);
    const canonical=(value:string|null|undefined)=>{if(value===null||value===undefined||value==='')return null;return decimal(value);};
    const primary=canonical(spec.primary),secondary=canonical(spec.secondary);
    if(!primary||primary.digits==='0'||spec.kind==='section_size'&&(!secondary||secondary.digits==='0'))return fail();
    const key=JSON.stringify([spec.kind,primary,secondary,spec.unit]);
    at(a).add.push(key);at(b).remove.push(key);endpointLengthSum+=b-a;
  }
  const stations=[...events.keys()].sort((a,b)=>a<b?-1:a>b?1:0),active=new Map<string,number>();
  let activeCount=0,covered=0n,gap=0n,repeated=0n,conflicting=0n;
  for(let index=0;index<stations.length-1;index++){
    const station=stations[index]!,event=events.get(station)!;
    for(const key of event.remove){const count=active.get(key)!-1;if(count)active.set(key,count);else active.delete(key);activeCount--;}
    for(const key of event.add){active.set(key,(active.get(key)??0)+1);activeCount++;}
    const span=stations[index+1]!-station;
    if(activeCount===0)gap+=span;else covered+=span;
    if(active.size>1)conflicting+=span;else if(activeCount>1)repeated+=span;
  }
  const blockedRows=items.length-candidates.length;
  const targetRunSelectionComplete=blockedRows===0&&runCounts.size===1&&runIndexes.size===[...runCounts][0]&&candidates.length===runIndexes.size;
  return {schemaVersion:'cad-target-complete-interval-review.v1' as const,sourceSha256,targetEntityId,businessSnapshotId:first.snapshot,nativeSnapshotId:nativeSnapshot,
    selectedRows:items.length,pages:pages.length,terminalVerified:true as const,blockedRows,targetRunSelectionComplete,
    targetIntervalCoverageComplete:targetRunSelectionComplete&&gap===0n,
    rawLengths:{endpointLengthSum:format(endpointLengthSum),coveredUnion:format(covered),overlapExcess:format(endpointLengthSum-covered),
      repeatedSameSpecificationCoverage:format(repeated),conflictingSpecificationCoverage:format(conflicting),unselectedOrUncovered:format(gap)},
    unit:'raw' as const,reviewRequired:true as const,scopeAdditive:false as const,quantityEligible:false as const,approvedQuantity:null,installationQuantity:null};
}

export async function collectBuildingTargetReview({source,sourceSha256,targetEntityId,run,readPage,assertCurrent,onProgress}:{source:Source;sourceSha256:string;targetEntityId:string;
  run?:(request:Record<string,unknown>)=>Promise<unknown>;readPage?:(offset:number,snapshot:string|undefined,targetEntityId:string)=>Promise<BuildingPage>;assertCurrent:()=>void;onProgress?:(rows:number)=>void}){
  if(!/^cad-entity:[a-f0-9]{32}$/u.test(targetEntityId))return fail();
  if(Boolean(run)===Boolean(readPage))return fail();
  const pages:BuildingPage[]=[];let offset=0,snapshot:string|undefined,total:number|undefined;
  const read=async(at:number)=>{
    assertCurrent();
    const page=readPage?await readPage(at,snapshot,targetEntityId):buildingQuantityPage(await run!({...buildingQuantityRequest(source,sourceSha256,'spec_segments',at,snapshot),targetEntityId}),sourceSha256,'spec_segments',at,snapshot,source);
    assertCurrent();
    if(page.total>maximumRows||total!==undefined&&page.total!==total||page.items.some(item=>item.targetEntityId!==targetEntityId))return fail();
    return page;
  };
  while(pages.length<maximumRows){
    const page=await read(offset);snapshot=page.snapshot;total=page.total;pages.push(page);onProgress?.(offset+page.items.length);
    if(page.next===null)break;offset=page.next;
  }
  const review=reviewBuildingTargetPages(pages,sourceSha256,targetEntityId);
  // Reauthorize the exact first window before delivering a cross-page result.
  const verified=await read(0),first=pages[0]!;
  if(JSON.stringify([verified.items,verified.intervalReview])!==JSON.stringify([first.items,first.intervalReview]))return fail();
  assertCurrent();return {pages,review};
}
