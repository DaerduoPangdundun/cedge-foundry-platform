import "../../../styles/vendor/blueprint-deferred-forms.scss";
import {useRef,useState} from 'react';
import {Button,Callout,Dialog,DialogBody,DialogFooter,FormGroup,TextArea} from '@blueprintjs/core';
import {CadDrawingLengthField} from './CadDrawingProperties';
import {cadParseLengthMetres} from '../modeling/cadLengthInput';

export type CadDrawingTextDialogProps={initialText?:string;height:number;unit:'m'|'cm'|'mm';locale:string;onClose:()=>void;onApply:(text:string,height:number)=>boolean};
/** A detached creation draft. The workspace owns authority and the single
 * accepted document transaction, while rejected writes retain this input. */
export function CadDrawingTextDialog({initialText,height:initialHeight,unit,locale,onClose,onApply}:CadDrawingTextDialogProps){
 const [text,setText]=useState(initialText??''),[height,setHeight]=useState(initialHeight),[error,setError]=useState(''),composing=useRef(false),heightInput=useRef<HTMLInputElement>(null);
 const zh=locale.startsWith('zh'),t=(cn:string,en:string)=>zh?cn:en;
 const apply=()=>{
  if(composing.current)return;
  if(!text.trim()){setError(t('\u8bf7\u8f93\u5165\u6587\u5b57\u5185\u5bb9','Enter text content'));return;}
  const input=heightInput.current?.value??'',parsed=cadParseLengthMetres(/(?:mm|cm|m)\b/u.test(input)?input:`${input} ${unit}`);
  if(parsed===null||parsed<=0){setError(t('\u8bf7\u8f93\u5165\u6709\u6548\u7684\u6b63\u5b57\u9ad8','Enter a valid positive text height'));return;}
  if(!onApply(text,parsed))setError(t('\u6587\u5b57\u672a\u88ab\u63a5\u53d7\uff0c\u8349\u7a3f\u5df2\u4fdd\u7559\uff0c\u53ef\u91cd\u8bd5\u3002','Text was not accepted. Your draft is retained for retry.'));
 };
 return <Dialog isOpen title={initialText!==undefined?t('编辑文字','Edit text'):t('\u6dfb\u52a0\u6587\u5b57','Add text')} onClose={onClose} canOutsideClickClose={false} canEscapeKeyClose={false} style={{width:'min(460px, calc(100vw - 24px))'}}>
  <div onKeyDown={event=>{event.stopPropagation();if(event.nativeEvent.isComposing||event.nativeEvent.keyCode===229||composing.current)return;if(event.key==='Enter'&&(event.ctrlKey||event.metaKey)){event.preventDefault();apply();}else if(event.key==='Escape'){event.preventDefault();onClose();}}} onKeyUp={event=>event.stopPropagation()}>
   <DialogBody><FormGroup label={t('\u5185\u5bb9','Content')} labelFor="cad-new-text-content"><TextArea autoFocus id="cad-new-text-content" aria-label={t('\u5185\u5bb9','Content')} value={text} fill rows={5} onChange={event=>{setText(event.target.value);setError('');}} onCompositionStart={()=>{composing.current=true;}} onCompositionEnd={()=>{composing.current=false;}}/></FormGroup>
    <CadDrawingLengthField inputRef={heightInput} label={t('\u5b57\u9ad8','Text height')} value={height} unit={unit} onCommit={value=>{if(!Number.isFinite(value)||value<=0)return false;setHeight(value);return true;}}/>
    {error&&<Callout intent="danger" style={{marginTop:12}}>{error}</Callout>}
   </DialogBody>
   <DialogFooter actions={<><Button text={t('\u53d6\u6d88','Cancel')} onClick={onClose}/><Button intent="primary" text={initialText!==undefined?t('应用','Apply'):t('\u521b\u5efa','Create')} onClick={apply}/></>}/>
  </div>
 </Dialog>;
}
