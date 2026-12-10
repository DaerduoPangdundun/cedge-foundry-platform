import {CAD_OBJECT_GROUP_PIVOT_MODES} from '../modeling/cadObjectGroupTransform';
import {cadTransformPivotCopy} from '../i18n/cadTransformPivotCopy';
import type {CadViewportControls} from './useCadViewportControls';
import type {CadWorkbenchAction} from './CadViewportWorkbench';

/** Same modes and labels as the toolbar; choosing a pivot is viewer state only. */
export function cadTransformPivotActions(
 controls:Pick<CadViewportControls,'transformPivot'|'setTransformPivot'>,
 locale:string,
 owner:{disabled:boolean;isCurrent:()=>boolean},
):CadWorkbenchAction[]{
 const copy=cadTransformPivotCopy(locale);
 return CAD_OBJECT_GROUP_PIVOT_MODES.map(mode=>({
  id:`transform-pivot-${mode}`,
  label:`${copy.label}: ${copy[mode]}`,
  group:copy.label,
  menu:'object',
  icon:controls.transformPivot===mode?'tick':'blank',
  keywords:['pivot','origin',mode,...(mode==='individual'?['individual origins']:[])],
  disabled:owner.disabled,
  afterSearchClose:{isCurrent:owner.isCurrent},
  focusAfterClose:true,
  run:()=>{if(!owner.disabled&&owner.isCurrent())controls.setTransformPivot(mode);},
 }));
}
