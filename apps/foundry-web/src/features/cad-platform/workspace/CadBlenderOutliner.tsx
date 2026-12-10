import {CAD_MODEL_OBJECT_NAME_MAX_LENGTH} from '../modeling/cadModelObjectName';
import {cadViewportAllSelection,cadViewportInvertSelection} from '../viewport/cadViewportSelection';
import {Button,Icon,InputGroup,type IconName} from '@blueprintjs/core';
import {useEffect,useId,useLayoutEffect,useReducer,useRef,useState,type KeyboardEvent,type ReactNode} from 'react';
import type {CadBlenderCopy} from '../i18n/cadBlenderCopy';
import type {CadBeginRename} from './cadRenameSession';
import type {CadViewportHideSelectionRequest} from '../viewport/useCadViewportObjectVisibility';
import {useCadRenameEditor} from './useCadRenameEditor';
import './CadBlenderWorkbench.css';

export type CadBlenderOutlinerItem={id:string;label:string;kind:string;detail?:string};
export type CadBlenderOutlinerProps={items:CadBlenderOutlinerItem[];selectedId:string;selectedIds?:readonly string[];onSelect:(id:string)=>void;onSelectionChange?:(ids:readonly string[],activeId:string)=>void;copy:CadBlenderCopy;disabled?:boolean;
  onRename?:(id:string,name:string)=>void;beginRename?:CadBeginRename;renameOwnerKey?:string;onDuplicate?:(id:string)=>void;onRemove?:(id:string)=>void;onDuplicateSelection?:(ids:readonly string[])=>void;onRemoveSelection?:(ids:readonly string[])=>void;hiddenIds?:readonly string[];onVisibility?:(id:string)=>void;onHideSelection?:(request:CadViewportHideSelectionRequest)=>void;onShowAll?:()=>void;headerControls?:ReactNode;trailingControls?:ReactNode};
function objectIcon(kind:string):IconName{return kind==='light'?'lightbulb':kind==='wall'?'build':kind==='slab'?'layers':kind==='sphere'?'globe':kind==='cylinder'?'database':kind==='cone'?'delta':kind==='profile_extrusion'?'polygon-filter':'cube';}

