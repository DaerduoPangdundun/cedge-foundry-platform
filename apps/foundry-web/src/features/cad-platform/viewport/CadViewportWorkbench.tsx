import {cadRunViewportAction} from './cadRunViewportAction';
import {cadTransformGizmoCopy} from '../i18n/cadTransformGizmoCopy';
import {cad3dCursorCopy} from '../i18n/cad3dCursorCopy';
import {CadViewerMenuPopover} from './CadViewerMenuPopover';
import {useCadWorkbenchSearchFocus} from './useCadWorkbenchSearchFocus';
import {useCadWorkbenchSearchDispatch} from './useCadWorkbenchSearchDispatch';
import {CadStablePopover as Popover} from './CadStablePopover';
import {CadStablePopoverButton} from './CadStablePopoverButton';
import {CadPointerIcon} from './CadPointerIcon';
import {CadBoxSelectIcon} from './CadBoxSelectIcon';
import {Button,Dialog,InputGroup,Menu,MenuDivider,MenuItem,type IconName} from '@blueprintjs/core';
import {useEffect,useId,useRef,useState,type ReactNode} from 'react';
import type {CadViewportControls} from './useCadViewportControls';
import type {CadViewportCopy} from '../i18n/cadViewportCopy';
import type {CadBlenderCopy} from '../i18n/cadBlenderCopy';
import {cadEditorCopy} from '../i18n/cadEditorCopy';
import {cadViewportBoxCopy} from '../i18n/cadViewportBoxCopy';
import '../workspace/CadBlenderWorkbench.css';

