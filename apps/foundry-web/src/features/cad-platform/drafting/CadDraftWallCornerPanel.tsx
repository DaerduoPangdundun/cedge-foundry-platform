import {Button,HTMLSelect,InputGroup} from '@blueprintjs/core';
import {useEffect,useRef,useState} from 'react';
import type {CadModelComponent,CadWall} from '../modeling/cadModelingContracts';
import {cadParseLengthMetres} from '../modeling/cadLengthInput';
import {cadDraftWallCorner,cadDraftWallCornerDefaults,cadDraftWallCornerCopy,CadDraftWallCornerError,type CadWallCornerEndpoint} from './cadDraftWallCorner';
import {CadDraftWallCornerPreview} from './CadDraftWallCornerPreview';
type Props={walls:readonly[CadWall,CadWall];locale:string;locked:boolean;onCommit:(updates:CadModelComponent[],label:string)=>Promise<boolean>};
export function CadDraftWallCornerPanel(props:Props){return <CornerEditor key={JSON.stringify(props.walls)} {...props}/>;}
function CornerEditor({walls,locale,locked,onCommit}:Props){
 const [endpoints,setEndpoints]=useState(()=>cadDraftWallCornerDefaults(...walls)),[maximum,setMaximum]=useState('100mm'),[pending,setPending]=useState(false),[failed,setFailed]=useState(false),[settled,setSettled]=useState(false),flight=useRef(false),alive=useRef(true),composing=useRef(false),section=useRef<HTMLDetailsElement>(null),latest=useRef({locked,onCommit});latest.current={locked,onCommit};
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
 const copy=cadDraftWallCornerCopy(locale),distance=cadParseLengthMetres(maximum),number=(value:number)=>String(Number(value.toPrecision(8)));
 let plan:ReturnType<typeof cadDraftWallCorner>|undefined,issue:CadDraftWallCornerError|undefined;
 try{plan=cadDraftWallCorner(...walls,endpoints,distance??NaN);}catch(error){issue=error instanceof CadDraftWallCornerError?error:new CadDraftWallCornerError('geometry');}
 async function apply(){
  if(latest.current.locked||flight.current||settled||!plan?.changed||composing.current||!alive.current)return;
  flight.current=true;setPending(true);setFailed(false);
  try{const accepted=await latest.current.onCommit(plan.candidates,copy.title);if(alive.current){setFailed(!accepted);setSettled(accepted);}}
  catch{if(alive.current)setFailed(true);}finally{flight.current=false;if(alive.current)setPending(false);}
 }
 return <details ref={section} className="cad-draft-property-section cad-draft-wall-corner-panel" onKeyDown={event=>{if((event.ctrlKey||event.metaKey)&&event.code==='KeyS')return;event.stopPropagation();if(event.key==='Escape'&&!pending){event.preventDefault();section.current!.open=false;setFailed(false);}}}>
  <summary>{copy.title}</summary><p className="cad-draft-quantity-note">{copy.hint}</p>
  {([0,1] as const).map(i=><label className="cad-draft-dimension-anchor" key={i}><span>{i===0?copy.first:copy.second}</span><HTMLSelect aria-label={i===0?copy.first:copy.second} value={endpoints[i]} disabled={locked||pending||settled} options={[{value:'start',label:copy.start},{value:'end',label:copy.end}]} onChange={event=>{const value=event.currentTarget.value as CadWallCornerEndpoint;setEndpoints(current=>i===0?[value,current[1]]:[current[0],value]);setFailed(false);}}/></label>)}
  <label className="cad-draft-dimension-anchor"><span>{copy.maximum}</span><InputGroup small aria-label={copy.maximum} value={maximum} title="m / cm / mm" disabled={locked||pending||settled} onCompositionStart={()=>{composing.current=true;}} onCompositionEnd={()=>{composing.current=false;}} onChange={event=>{setMaximum(event.currentTarget.value);setFailed(false);}} onKeyDown={event=>{if(event.nativeEvent.isComposing||event.nativeEvent.keyCode===229)return;if(event.key==='Enter'){event.preventDefault();event.stopPropagation();void apply();}}}/></label>
  <CadDraftWallCornerPreview walls={walls} plan={plan} endpoints={endpoints} locale={locale}/>
  {issue?<p role="alert">{copy.errors[issue.reason]}{issue.movements?` (${issue.movements.map(number).join(' / ')} m)`:''}</p>:null}
  {plan?<><p role="status">{copy.first}: {number(plan.movements[0])} m · {copy.second}: {number(plan.movements[1])} m</p><div className="cad-draft-dimension-impact"><table><tbody><tr><th>{copy.length} (m)</th><td>{number(plan.beforeLengthM)}</td><td>→ {number(plan.afterLengthM)}</td></tr>{plan.beforeFootprintM2!==undefined&&plan.afterFootprintM2!==undefined?<tr><th>{copy.area} (m²)</th><td>{number(plan.beforeFootprintM2)}</td><td>→ {number(plan.afterFootprintM2)}</td></tr>:null}</tbody></table></div>{!plan.changed?<p role="status">{copy.unchanged}</p>:null}</>:null}
  <Button small text={copy.apply} loading={pending} disabled={locked||pending||settled||!plan?.changed} onClick={()=>void apply()}/>
  {failed?<p role="alert">{copy.rejected}</p>:null}
 </details>;
}