export function CadBlenderOutliner({items,selectedId,selectedIds,onSelect,onSelectionChange,copy,disabled=false,onRename,beginRename,renameOwnerKey,onDuplicate,onRemove,onDuplicateSelection,onRemoveSelection,hiddenIds=[],onVisibility,onHideSelection,onShowAll,headerControls,trailingControls}:CadBlenderOutlinerProps){
  const [query,setQuery]=useState(''),[expanded,setExpanded]=useState(true);
  const [showActiveRequest,requestShowActive]=useReducer((revision:number)=>revision+1,0);
  const consumedShowActive=useRef(0);
  const treeId=useId(),tree=useRef<HTMLDivElement>(null),renameInput=useRef<HTMLInputElement>(null);
  const rowIds=new Map(items.map((item,index)=>[item.id,`${treeId}-row-${index}`]));
  const activeRowId=rowIds.get(selectedId);
  const renameEditor=useCadRenameEditor({beginRename,onRename,ownerKey:renameOwnerKey,disabled,
    targetExists:id=>items.some(item=>item.id===id),maxLength:CAD_MODEL_OBJECT_NAME_MAX_LENGTH});
  const edit=renameEditor.editing,canRename=Boolean(beginRename||onRename);
  const normalized=query.normalize('NFKC').trim().toLocaleLowerCase();
  const shown=items.filter(item=>[item.label,item.id,item.kind].join(' ').normalize('NFKC').toLocaleLowerCase().includes(normalized));
  const validIds=new Set(items.map(item=>item.id)),selection=[...new Set((selectedIds??(selectedId?[selectedId]:[])).filter(id=>validIds.has(id)))];
  const selectedItems=new Set(selection),hiddenItems=new Set(hiddenIds);
  const selectionIntent=useRef<{ids:readonly string[];activeId:string}>();
  const [,commitSelectionIntent]=useReducer((revision:number)=>revision+1,0);
  // Several events may share one React commit. Chain their intents, then return
  // to the parent's accepted props, including when it rejects a requested change.
  const readSelection=()=>selectionIntent.current??{ids:selection,activeId:selectedId};
  const activeVisible=shown.some(item=>item.id===selectedId);
  const anchor=useRef(selectedId),lastEmitted=useRef<string>();
  const selectionContext=JSON.stringify([selection,selectedId]);
  useLayoutEffect(()=>{
    selectionIntent.current=undefined;
    if(lastEmitted.current!==selectionContext||!validIds.has(anchor.current))anchor.current=selectedId;
  });
  function emit(ids:readonly string[],activeId:string){
    const next=[...new Set(ids.filter(id=>validIds.has(id)))],active=validIds.has(activeId)?activeId:"";
    lastEmitted.current=JSON.stringify([next,active]);
    selectionIntent.current={ids:[...next],activeId:active};
    commitSelectionIntent();
    if(onSelectionChange)onSelectionChange(next,active);else onSelect(active);
  }
  function pick(item:CadBlenderOutlinerItem,event:{shiftKey?:boolean;ctrlKey?:boolean;metaKey?:boolean}={}){
    if(!onSelectionChange){anchor.current=item.id;onSelect(item.id);return;}
    const current=readSelection();
    if(event.shiftKey){
      const fallback=shown.findIndex(row=>row.id===current.activeId),start=shown.findIndex(row=>row.id===anchor.current),end=shown.findIndex(row=>row.id===item.id),from=start>=0?start:fallback>=0?fallback:end;
      const range=shown.slice(Math.min(from,end),Math.max(from,end)+1).map(row=>row.id);
      if(start<0)anchor.current=shown[from]?.id??item.id;
      emit(event.ctrlKey||event.metaKey?[...current.ids,...range]:range,item.id);
    }else if(event.ctrlKey||event.metaKey){anchor.current=item.id;emit(current.ids.includes(item.id)?current.ids.filter(id=>id!==item.id):[...current.ids,item.id],item.id);}
    else{anchor.current=item.id;emit([item.id],item.id);}
  }
  function duplicate(){
    const current=readSelection();
    if(disabled||!current.ids.length)return;
    if(onDuplicateSelection)onDuplicateSelection([...current.ids]);
    else if(onDuplicate){
      const target=current.ids.includes(current.activeId)?current.activeId:current.ids[0];
      if(target)onDuplicate(target);
    }
  }
  function remove(){
    const current=readSelection();
    if(disabled||!current.ids.length)return;
    if(onRemoveSelection)onRemoveSelection([...current.ids]);
    else if(onRemove){
      const target=current.ids.includes(current.activeId)?current.activeId:current.ids[0];
      if(target)onRemove(target);
    }
  }
  useEffect(()=>{if(edit){renameInput.current?.focus();renameInput.current?.select();}},[edit?.key]);
  useEffect(()=>{
    const explicit=consumedShowActive.current!==showActiveRequest;
    consumedShowActive.current=showActiveRequest;
    if(!expanded||!selectedId||!activeVisible)return;
    const active=activeRowId?document.getElementById(activeRowId):null;
    if(active&&tree.current?.contains(active)&&typeof active.scrollIntoView==='function')active.scrollIntoView({block:explicit?'center':'nearest',inline:'nearest'});
  },[selectedId,expanded,normalized,activeVisible,activeRowId,showActiveRequest]);
  function showActive(){
    if(!shown.some(item=>item.id===readSelection().activeId))return;
    setExpanded(true);
    requestShowActive();
  }
  function isShowActiveKey(event:KeyboardEvent<HTMLElement>){
    return (event.code==='Period'||event.code==='NumpadDecimal')&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&!event.shiftKey;
  }
  function collectionKeyDown(event:KeyboardEvent<HTMLButtonElement>){
    if(!isShowActiveKey(event)||event.nativeEvent.isComposing)return;
    event.preventDefault();event.stopPropagation();
    if(!event.repeat)showActive();
  }
  function rename(item:CadBlenderOutlinerItem){renameEditor.begin(item.id,item.label);}
  function select(item:CadBlenderOutlinerItem,event:{shiftKey?:boolean;ctrlKey?:boolean;metaKey?:boolean}){pick(item,event);tree.current?.focus({preventScroll:true});}
  function keyDown(event:KeyboardEvent<HTMLDivElement>){
    if(event.nativeEvent.isComposing)return;
    const target=event.target as Element;
    // The document owner still handles its explicit shortcuts and authorization.
    if(target.closest?.('button,a,[role="button"]')){
      if((event.ctrlKey||event.metaKey)&&['KeyS','KeyO','KeyN','KeyZ','Space'].includes(event.code))return;
      event.stopPropagation();return;
    }
    if(event.defaultPrevented)return;
    if(target.closest?.('input,textarea,select,[contenteditable="true"]'))return;
    const current=readSelection(),index=shown.findIndex(item=>item.id===current.activeId),selected=shown[index];
    function handled(){event.preventDefault();event.stopPropagation();}
    if(isShowActiveKey(event)){
      handled();if(!event.repeat)showActive();
    }else if(event.code==='KeyH'&&!event.ctrlKey&&!event.metaKey&&!event.shiftKey&&(event.altKey?onShowAll:onHideSelection)){
      handled();
      if(!event.repeat){
        if(event.altKey)onShowAll?.();
        else{
          const selected=new Set(current.ids);
          onHideSelection?.({ids:shown.filter(item=>selected.has(item.id)).map(item=>item.id),selectedIds:[...current.ids],activeId:current.activeId});
        }
      }
    }else if(event.ctrlKey&&!event.metaKey&&!event.shiftKey&&!event.altKey&&event.code==='KeyI'){
      handled();
      if(!event.repeat){
        const next=cadViewportInvertSelection(current.ids,shown.map(item=>item.id),current.activeId,items.map(item=>item.id));
        anchor.current=next.ids[0]??'';emit(next.ids,next.activeId);
      }
    }else if(!event.ctrlKey&&!event.metaKey&&!event.shiftKey&&event.key.toLowerCase()==='a'){
      handled();
      if(!event.repeat){
        const next=cadViewportAllSelection(shown.map(item=>item.id),current.activeId,event.altKey,current.ids,items.map(item=>item.id));
        anchor.current=event.altKey?'':shown[0]?.id??'';
        emit(next.ids,next.activeId);
      }
    }else if(!event.altKey&&(event.key==='ArrowDown'||event.key==='ArrowUp')){
      handled();setExpanded(true);const next=event.key==='ArrowDown'?Math.min(shown.length-1,index+1):Math.max(0,index-1);if(shown[next])pick(shown[next],{shiftKey:event.shiftKey,ctrlKey:event.shiftKey&&event.ctrlKey,metaKey:event.shiftKey&&event.metaKey});
    }else if(!event.altKey&&(event.key==='Home'||event.key==='End')){
      handled();const next=event.key==='Home'?shown[0]:shown.at(-1);if(next)pick(next,{shiftKey:event.shiftKey,ctrlKey:event.shiftKey&&event.ctrlKey,metaKey:event.shiftKey&&event.metaKey});
    }else if(event.key==='ArrowLeft'){handled();setExpanded(false);}
    else if(event.key==='ArrowRight'){handled();setExpanded(true);}
    else if(event.key===' '&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&onSelectionChange){handled();const next=selected??shown[0];if(next)pick(next,{ctrlKey:true});}
    else if(event.key==='F2'&&selected&&canRename&&!disabled){handled();rename(selected);}
    else if((event.key==='Delete'&&event.code!=='NumpadDecimal'||event.code==='KeyX')&&(onRemoveSelection||onRemove)&&!event.ctrlKey&&!event.metaKey&&!event.altKey){handled();remove();}
    else if(event.shiftKey&&event.code==='KeyD'&&(onDuplicateSelection||onDuplicate)&&!event.ctrlKey&&!event.metaKey&&!event.altKey){handled();duplicate();}
  }
  return <div className="cad-blender-outliner">
    <div className="cad-blender-outliner-search cad-native-browser-header" role="toolbar" aria-label={copy.outliner}>{headerControls}<InputGroup small leftIcon="search" value={query} onChange={event=>setQuery(event.currentTarget.value)} placeholder={copy.outlinerSearch} aria-label={copy.outlinerSearch} rightElement={query?<Button minimal small icon="cross" aria-label={copy.filter} onClick={()=>setQuery('')}/>:undefined}/>{trailingControls}</div>
    <button type="button" className="cad-blender-collection" title={copy.outlinerNavigationHint} onKeyDown={collectionKeyDown} aria-expanded={expanded} aria-controls={treeId} onClick={()=>setExpanded(value=>!value)}><Icon icon={expanded?'chevron-down':'chevron-right'} size={12}/><Icon icon="folder-close" size={14}/><span>{copy.outliner}</span><small title={onSelectionChange?copy.outlinerSelectionHint:undefined}>{items.length}</small></button>
    <div ref={tree} id={treeId} className={`cad-blender-object-tree${shown.length>100?' cad-blender-object-tree-large':''}`} role="tree" aria-label={copy.outliner} aria-description={[onSelectionChange?copy.outlinerSelectionHint:undefined,copy.outlinerNavigationHint,onHideSelection&&onShowAll?copy.outlinerVisibilityHint:undefined].filter(Boolean).join(' · ')} aria-multiselectable={Boolean(onSelectionChange||selectedIds)} aria-activedescendant={expanded&&activeVisible?activeRowId:undefined} tabIndex={0} onKeyDown={keyDown} hidden={!expanded}>
      {shown.map(item=><div key={item.id} id={rowIds.get(item.id)} role="treeitem" aria-current={item.id===selectedId?"true":undefined} aria-selected={selectedItems.has(item.id)} aria-label={item.label} className={`cad-blender-object-row${selectedItems.has(item.id)?' is-selected':''}${item.id===selectedId?' is-active':''}${item.id===selectedId&&!selectedItems.has(item.id)?' is-active-unselected':''}${hiddenItems.has(item.id)?' is-hidden':''}`} onClick={event=>select(item,event)} onDoubleClick={event=>{if((event.target as Element).closest?.('button,a,[role="button"],input,textarea,select,[contenteditable="true"]')){event.stopPropagation();return;}rename(item);}}>
        <Icon icon={objectIcon(item.kind)} size={14}/>
        {edit?.id===item.id?<InputGroup key={edit.key} inputRef={renameInput} disabled={disabled} small className="cad-blender-object-name-input" aria-label={copy.rename} value={edit.text} maxLength={CAD_MODEL_OBJECT_NAME_MAX_LENGTH} onChange={event=>renameEditor.change(edit.token,event.currentTarget.value)} onClick={event=>event.stopPropagation()} onBlur={()=>renameEditor.finish(edit.token)} onKeyDown={event=>{if((event.ctrlKey||event.metaKey)&&event.code==='KeyS')return;event.stopPropagation();if(event.key==='Enter'){event.preventDefault();if(!event.repeat&&renameEditor.finish(edit.token))tree.current?.focus();}else if(event.key==='Escape'){event.preventDefault();renameEditor.cancel(edit.token);tree.current?.focus();}}}/>:<span className="cad-blender-object-name" title={item.detail??item.id}>{item.label}</span>}
        {onVisibility?<Button minimal small icon={hiddenItems.has(item.id)?'eye-off':'eye-open'} aria-label={`${hiddenItems.has(item.id)?copy.visible:copy.hidden}: ${item.label}`} aria-pressed={!hiddenItems.has(item.id)} onClick={event=>{event.stopPropagation();onVisibility(item.id);}}/>:null}
      </div>)}
      {!shown.length?<p className="cad-blender-outliner-empty">{!items.length&&!normalized?<><span>{copy.emptyScene}</span>{!disabled?<small>{copy.addHint}</small>:null}</>:copy.noObjects}</p>:null}
    </div>
    {(selection.length>0||validIds.has(selectedId))&&(canRename||onDuplicate||onRemove||onDuplicateSelection||onRemoveSelection)?<div className="cad-blender-outliner-actions">
      {canRename?<Button minimal small icon="edit" title={`${copy.rename} · F2`} aria-label={copy.rename} disabled={disabled||!items.some(item=>item.id===selectedId)} onClick={()=>{const item=items.find(item=>item.id===selectedId);if(item)rename(item);}}/>:null}
      {onDuplicateSelection||onDuplicate?<Button minimal small icon="duplicate" title={`${copy.duplicate} · Shift D`} aria-label={copy.duplicate} disabled={disabled||!selection.length} onClick={duplicate}/>:null}
      {onRemoveSelection||onRemove?<Button minimal small icon="trash" title={`${copy.remove} · Delete`} aria-label={copy.remove} disabled={disabled||!selection.length} onClick={remove}/>:null}
    </div>:null}
  </div>;
}
