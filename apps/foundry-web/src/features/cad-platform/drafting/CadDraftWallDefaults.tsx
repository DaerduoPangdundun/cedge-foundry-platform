import "../../../styles/vendor/blueprint-deferred-forms.scss";
import {Button,FormGroup,InputGroup,Popover} from '@blueprintjs/core';
import {useId,useState} from 'react';
import {cadWallDimensionValid,type CadDraftWallDefaults as WallDefaults} from '../modeling/cadDraftShape';
import {cadParseLengthMetres} from '../modeling/cadLengthInput';

export function CadDraftWallDefaults({locale,value,disabled,onApply}:{locale:string;value:WallDefaults;disabled:boolean;onApply:(value:WallDefaults)=>void}){
 const zh=locale.startsWith('zh'),label=zh?'新墙参数':'Wall defaults';
 const id=useId();
 const [open,setOpen]=useState(false);
 const [height,setHeight]=useState(''),[thickness,setThickness]=useState('');
 const heightM=cadParseLengthMetres(height),thicknessM=cadParseLengthMetres(thickness);
 const valid=cadWallDimensionValid(heightM)&&cadWallDimensionValid(thicknessM);
 return <Popover isOpen={open&&!disabled} onInteraction={next=>{
  if(next&&!open){setHeight(String(value.height));setThickness(String(value.thickness));}
  setOpen(next);
 }} content={<form className="cad-draft-wall-defaults" onSubmit={event=>{
  event.preventDefault();
  if(!disabled&&valid){onApply({height:heightM,thickness:thicknessM});setOpen(false);}
 }}>
  <FormGroup label={zh?'新墙高度':'New wall height'} labelFor={`${id}-height`}>
   <InputGroup small id={`${id}-height`} value={height} onChange={event=>setHeight(event.currentTarget.value)}/>
  </FormGroup>
  <FormGroup label={zh?'新墙厚度':'New wall thickness'} labelFor={`${id}-thickness`}>
   <InputGroup small id={`${id}-thickness`} value={thickness} onChange={event=>setThickness(event.currentTarget.value)}/>
  </FormGroup>
  <p>{zh?'支持 m、cm、mm，无单位时按米。':'Use m, cm or mm. Bare values are metres.'}</p>
  <Button small type="submit" intent="primary" disabled={!valid||disabled} text={zh?'应用参数':'Apply wall defaults'}/>
 </form>}>
  <Button className="cad-draft-header-labelled" small minimal disabled={disabled} icon="cog" text={label} aria-label={label} title={`${label} · ${value.height} × ${value.thickness} m`}/>
 </Popover>;
}
