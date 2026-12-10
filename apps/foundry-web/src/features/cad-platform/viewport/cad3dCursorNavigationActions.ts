import {cad3dCursorCopy} from '../i18n/cad3dCursorCopy';
import type {CadWorkbenchAction} from './CadViewportWorkbench';
export interface Cad3dCursorNavigationPorts {
 centerViewToCursor():boolean|void;
 centerCursorAndFrameAll():boolean|void;
 isCurrent():boolean;
}
/** View commands are separate from the five Snap operations and never write model state. */
export function cad3dCursorNavigationActions(ports:Cad3dCursorNavigationPorts,locale:string):CadWorkbenchAction[]{
 const copy=cad3dCursorCopy(locale);
 return [
  {id:'view-center-cursor',label:copy.centerView,run:ports.centerViewToCursor},
  {id:'view-center-all',label:copy.centerAll,run:ports.centerCursorAndFrameAll,shortcut:'Shift C'},
 ].map(action=>({...action,group:copy.label,menu:'view',icon:'locate',keywords:['cursor','center','view','frame'],disabled:!ports.isCurrent(),afterSearchClose:{isCurrent:ports.isCurrent},focusAfterClose:true,run:()=>{if(ports.isCurrent())action.run();}}));
}
