import {Button} from '@blueprintjs/core';
import {cadDraftSlideCopy} from './cadDraftSlideCopy';
import type {CadDraftSlideOptions} from './cadDraftVertexSlide';
export function CadDraftSlideControls({value,locale,disabled,onChange}:{value:CadDraftSlideOptions;locale:string;disabled:boolean;onChange:(next:CadDraftSlideOptions)=>void}){
 const copy=cadDraftSlideCopy(locale,value.edgeMode);
 return <div className="cad-draft-vertex-buttons" aria-label={copy.title}>
  <Button small text={copy.even+' · E'} active={value.even} disabled={disabled} onClick={()=>onChange({...value,even:!value.even})}/>
  <Button small text={copy.flip+' · F'} active={Boolean(value.edgeMode&&value.flipped)} disabled={disabled||Boolean(value.edgeMode&&!value.even)} onClick={()=>onChange(value.edgeMode?{...value,flipped:!value.flipped}:{...value,side:value.side==='next'?'previous':'next'})}/>
  <Button small text={copy.clamp+' · C'} active={value.clamp} disabled={disabled} onClick={()=>onChange({...value,clamp:!value.clamp})}/>
 </div>;
}
