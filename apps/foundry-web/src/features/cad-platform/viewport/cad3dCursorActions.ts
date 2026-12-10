import {cad3dCursorCopy} from '../i18n/cad3dCursorCopy';
import type {CadWorkbenchAction} from './CadViewportWorkbench';
export interface Cad3dCursorActionPorts {
 cursorToSelected():void;cursorToActive():void;cursorToWorldOrigin():void;
 selectionToCursor():void;selectionToCursorOffset():void;
 canCursorToSelected:boolean;canCursorToActive:boolean;canSelectionToCursor:boolean;canSelectionToCursorOffset:boolean;
 isCurrent():boolean;
}
/** All commands recheck owner; mutating callbacks additionally own their controller publication fence. */
export function cad3dCursorActions(ports:Cad3dCursorActionPorts,locale:string):CadWorkbenchAction[]{
 const copy=cad3dCursorCopy(locale);
 const rows=[
  ['cursor-to-selected',copy.selected,ports.cursorToSelected,ports.canCursorToSelected],
  ['cursor-to-active',copy.active,ports.cursorToActive,ports.canCursorToActive],
  ['cursor-to-origin',copy.origin,ports.cursorToWorldOrigin,true],
  ['selection-to-cursor',copy.selection,ports.selectionToCursor,ports.canSelectionToCursor],
  ['selection-to-cursor-offset',copy.offset,ports.selectionToCursorOffset,ports.canSelectionToCursorOffset],
 ] as const;
 return rows.map(([id,label,run,enabled])=>({id,label,group:copy.snap,menu:'object',icon:'locate',keywords:['cursor','snap',id],disabled:!enabled,afterSearchClose:{isCurrent:ports.isCurrent},focusAfterClose:true,run:()=>{if(enabled&&ports.isCurrent())run();}}));
}
