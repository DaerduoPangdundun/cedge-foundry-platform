import {CAD_TRANSFORM_ORIENTATIONS} from '../modeling/cadTransformOrientation';
import {cadTransformOrientationCopy} from '../i18n/cadTransformOrientationCopy';
import type {CadViewportControls} from './useCadViewportControls';
import type {CadWorkbenchAction} from './CadViewportWorkbench';
/** Viewer setting only; the runtime snapshots orientation when a gesture starts. */
export function cadTransformOrientationActions(
 controls:Pick<CadViewportControls,'transformOrientation'|'setTransformOrientation'> & Partial<Pick<CadViewportControls,'cursorEnabled'>>,
 locale:string,owner:{disabled:boolean;isCurrent:()=>boolean},
):CadWorkbenchAction[]{
 const copy=cadTransformOrientationCopy(locale);
 return CAD_TRANSFORM_ORIENTATIONS.filter(value=>value!=='cursor'||controls.cursorEnabled===true).map(value=>({
  id:`transform-orientation-${value}`,label:`${copy.label}: ${copy[value]}`,group:copy.label,menu:'object',
  icon:controls.transformOrientation===value?'tick':'blank',keywords:['orientation',value],
  disabled:owner.disabled,afterSearchClose:{isCurrent:owner.isCurrent},focusAfterClose:true,
  run:()=>{if(!owner.disabled&&owner.isCurrent())controls.setTransformOrientation(value);},
 }));
}
