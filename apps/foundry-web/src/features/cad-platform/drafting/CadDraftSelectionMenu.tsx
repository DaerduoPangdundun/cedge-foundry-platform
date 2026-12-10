import {cadDraftConnectedWallsCopy} from './cadDraftConnectedWalls';
import {CadDraftToolIcon} from './CadDraftToolIcon';
import {Button,Menu,MenuItem,Popover} from '@blueprintjs/core';
import type {CadDraftRequest,CadDraftStatus} from './cadDraftTypes';

export function cadDraftSelectionCopy(locale:string){
 if(locale==='zh-HK')return {title:'選擇',menu:'選擇選單',all:'全選',none:'取消選擇',invert:'反向選擇',grow:'擴展選擇',shrink:'縮減選擇'};
 if(locale.startsWith('zh'))return {title:'选择',menu:'选择菜单',all:'全选',none:'取消选择',invert:'反向选择',grow:'扩展选择',shrink:'缩减选择'};
 return {title:'Select',menu:'Selection menu',all:'All',none:'None',invert:'Invert',grow:'More',shrink:'Less'};
}

/** Selection is available in readonly drawings; geometry writes remain gated by the canvas. */
export function CadDraftSelectionMenu({locale,status,busy,onCommand}:{locale:string;status:CadDraftStatus;busy:boolean;onCommand:(kind:CadDraftRequest['kind'])=>void}){
 const copy=cadDraftSelectionCopy(locale),disabled=busy||status.pending;
 const items=[
  {kind:'select-all',text:copy.all,shortcut:'A'},
  {kind:'select-none',text:copy.none,shortcut:'Alt A'},
  {kind:'select-invert',text:copy.invert,shortcut:'Ctrl I'},
  {kind:'select-connected-walls',text:cadDraftConnectedWallsCopy(locale).title,shortcut:''},
  {kind:'select-grow',text:copy.grow,shortcut:'Ctrl Numpad +'},
  {kind:'select-shrink',text:copy.shrink,shortcut:'Ctrl Numpad -'},
 ] as const;
 return <Popover placement="bottom-start" inheritDarkTheme={false} disabled={disabled} content={<Menu aria-label={copy.title} style={{color:'#263442',background:'#fff'}} onKeyDown={event=>{
  if(event.key==='Escape'||(event.ctrlKey||event.metaKey)&&event.code==='KeyS')return;
  event.stopPropagation();
  if(!['ArrowDown','ArrowUp','Home','End'].includes(event.key))return;
  event.preventDefault();const items=[...event.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]')].filter(item=>item.getAttribute('aria-disabled')!=='true');if(!items.length)return;
  const index=items.indexOf(document.activeElement as HTMLElement),next=event.key==='Home'?0:event.key==='End'?items.length-1:event.key==='ArrowDown'?(index+1)%items.length:index<0?items.length-1:(index-1+items.length)%items.length;
  items[next]?.focus();
 }}>
  {items.map(item=><MenuItem key={item.kind} text={item.text} label={item.shortcut} title={item.kind==='select-connected-walls'?cadDraftConnectedWallsCopy(locale).hint:undefined} disabled={disabled||item.kind==='select-connected-walls'&&!status.canSelectConnectedWalls||(['select-grow','select-shrink'].includes(item.kind)&&!status.vertexEditing)} onClick={()=>onCommand(item.kind)}/>)}
 </Menu>}><Button className="cad-draft-header-labelled" minimal small icon={<CadDraftToolIcon tool="select"/>} rightIcon="caret-down" text={copy.title} aria-label={copy.menu} title={copy.menu} disabled={disabled}/></Popover>;
}
