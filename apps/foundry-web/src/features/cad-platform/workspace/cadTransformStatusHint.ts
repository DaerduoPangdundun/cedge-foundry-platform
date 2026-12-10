import {cadDuplicatePreviewCopy} from '../i18n/cadDuplicatePreviewCopy';
import {cadEditorCopy} from '../i18n/cadEditorCopy';
import {cadTrackballCopy} from '../i18n/cadTrackballCopy';
import {cadTransformConstraintCopy} from '../i18n/cadTransformConstraintCopy';
import {cadTransformGizmoCopy} from '../i18n/cadTransformGizmoCopy';
import {cadTransformHudCopy} from '../i18n/cadTransformHudCopy';
import type {CadViewportTransformState} from '../viewport/cadViewportTransformInteraction';

export type CadTransformStatusState = Pick<CadViewportTransformState,
  'kind' | 'pending' | 'selectingConstraint' | 'inputMethod' | 'duplicate' | 'numericFull' | 'rotationMode'>;

export function cadTransformStatusHint(state: CadTransformStatusState | null, locale: string): string | null {
  if (!state) return null;
  if (state.pending) return cadEditorCopy(locale).generating;
  const trackball = state.rotationMode === 'trackball';
  if (state.selectingConstraint && !trackball) {
    return cadTransformConstraintCopy(locale)[state.selectingConstraint];
  }
  if (state.inputMethod === 'gizmo') return state.numericFull ? cadTransformGizmoCopy(locale).fullDragHint : cadTransformGizmoCopy(locale).dragHint;
  if (state.duplicate) {
    const duplicate = cadDuplicatePreviewCopy(locale);
    return state.numericFull ? duplicate.fullSettle : duplicate.settle;
  }
  if (state.numericFull) return cadTrackballCopy(locale).fullHint;
  if (trackball) return cadTrackballCopy(locale).shortcuts;
  const hud = cadTransformHudCopy(locale);
  return `${hud[state.kind]} · ${cadTransformConstraintCopy(locale).shortcuts} · ${hud.shortcuts}`;
}
