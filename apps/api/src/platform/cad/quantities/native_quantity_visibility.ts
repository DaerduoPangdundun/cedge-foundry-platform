/** Interpret native visibility partitions; geometry, units and array expansion stay in C++. */
type Row=Readonly<Record<string,unknown>>;
export type NativeQuantityAmount={sourceValue:string;normalizedValue:string|null};
export type NativeQuantityVisibility={schemaVersion:string;status:"source_visible"|"source_hidden"|"mixed"|"not_evaluated";
  allSource:NativeQuantityAmount;sourceVisible:NativeQuantityAmount|null;sourceHidden:NativeQuantityAmount|null;
  rawLedgerRowCount:number;visibleContributingLedgerRowCount:number;hiddenContributingLedgerRowCount:number;mixedLedgerRowCount:number;
  rawSourcePrimitiveContributions:string;visibleSourcePrimitiveContributions:string;hiddenSourcePrimitiveContributions:string;
  arrayMultiplicity:string|null;hiddenCauses:string[];layerVisibilityApplied:false;physicalPresenceEstablished:false};
const bad=(reason:string):never=>{throw Error("Invalid native source visibility: "+reason);};
const object=(value:unknown):Record<string,unknown>=>{if(!value||typeof value!=="object"||Array.isArray(value))return bad("object required");return value as Record<string,unknown>;};
function parsed(value:unknown){if(typeof value!=="string")return bad("evidence text required");try{return object(JSON.parse(value));}catch{return bad("malformed evidence");}}
function decimal(value:unknown):string{
  if(typeof value!=="string"||value.length>128||!/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?$/u.test(value))return bad("decimal text required");
  const n=Number(value);if(!Number.isFinite(n)||n<0||n===0&&/[1-9]/u.test(value.split(/[eE]/u)[0]!))return bad("nonnegative decimal outside native binary64 range");return value;
}
function rowDecimal(value:unknown){if(typeof value==="number"&&Number.isFinite(value))return decimal(String(value));return decimal(value);}
function normalized(value:unknown){return value===null?null:decimal(value);}
function amount(value:unknown):NativeQuantityAmount{const v=object(value);return{sourceValue:decimal(v.sourceValue),normalizedValue:normalized(v.normalizedValue)};}
function integer(value:unknown){if(typeof value!=="string"||!/^\d{1,32}$/u.test(value))return bad("primitive contribution count required");return BigInt(value);}
function rows(value:unknown){const n=typeof value==="string"&&/^\d+$/u.test(value)?Number(value):value;if(typeof n!=="number"||!Number.isSafeInteger(n)||n<0)return bad("ledger count required");return n;}
function status(value:unknown):NativeQuantityVisibility["status"]{if(!["source_visible","source_hidden","mixed","not_evaluated"].includes(String(value)))return bad("unknown status");return value as NativeQuantityVisibility["status"];}
function causes(value:unknown){if(value===undefined)return[];if(!Array.isArray(value)||value.some(v=>!["root_insert","ancestor_insert","source_member"].includes(String(v)))||new Set(value).size!==value.length)return bad("invalid cause set");return value as string[];}
function multiplier(value:unknown){if(value===null)return null;if(integer(value)<1n)return bad("invalid array multiplicity");return value as string;}
const same=(a:string,b:unknown)=>Number(a)===Number(rowDecimal(b));
function bound(sha:string,claimed:unknown){if(!/^[a-f0-9]{64}$/u.test(sha)||claimed!==sha)return bad("mixed drawing identity");}
// Numeric-admission contract: uncertifiable aggregation work is refused, never clamped.
// One shared native budget <=128MiB; each direct/raw-expanded primitive charges
// sizeof(DxfQuantityPrimitive)>=16 bytes before any rollup can sum its pc.
const maxCertifiedContributions=8_388_608n;
function certifiedArithmeticWork(pc:bigint,ledgerRows=0){
  if(pc<1n||pc>maxCertifiedContributions||!Number.isSafeInteger(ledgerRows)||ledgerRows<0||ledgerRows>Number(maxCertifiedContributions))return bad("uncertifiable source visibility arithmetic work");
  return Number(pc)+ledgerRows;
}
function conserved(all:NativeQuantityAmount,visible:NativeQuantityAmount,hidden:NativeQuantityAmount,n:number){
  for(const key of["sourceValue","normalizedValue"]as const){const a=all[key],v=visible[key],h=hidden[key];if(a===null)continue;
    const known=[v,h].filter((value):value is string=>value!==null),scale=Math.max(Math.abs(Number(a)),...known.map(value=>Math.abs(Number(value)))),tolerance=Math.max(Number.MIN_VALUE,scale*Number.EPSILON*16*Math.max(1,n));
    // Nullable normalization can retain independently representable subtotals.
    // Its missing side cannot authorize a known nonnegative part above the total.
    // Subtract rather than adding tolerance to a potentially maximal binary64.
    if(!Number.isFinite(tolerance)||known.some(value=>Number(value)-Number(a)>tolerance))return bad("native partition does not conserve its source measure");
    if(v!==null&&h!==null&&Math.abs(Number(a)-(Number(v)+Number(h)))>tolerance)return bad("native partition does not conserve its source measure");}
}
function policy(evidence:Row,sha:string){if(evidence.projectUnitPolicy===undefined)return;const p=object(evidence.projectUnitPolicy);if(p.kind!=="project-cad-unit-policy.v1"||p.sourceDrawingSha256!==sha||p.engineeringScaleVerified!==false)return bad("mixed project unit attachment");}
/** Legacy summaries have no visibility proof. V5 cannot silently fall back to the full source value. */
export function nativeSummaryVisibility(row:Row,sha:string):NativeQuantityVisibility|undefined{
  if(!row.evidenceJson){if(row.methodVersion==="recursive-insert-affine-aggregation-v5-source-visible")return bad("missing v5 summary proof");return undefined;}
  const p=parsed(row.evidenceJson);if(p.schemaVersion!=="cad-source-visibility-quantity.v1"){if(row.methodVersion==="recursive-insert-affine-aggregation-v5-source-visible")return bad("unknown v5 summary proof");return undefined;}
  bound(sha,p.sourceDrawingSha256);policy(p,sha);
  if(p.summaryId!==row.summaryId||typeof p.summaryId!=="string"||!/^cad-summary:[a-f0-9]{32}$/u.test(p.summaryId)||p.valueBasis!=="source_visible"
    ||p.layerVisibilityApplied!==false||p.physicalPresenceEstablished!==false||p.allSourceLedgerPreserved!==true||p.arrayMultiplicityAlreadyAppliedToValues!==true
    ||p.countMeaning!=="source_primitive_contributions_before_array_multiplicity"||p.partitionArithmetic!=="binary64_independent_sums_without_subtraction")return bad("summary identity or basis disagrees");
  const s=status(p.status),all=amount(p.allSource),visible=p.sourceVisible===null?null:amount(p.sourceVisible),hidden=p.sourceHidden===null?null:amount(p.sourceHidden);
  const raw=rows(p.rawLedgerRowCount),v=rows(p.visibleContributingLedgerRowCount),h=rows(p.hiddenContributingLedgerRowCount),mixed=rows(p.mixedLedgerRowCount);
  if(raw!==rows(row.itemCount)||raw!==rows(row.evidenceCount)||raw<1||mixed>Math.min(v,h)||v>raw||h>raw)return bad("summary ledger counts disagree");
  const pc=integer(p.rawSourcePrimitiveContributions),vc=integer(p.visibleSourcePrimitiveContributions),hc=integer(p.hiddenSourcePrimitiveContributions);if(pc<1n&&s!=="not_evaluated")return bad("empty source contribution set");
  if(s==="not_evaluated"){
    // Native leaves primary cells blank; any retained counters describe only the evaluated subset.
    if(visible!==null||hidden!==null||v+h-mixed>raw||vc+hc!==pc
      ||![null,""].includes(row.sourceValue as null|string)||![null,""].includes(row.normalizedValue as null|string)||row.normalizedUnit!=="")return bad("unevaluated partition has a measured primary value");
  }
  else{if(!visible||!hidden||v+h-mixed!==raw||vc+hc!==pc||s!==(vc&&hc?"mixed":vc?"source_visible":"source_hidden"))return bad("inconsistent source partition");
    if(!same(visible.sourceValue,row.sourceValue)||(visible.normalizedValue===null?row.normalizedValue!==null&&row.normalizedValue!=="":!same(visible.normalizedValue,row.normalizedValue)))return bad("summary primary value is not its visible source part");conserved(all,visible,hidden,certifiedArithmeticWork(pc,raw));}
  return{schemaVersion:String(p.schemaVersion),status:s,allSource:all,sourceVisible:visible,sourceHidden:hidden,rawLedgerRowCount:raw,
    visibleContributingLedgerRowCount:v,hiddenContributingLedgerRowCount:h,mixedLedgerRowCount:mixed,
    rawSourcePrimitiveContributions:String(p.rawSourcePrimitiveContributions),visibleSourcePrimitiveContributions:String(p.visibleSourcePrimitiveContributions),hiddenSourcePrimitiveContributions:String(p.hiddenSourcePrimitiveContributions),
    arrayMultiplicity:multiplier(p.arrayMultiplicity),hiddenCauses:causes(p.hiddenCauses),layerVisibilityApplied:false,physicalPresenceEstablished:false};
}
/** V2 compact pure partitions reuse the immutable ledger cell; mixed parts retain independent native sums. */
export function nativePrimitiveVisibility(row:Row,sha:string,evidence?:Record<string,unknown>):NativeQuantityVisibility|undefined{
  const parent=evidence??parsed(row.evidenceJson);if(parent.sourceVisibility===undefined)return undefined;bound(sha,parent.sourceDrawingSha256);policy(parent,sha);
  const p=object(parent.sourceVisibility);if(p.schemaVersion!=="cad-source-visibility-quantity.v2")return bad("unknown primitive proof");
  const s=status(p.status),all={sourceValue:rowDecimal(row.sourceValue),normalizedValue:row.normalizedValue===null||row.normalizedValue===""?null:rowDecimal(row.normalizedValue)},pc=integer(p.sourcePrimitiveCount);if(pc<1n)return bad("empty source contribution set");
  let visible:NativeQuantityAmount|null=null,hidden:NativeQuantityAmount|null=null,vc=0n,hc=0n;
  const zero={sourceValue:"0",normalizedValue:all.normalizedValue===null?null:"0"};
  if(s==="source_visible"){visible=all;hidden=zero;vc=pc;}
  else if(s==="source_hidden"){visible=zero;hidden=all;hc=pc;}
  else if(s==="mixed"){visible=amount(p.sourceVisible);hidden=amount(p.sourceHidden);vc=integer(p.visiblePrimitiveCount);hc=integer(p.hiddenPrimitiveCount);if(!vc||!hc||vc+hc!==pc)return bad("mixed primitive contributions disagree");conserved(all,visible,hidden,certifiedArithmeticWork(pc));}
  return{schemaVersion:String(p.schemaVersion),status:s,allSource:all,sourceVisible:visible,sourceHidden:hidden,rawLedgerRowCount:1,
    visibleContributingLedgerRowCount:vc?1:0,hiddenContributingLedgerRowCount:hc?1:0,mixedLedgerRowCount:vc&&hc?1:0,
    rawSourcePrimitiveContributions:pc.toString(),visibleSourcePrimitiveContributions:vc.toString(),hiddenSourcePrimitiveContributions:hc.toString(),arrayMultiplicity:multiplier(p.arrayMultiplicity),hiddenCauses:causes(p.hiddenCauses),layerVisibilityApplied:false,physicalPresenceEstablished:false};
}
