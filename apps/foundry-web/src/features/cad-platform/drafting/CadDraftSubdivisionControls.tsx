import {InputGroup} from '@blueprintjs/core';
import {cadDraftSubdivisionCopy} from './cadDraftSubdivisionCopy';
export function CadDraftSubdivisionControls({value,count,invalid,disabled,locale,onChange,onConfirm,onCancel}:{value:string;count:number;invalid:boolean;disabled:boolean;locale:string;onChange:(value:string)=>void;onConfirm:()=>void;onCancel:()=>void}){
 const copy=cadDraftSubdivisionCopy(locale),cuts=Number(value);
 return <div className="cad-draft-subdivision-controls">
  <label><span>{copy.label}</span><InputGroup small type="number" inputMode="numeric" aria-label={copy.label} value={value} min={1} max={32} step={1} disabled={disabled} onChange={event=>onChange(event.currentTarget.value)} onKeyDown={event=>{if((event.ctrlKey||event.metaKey)&&event.code==='KeyS')return;event.stopPropagation();if(event.key==='Enter'){event.preventDefault();onConfirm();}else if(event.key==='Escape'){event.preventDefault();onCancel();}}}/></label>
  <p>{copy.hint}</p>
  {!invalid?<p data-subdivision-summary>{copy.segments}: {cuts+1} - {copy.vertices}: {count} / 256</p>:null}
 </div>;
}
