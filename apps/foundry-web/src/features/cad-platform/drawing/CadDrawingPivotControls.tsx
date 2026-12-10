import {CadStablePopover as Popover} from '../viewport/CadStablePopover';
import {CadStablePopoverButton} from '../viewport/CadStablePopoverButton';
import {Button,InputGroup,Menu,MenuItem} from '@blueprintjs/core';
import {useEffect,useState} from 'react';
import {cadParseLengthMetres} from '../modeling/cadLengthInput';
import type {CadDrawingPoint} from './cadDrawingDocument';
import type {CadDrawingPivotMode} from './cadDrawingPivot';

export type CadDrawingPivotControlsProps={
 cursor:CadDrawingPoint;pivotMode:CadDrawingPivotMode;displayUnit?:'m'|'cm'|'mm';locale?:string;disabled?:boolean;
 pivotOpen:boolean;snapOpen:boolean;onPivotOpenChange:(open:boolean)=>void;onSnapOpenChange:(open:boolean)=>void;
 onPivotModeChange:(mode:CadDrawingPivotMode)=>boolean|void;onCursorChange:(point:CadDrawingPoint)=>boolean|void;
 onCommand:(action:'cursor-selection'|'cursor-origin'|'selection-cursor')=>void;canCursorToSelection:boolean;canSelectionToCursor:boolean;
};
const modes:CadDrawingPivotMode[]=['geometry','bounds','active','cursor','individual'];
export function CadDrawingPivotControls(p:CadDrawingPivotControlsProps){
 const zh=p.locale?.startsWith('zh')??true,t=(cn:string,en:string)=>zh?cn:en,unit=p.displayUnit??'m',factor=unit==='mm'?1000:unit==='cm'?100:1;
 const labels:Record<CadDrawingPivotMode,string>=zh?{geometry:'几何中点',bounds:'包围盒中心',active:'活动元素',cursor:'二维游标',individual:'各自中心'}:{geometry:'Geometry median',bounds:'Bounds center',active:'Active element',cursor:'2D cursor',individual:'Individual centers'};
 const [fields,setFields]=useState(()=>p.cursor.map(value=>String(value*factor))),[error,setError]=useState('');
 useEffect(()=>{setFields(p.cursor.map(value=>String(value*factor)));setError('');},[p.cursor[0],p.cursor[1],unit]);
 const values=fields.map(value=>cadParseLengthMetres(/(?:mm|cm|m)\b/u.test(value)?value:`${value} ${unit}`));
 const valid=values.length===2&&values.every(value=>value!==null),apply=()=>{if(p.disabled||!valid)return;try{const point:CadDrawingPoint=fields.every((value,i)=>value===String(p.cursor[i]!*factor))?[...p.cursor]:[values[0]!,values[1]!];if(p.onCursorChange(point)===false){setError(t('游标修改未被接受，输入已保留。','Cursor change was not accepted; input retained.'));return;}setError('');}catch(e){setError(e instanceof Error?e.message:String(e));}};
 const command=(action:'cursor-selection'|'cursor-origin'|'selection-cursor')=>{p.onCommand(action);p.onSnapOpenChange(false);};
 return <div className="cad-drawing-pivot-controls" onKeyDown={event=>{if(!((event.ctrlKey||event.metaKey)&&event.code==='KeyS')&&(p.pivotOpen||p.snapOpen||(event.target as Element).closest('input,textarea,select,[contenteditable="true"]')))event.stopPropagation();}}>
  <Popover placement="bottom" isOpen={p.pivotOpen} onInteraction={p.onPivotOpenChange} content={<Menu className="cad-drawing-pivot-menu" aria-label={t('变换枢轴','Transform pivot')}>
   {modes.map(mode=><MenuItem key={mode} text={labels[mode]} active={p.pivotMode===mode} disabled={p.disabled} onClick={()=>{if(p.onPivotModeChange(mode)!==false)p.onPivotOpenChange(false);}}/>)}
  </Menu>} renderTarget={targetProps=><CadStablePopoverButton targetProps={targetProps} buttonProps={{small:true,minimal:true,disabled:p.disabled,'aria-label':t('\u53d8\u6362\u67a2\u8f74','Transform pivot'),title:`${t('\u53d8\u6362\u67a2\u8f74','Transform pivot')}: ${labels[p.pivotMode]} \u00b7 .`,rightIcon:'caret-down',text:<span className="cad-drawing-pivot-mode">{labels[p.pivotMode]}</span>}}/>}/>
  <Popover placement="bottom" isOpen={p.snapOpen} onInteraction={p.onSnapOpenChange} content={<div className="cad-drawing-cursor-panel" style={{width:300,maxWidth:'calc(100vw - 24px)',padding:10,color:'#344251',background:'#f4f6f8',fontSize:12}}>
   <strong style={{color:'inherit'}}>{t('二维游标（局部坐标）','2D cursor (local coordinates)')}</strong>
   <form onSubmit={event=>{event.preventDefault();apply();}}>{(['X','Y'] as const).map((axis,index)=><label className="cad-drawing-field" style={{color:'inherit'}} key={axis}><span style={{color:'inherit'}}>{axis}</span><InputGroup small aria-label={`${t('游标','Cursor')} ${axis}`} value={fields[index]} disabled={p.disabled} intent={values[index]===null?'danger':'none'} rightElement={<span className="cad-drawing-unit">{unit}</span>} onChange={event=>{const value=event.target.value;setFields(previous=>previous.map((old,i)=>i===index?value:old));setError('');}}/></label>)}
    <Button small type="submit" text={t('应用游标','Apply cursor')} disabled={p.disabled||!valid}/>
    {!valid&&<p role="alert">{t('请输入界内的有效坐标，可使用 m、cm、mm。','Enter valid coordinates within the drawing bounds; m, cm and mm are accepted.')}</p>}
   </form>
   <Menu><MenuItem text={t('游标到所选','Cursor to selection')} disabled={p.disabled||!p.canCursorToSelection} onClick={()=>command('cursor-selection')}/><MenuItem text={t('游标到绘图原点','Cursor to drawing origin')} disabled={p.disabled} onClick={()=>command('cursor-origin')}/><MenuItem text={t('所选到游标（保留偏移）','Selection to cursor (keep offset)')} disabled={p.disabled||!p.canSelectionToCursor} onClick={()=>command('selection-cursor')}/></Menu>
   <p style={{color:'#627180'}}>{t('Shift + 右键放置游标；游标不参与量测。各自中心使用图元几何中心。','Shift + RMB places the cursor. It is excluded from measurements. Individual centers use entity geometry.')}</p>
   {error&&<p role="alert">{error}</p>}
  </div>} renderTarget={targetProps=><CadStablePopoverButton targetProps={targetProps} buttonProps={{small:true,minimal:true,disabled:p.disabled,icon:'locate','aria-label':t('\u4e8c\u7ef4\u6e38\u6807\u4e0e\u5438\u9644','2D cursor and snapping'),title:t('\u4e8c\u7ef4\u6e38\u6807\u4e0e\u5438\u9644 \u00b7 Shift S','2D cursor and snapping \u00b7 Shift S')}}/>}/>
 </div>;
}
