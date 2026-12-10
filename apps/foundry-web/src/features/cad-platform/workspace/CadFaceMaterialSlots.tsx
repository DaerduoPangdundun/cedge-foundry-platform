import {Button,HTMLSelect} from '@blueprintjs/core';
import {useState} from 'react';
import type {CadFaceLayout} from '#shared/cad-model-preview';
import type {CadMaterialLibrary} from '../materials/cadMaterialLibrary';
import {cadFaceAssignments,type CadFaceMaterialEdit,type CadFaceMaterialSlots,type CadFaceSelection} from '../modeling/cadModelFaceMaterials';
import {CadBlenderPropertyPanel} from './CadBlenderProperties';

export type CadFaceMaterialPanel={
  id:string; layout:CadFaceLayout; slots?:CadFaceMaterialSlots; selection?:CadFaceSelection; enabled:boolean;
  onToggle:()=>void; onEdit:(edit:CadFaceMaterialEdit)=>boolean; onSelect:(faces:readonly number[])=>void;
};

export function CadFaceMaterialSlotsPanel({zh,library,panel}: {
  zh:boolean;library?:CadMaterialLibrary;panel:CadFaceMaterialPanel;
}) {
  const [active,setActive]=useState('');
  const [candidate,setCandidate]=useState('');
  const {id,layout,slots,selection,enabled,onToggle,onEdit,onSelect}=panel;
  const names=library?.materials??{};
  const available=Object.values(names).filter(item=>!slots?.slots.includes(item.id));
  const current=slots?.slots.includes(active)?active:'';
  const adding=available.some(item=>item.id===candidate)?candidate:'';
  const selected=selection?.faces??[];
  const faceMaterials=cadFaceAssignments(slots,layout);
  const local=(cn:string,en:string)=>zh?cn:en;
  return <CadBlenderPropertyPanel title={local('材质槽','Material slots')} icon="layers">
    <Button small icon="select" active={Boolean(selection)} aria-pressed={Boolean(selection)}
      disabled={!enabled} text={local('面选择','Face selection')} onClick={onToggle}/>
    {selection&&<p className="cad-material-selection" role="status">{local(`已选 ${selected.length} / ${layout.ends.length} 个面`,
      `${selected.length} / ${layout.ends.length} faces selected`)}</p>}
    <label className="cad-scene-field"><span>{local('当前材质槽','Active material slot')}</span>
      <HTMLSelect fill aria-label={local('当前材质槽','Active material slot')} value={current}
        options={[{value:'',label:local('对象默认材质','Object default material')},
          ...(slots?.slots??[]).map(value=>({value,label:names[value]?.name??value}))]} onChange={event=>setActive(event.currentTarget.value)}/>
    </label>
    {available.length>0&&<label className="cad-scene-field"><span>{local('可添加的材质','Available materials')}</span>
      <HTMLSelect fill aria-label={local('可添加的材质','Available materials')} value={adding}
        options={[{value:'',label:local('选择材质','Choose material')},...available.map(item=>({value:item.id,label:item.name}))]}
        onChange={event=>setCandidate(event.currentTarget.value)}/>
    </label>}
    <div className="cad-material-actions">
      {available.length>0&&<Button small icon="add" text={local('添加槽','Add slot')} disabled={!enabled||!adding}
        onClick={()=>{if(onEdit({id,stamp:layout.stamp,kind:'add',materialId:adding})){setActive(adding);setCandidate('');}}}/>}
      {current&&<Button small minimal icon="remove" text={local('删除槽','Remove slot')} disabled={!enabled}
        onClick={()=>{if(onEdit({id,stamp:layout.stamp,kind:'remove',materialId:current}))setActive('');}}/>}
    </div>
    {selection&&<div className="cad-material-actions">
      <Button small intent="primary" text={local('分配到选中面','Assign to selected faces')} disabled={!enabled||!selected.length}
        onClick={()=>onEdit({id,stamp:layout.stamp,kind:'assign',materialId:current||null,faces:selected})}/>
      <Button small minimal text={local('选中本槽的面','Select faces in slot')} disabled={!enabled}
        onClick={()=>onSelect(layout.ends.flatMap((_,index)=>(faceMaterials?.[index]??'')===current?[index]:[]))}/>
    </div>}
  </CadBlenderPropertyPanel>;
}