export type CadWorkbenchMenu='file'|'edit'|'add'|'object'|'view'|'analyze';
export type CadWorkbenchAction={id:string;label:string;group:string;run:()=>void;disabled?:boolean;reason?:string;shortcut?:string;keywords?:string[];aliases?:readonly string[];icon?:IconName;menu?:CadWorkbenchMenu;
  afterSearchClose?: { isCurrent: () => boolean };
  focusAfterClose?: boolean;
};
const actionShortcuts:Record<string,string>={undo:'Ctrl Z',redo:'Ctrl Shift Z',remove:'X / Delete',duplicate:'Shift D',rename:'F2',fit:'Home',frame:'Numpad .',front:'Numpad 1',right:'Numpad 3',top:'Numpad 7',back:'Ctrl Numpad 1',left:'Ctrl Numpad 3',bottom:'Ctrl Numpad 7',projection:'Numpad 5',local:'Numpad /',toolbar:'T',properties:'N'};
export function cadActionShortcut(action:CadWorkbenchAction){return action.shortcut??actionShortcuts[action.id];}
export function cadSearchActions(actions:CadWorkbenchAction[],query:string){
  const normalized=query.normalize('NFKC').trim().toLocaleLowerCase(),terms=normalized.split(/\s+/).filter(Boolean);
  const exact=normalized?actions.filter(action=>action.aliases?.some(alias=>alias.normalize('NFKC').toLocaleLowerCase()===normalized)):[];
  // A disabled exact command remains the only match: Enter must never execute an unrelated enabled substring result.
  if(exact.length)return exact;
  return actions.filter(action=>{const text=[action.label,action.group,action.id,...(action.keywords??[]),...(action.aliases??[])].join(' ').normalize('NFKC').toLocaleLowerCase();return terms.every(term=>text.includes(term));});
}
export function cadActionMenu(action:CadWorkbenchAction):CadWorkbenchMenu{
  if(action.menu)return action.menu;
  if(/^(open|upload|save|export(?:-|$))/.test(action.id))return 'file';
  if(/^(undo|redo)$/.test(action.id))return 'edit';
  if(/^(room|source|wall|slab|profile_extrusion|cube|sphere|cylinder|cone|torus|add(?:-|$))/.test(action.id))return 'add';
  if(/^(remove|delete|duplicate|rename|generate|transform|move|rotate|scale|select(?:-|$))/.test(action.id))return 'object';
  if(/^(fit|frame|isometric|top|front|right|back|left|bottom|projection|local|toolbar|properties|solid|wire|theme|grid|axes|reset-layout)$/.test(action.id))return 'view';
  return 'analyze';
}
export type CadBlenderLayoutOption={id:string;label:string;active:boolean;onSelect:()=>void};
export function CadBlenderMenus({actions,controls,copy,mode,addOpen,onAddOpenChange,layoutOptions}:{actions:CadWorkbenchAction[];controls:CadViewportControls;copy:CadBlenderCopy;mode:string;addOpen?:boolean;onAddOpenChange?:(open:boolean)=>void;layoutOptions?:CadBlenderLayoutOption[]}){
  const menus:[CadWorkbenchMenu,string][]=[['file',copy.fileMenu],['edit',copy.editMenu],['add',copy.add],['object',copy.object],['view',copy.viewMenu],['analyze',copy.analyzeMenu]];
  const [localAddOpen,setLocalAddOpen]=useState(false);
  return <nav className="cad-blender-menu" aria-label={copy.layout}>
    <div className="cad-blender-menu-actions">
    {menus.map(([id,label])=>{const items=actions.filter(action=>cadActionMenu(action)===id);if(!items.length)return null;return <CadViewerMenuPopover key={id} captureFocusLease={controls.captureFocusLease} isFocusOwnerCurrent={controls.isFocusOwnerCurrent} placement="bottom-start" isOpen={id==='add'?addOpen??localAddOpen:undefined} onInteraction={id==='add'?(open=>{setLocalAddOpen(open);onAddOpenChange?.(open);}):undefined} popoverClassName={controls.appearance==='dark'?'bp6-dark':''} renderContent={run=><Menu className="cad-blender-command-menu">{items.flatMap((action,index)=>[
      ...(index===0||items[index-1].group!==action.group?[<MenuDivider key={`${action.id}-group`} title={action.group}/>]:[]),
      <MenuItem key={action.id} text={action.label} icon={action.icon} label={cadActionShortcut(action)} disabled={action.disabled} title={action.reason} onClick={()=>{if(action.disabled)return;run(action);if(id==='add'){setLocalAddOpen(false);onAddOpenChange?.(false);}}}/>
    ])}</Menu>} renderTarget={targetProps=><CadStablePopoverButton targetProps={targetProps} buttonProps={{minimal:true,small:true,text:label,title:id==='add'?`${label} · Shift A`:label,'aria-label':label,'aria-haspopup':'menu'}}/>}/>;})}
    </div>
    <div className="cad-blender-menu-end">
      <span className="cad-blender-mode">{layoutOptions?.length?mode:`${copy.layout} · ${mode}`}</span><Button minimal small icon="search" title={`${copy.search} · F3`} aria-label={copy.search} onClick={()=>controls.setSearchOpen(true)}/>
      {layoutOptions?.length?<Popover placement="bottom-end" popoverClassName={controls.appearance==='dark'?'bp6-dark':''} content={<Menu>{layoutOptions.map(option=><MenuItem key={option.id} text={option.label} active={option.active} icon={option.active?'tick':'blank'} onClick={option.onSelect}/>)}</Menu>} renderTarget={targetProps=><CadStablePopoverButton targetProps={targetProps} buttonProps={{minimal:true,small:true,text:copy.layout,rightIcon:'caret-down','aria-label':copy.layout,'aria-haspopup':'menu'}}/>}/>:null}
    </div>
  </nav>;
}
export function CadBlenderTools({controls:c,copy,bcopy,canTransform}:{controls:CadViewportControls;copy:CadViewportCopy;bcopy:CadBlenderCopy;canTransform?:boolean}){
  if(!c.showToolbar)return null;
  const gizmo=cadTransformGizmoCopy(bcopy.locale);
  return <div className="cad-blender-tools" role="toolbar" aria-label={bcopy.toolbar}>{(['select','orbit','pan'] as const).map(tool=><Button key={tool} minimal icon={tool==='select'?<CadPointerIcon/>:tool==='orbit'?'refresh':'move'} aria-label={copy[tool]} title={copy[tool]} active={c.tool===tool} aria-pressed={c.tool===tool} onClick={event=>{cadRunViewportAction(c,event.currentTarget,()=>c.setTool(tool));}}/>)}
    {c.cursorEnabled?<Button minimal icon="locate" title={cad3dCursorCopy(bcopy.locale).placementHint} aria-label={cad3dCursorCopy(bcopy.locale).toolLabel} active={c.tool==='cursor'} aria-pressed={c.tool==='cursor'} onClick={event=>{cadRunViewportAction(c,event.currentTarget,()=>c.setTool('cursor'));}}/>:null}
    <Button minimal icon={<CadBoxSelectIcon/>} title={cadViewportBoxCopy(bcopy.locale).toolbarHint} aria-label={cadViewportBoxCopy(bcopy.locale).title} active={c.tool==='box-select'} aria-pressed={c.tool==='box-select'} onClick={event=>{cadRunViewportAction(c,event.currentTarget,()=>c.setTool('box-select'));}}/>
    {canTransform!==undefined?<><span/>{(['translate','rotate','scale'] as const).map((kind,index)=><Button key={kind} minimal icon={kind==='translate'?'move':kind==='rotate'?'refresh':'fullscreen'} title={gizmo.hint.replace('{label}',gizmo[kind]).replace('{key}',['G','R','S'][index]!)} aria-label={gizmo[kind]} aria-pressed={c.tool===kind} active={c.tool===kind} disabled={!canTransform||!c.transformToolsEnabled} onClick={event=>{cadRunViewportAction(c,event.currentTarget,()=>c.setTool(kind));}}/>)}</>:null}
    <span/><Button minimal icon="zoom-in" title={copy.zoomIn} aria-label={copy.zoomIn} onClick={event=>{cadRunViewportAction(c,event.currentTarget,()=>c.send('zoom-in'));}}/><Button minimal icon="zoom-out" title={copy.zoomOut} aria-label={copy.zoomOut} onClick={event=>{cadRunViewportAction(c,event.currentTarget,()=>c.send('zoom-out'));}}/>
  </div>;
}
export function CadBlenderSearch({controls:c,copy,actions,onClosed}:{controls:CadViewportControls;copy:CadBlenderCopy;actions:CadWorkbenchAction[];onClosed?:()=>void}){
  const [query,setQuery]=useState(''),[active,setActive]=useState(0),listId=useId(),input=useRef<HTMLInputElement>(null);
  const composing=useRef(false);
  const shown=cadSearchActions(actions,query),enabled=shown.filter(action=>!action.disabled),selected=enabled[Math.min(active,Math.max(0,enabled.length-1))];
  useEffect(()=>{composing.current=false;if(c.searchOpen){setQuery('');setActive(0);}},[c.searchOpen]);
  const focus = useCadWorkbenchSearchFocus(c.searchOpen, {captureFocusLease:c.captureFocusLease,isFocusOwnerCurrent:c.isFocusOwnerCurrent,input:()=>input.current});
  const dispatch = useCadWorkbenchSearchDispatch(c.searchOpen, actions, ()=>{focus.onClosed();onClosed?.();}, {allowOrdinary:true,isCurrent:focus.isCurrent,onDispatched:focus.onDispatched});
  function run(action: CadWorkbenchAction | undefined) {
    if (!action || action.disabled) return;
    if (dispatch.queue(action)) {
      focus.onCommand();
      c.setSearchOpen(false);
    }
  }
  return <Dialog shouldReturnFocusOnClose={false} onOpening={focus.onOpening} onOpened={focus.onOpened} isOpen={c.searchOpen} onClose={()=>c.setSearchOpen(false)} onClosed={dispatch.onClosed} title={copy.search} className={`cad-blender-search${c.appearance==='dark'?' bp6-dark':''}`} canOutsideClickClose>
    <InputGroup inputRef={input} leftIcon="search" role="combobox" aria-expanded={c.searchOpen} aria-controls={listId} aria-activedescendant={selected?`${listId}-${selected.id}`:undefined} aria-label={copy.search} placeholder={copy.searchHint} value={query} onChange={event=>{setQuery(event.currentTarget.value);setActive(0);}} onCompositionStart={()=>{composing.current=true;}} onCompositionEnd={()=>{composing.current=false;}} onKeyDown={event=>{
      if(event.defaultPrevented)return;
      if(composing.current||event.nativeEvent.isComposing||event.nativeEvent.keyCode===229){event.stopPropagation();return;}
      if(event.key==='ArrowDown'||event.key==='ArrowUp'){event.preventDefault();setActive(value=>enabled.length?(value+(event.key==='ArrowDown'?1:-1)+enabled.length)%enabled.length:0);}
      else if(event.key==='Home'){event.preventDefault();setActive(0);}
      else if(event.key==='End'){event.preventDefault();setActive(Math.max(0,enabled.length-1));}
      else if(event.key==='Enter'){event.preventDefault();run(selected);}
      else if(event.key==='Escape'){event.preventDefault();c.setSearchOpen(false);}
    }}/>
    <div className="cad-blender-command-results" role="listbox" id={listId} aria-label={copy.search}>
      {shown.map(action=><button type="button" key={action.id} id={`${listId}-${action.id}`} role="option" aria-selected={selected?.id===action.id} aria-disabled={action.disabled||undefined} className={`cad-blender-command${selected?.id===action.id?' is-active':''}`} title={action.disabled?action.reason:undefined} onMouseEnter={()=>{const index=enabled.findIndex(item=>item.id===action.id);if(index>=0)setActive(index);}} onClick={()=>run(action)}>
        <span><small>{action.group}</small><strong>{action.label}</strong>{action.aliases?.length?<small className="cad-command-aliases">{copy.locale.startsWith('zh')?'命令':'Command'}: {action.aliases.join(' / ')}</small>:null}{action.disabled&&action.reason?<small>{action.reason}</small>:null}</span><kbd>{cadActionShortcut(action)}</kbd>
      </button>)}
      {!shown.length?<p role="status">{copy.noCommands}</p>:null}
    </div><div className="cad-blender-search-footer"><span>↑ ↓</span><span>Enter</span><span>Esc</span><small>{shown.length}</small></div>
  </Dialog>;
}
export function CadBlenderTasks({title,children}:{title:string;children:ReactNode}){
  return <section className="cad-blender-tasks" aria-label={title}><div className="cad-native-pane-heading"><strong>{title}</strong></div><div className="cad-blender-task-content">{children}</div></section>;
}
export function cadViewerActions(c:CadViewportControls,copy:CadViewportCopy,b:CadBlenderCopy):CadWorkbenchAction[]{
  const items:CadWorkbenchAction[] = [{id:'fit',label:copy.fit,group:copy.views,run:()=>c.send('fit'),disabled:!c.hasModel},{id:'frame',label:copy.frameSelected,group:copy.views,run:()=>c.send('frame-selected'),disabled:!c.canFrame},
    ...(['isometric','top','front','right','back','left','bottom'] as const).map(view=>({id:view,label:view==='isometric'?copy.iso:copy[view],group:copy.views,run:()=>c.changeView(view)})),
    {id:'projection',label:copy.projection,group:copy.views,run:c.toggleProjection},
    ...(c.selectionEnabled?([
      {id:'select-all',label:copy.selectAll,group:copy.select,menu:'edit',shortcut:'A',run:()=>c.send('select-all'),disabled:!c.canSelect},
      {id:'deselect-all',label:copy.deselectAll,group:copy.select,menu:'edit',shortcut:'Alt A',run:()=>c.send('deselect-all'),disabled:!c.canSelect},
      {id:'invert-selection',label:copy.invertSelection,group:copy.select,menu:'edit',shortcut:'Ctrl I',run:()=>c.send('invert-selection'),disabled:!c.canSelect},
    ] satisfies CadWorkbenchAction[]):[]),
    {id:'box-select',label:copy.boxSelect,group:copy.views,menu:'view',icon:'selection',shortcut:'B',run:()=>c.send('box-select'),disabled:!c.hasModel},
    {id:'local',label:c.localView?copy.exitLocal:copy.isolate,group:copy.views,run:c.toggleIsolation,disabled:!c.canFrame&&!c.localView},
    ...(c.visibilityActions?[
      {id:'hide-selected',label:copy.hideSelected,group:copy.views,menu:'view' as const,shortcut:'H',icon:'eye-off' as const,run:()=>{c.visibilityActions?.hideSelected();},disabled:!c.hasModel||!c.visibilityActions.canHideSelected},
      {id:'hide-unselected',label:copy.hideUnselected,group:copy.views,menu:'view' as const,shortcut:'Shift H',icon:'eye-off' as const,run:()=>{c.visibilityActions?.hideUnselected();},disabled:!c.hasModel||!c.visibilityActions.canHideUnselected},
      {id:'show-hidden',label:copy.showHidden,group:copy.views,menu:'view' as const,shortcut:'Alt H',icon:'eye-open' as const,run:()=>{c.visibilityActions?.showAll();},disabled:!c.hasModel||!c.visibilityActions.canShowAll},
    ]:[]),
    {id:'toolbar',label:b.toolbar,group:copy.views,run:()=>c.setShowToolbar(value=>!value)},
    {id:'properties',label:b.properties,group:copy.views,run:()=>c.setShowProperties(value=>!value)},
    {id:'mesh-edges',label:c.showMeshEdges?copy.hideMeshEdges:copy.showMeshEdges,group:copy.overlays,menu:'view',icon:'layout-grid',disabled:c.wireframe,reason:c.wireframe?copy.wireMeshEdgesHint:undefined,run:()=>{if(!c.wireframe)c.setShowMeshEdges(value=>!value);}},
    {id:'solid',label:copy.solid,group:b.shading,run:()=>c.setWireframe(false)},{id:'wire',label:copy.wire,group:b.shading,run:()=>c.setWireframe(true)},
    {id:'toggle-wireframe',label:copy.toggleWireframe,group:b.shading,menu:'view',shortcut:'Shift Z',run:c.toggleWireframe}];
  return items.map(action=>({...action,focusAfterClose:true}));
}

export {useCadViewportContextMenu} from './useCadViewportContextMenu';
export function cadViewerContextActions(controls:CadViewportControls,copy:CadViewportCopy,bcopy:CadBlenderCopy){
  return cadViewerActions(controls,copy,bcopy).filter(action=>['fit','frame','local','hide-selected','hide-unselected','show-hidden','solid','wire'].includes(action.id));
}
