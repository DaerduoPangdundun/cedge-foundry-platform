import {cadTransformConstraintCopy} from '../i18n/cadTransformConstraintCopy';
import {cadTransformGizmoCopy} from '../i18n/cadTransformGizmoCopy';
import {cadTransformOrientationCopy} from '../i18n/cadTransformOrientationCopy';
import {cad3dCursorCopy} from '../i18n/cad3dCursorCopy';
import {cadDuplicatePreviewCopy} from '../i18n/cadDuplicatePreviewCopy';
import {cadEditorCopy} from '../i18n/cadEditorCopy';
import type { CadViewportTransformState } from "./cadViewportTransformInteraction";
import {cadScaleComponentShortcuts, cadTransformHudCopy} from '../i18n/cadTransformHudCopy';
import {cadTrackballCopy} from '../i18n/cadTrackballCopy';
import {cadTransformModeCopy} from '../i18n/cadTransformModeCopy';
import {cadNumericDisplay} from '../modeling/cadNumericDisplay';
import "./CadTransformHud.css";

const format = (value: number) => Number(value.toFixed(4)).toString();

function CadRotationValues({state, locale}: {state: CadViewportTransformState; locale: string}) {
  const copy = cadTrackballCopy(locale);
  const expression = state.numeric.includes('=');
  const transferred = state.numericTransferred === true;
  if (state.rotationMode !== 'trackball') {
    const raw = state.numeric || state.displayValue || state.transform.rotation.map(format).join(' / ');
    return <>
      <span>{raw}{expression || transferred ? '' : '°'}</span>
      {expression && !transferred && state.valid && state.displayValue ? <small>{copy.result} {state.displayValue}°</small> : null}
    </>;
  }
  const fields = state.trackballInput ?? [];
  const converted = fields.some(field => field.display.includes('=') || field.display.includes('/'));
  return <>
    <span className="cad-transform-components">
      {([0, 1] as const).map(index => {
        const field = fields[index];
        const angle = state.trackballAngles?.[index];
        const fallback = angle !== undefined && Number.isFinite(angle) ? String(cadNumericDisplay(angle)) : '—';
        const raw = field?.display || fallback;
        return <span key={index} data-transform-trackball-angle={index} aria-current={field?.active || undefined}
          className={`cad-transform-component${field?.active ? ' is-active' : ''}`}>
          {index === 0 ? copy.right : copy.up} {raw}{raw.includes('=') || transferred ? '' : '°'}
        </span>;
      })}
    </span>
    {converted && !transferred && state.valid && state.trackballAngles ? <small>{copy.result} {state.trackballAngles.map(value => `${cadNumericDisplay(value)}°`).join(' / ')}</small> : null}
  </>;
}

export function CadTransformHud({ state, locale = "en-US" }: { state: CadViewportTransformState | null; locale?: string }) {
  if (!state) return null;
  const copy=cadTransformHudCopy(locale);
  const values = state.kind === "translate" ? state.transform.location : state.kind === "rotate" ? state.transform.rotation : state.transform.scale;
  const editor=cadEditorCopy(locale);
  const gizmo=state.inputMethod==='gizmo';
  const duplicateCopy=cadDuplicatePreviewCopy(locale);
  const pivot=state.pivotMode==='cursor'?cad3dCursorCopy(locale).label:state.pivotMode?copy[state.pivotMode]:'';
  const effectiveSpace = state.constraint
    ? state.constraint.orientation ?? (state.constraint.local ? 'local' : 'global')
    : gizmo || state.kind === 'translate' && state.numeric || state.kind === 'scale' && state.scaleInput
      ? state.componentSpace
      : undefined;
  const orientationCopy=cadTransformOrientationCopy(locale);
  const components = state.kind === 'translate' && state.numeric
    ? state.translationInput
    : state.kind === 'scale' ? state.scaleInput : undefined;
  const rotation = state.kind === 'rotate';
  const trackball = state.rotationMode === 'trackball';
  const rotationCopy = cadTrackballCopy(locale);
  const modeCopy = cadTransformModeCopy(locale);
  const constraintCopy = cadTransformConstraintCopy(locale);
  const snap = rotation ? state.rotationSnap : state.kind === 'scale' ? state.scaleSnap : state.translationSnap;
  return <div className={`cad-transform-hud${state.valid ? "" : " is-invalid"}`} role="status" data-testid="cad-transform-hud" data-transform-kind={state.kind} data-rotation-mode={state.rotationMode} data-transform-object-count={state.objectCount} data-transform-pivot={state.pivotMode} data-transform-space={effectiveSpace}>
    <strong>{state.duplicate?`${editor.duplicate} · `:''}{trackball ? rotationCopy.label : copy[state.kind]}{state.constraint ? ` · ${state.constraint.plane ? "¬" : ""}${state.constraint.axis.toUpperCase()} · ${orientationCopy[effectiveSpace!]}` : effectiveSpace?` · ${orientationCopy[effectiveSpace]}`:""}</strong>
    {state.objectCount?<small>{state.objectCount===1?pivot:<>{copy.objects.replace('{count}',String(state.objectCount))} · {pivot}</>}</small>:null}
    {state.numericTransferred ? <small>{modeCopy.input}</small> : null}
    {rotation ? <CadRotationValues state={state} locale={locale} /> : components ? (
      <span className="cad-transform-components">
        {components.map(component => {
          const index = 'xyz'.indexOf(component.axis);
          const value = state.kind === 'scale'
            ? state.scaleFactors?.[index] ?? 1
            : state.translationValues?.[index] ?? 0;
          const display = component.display || (Number.isFinite(value) ? String(cadNumericDisplay(value)) : '—');
          return <span
            key={component.axis}
            data-transform-component-axis={component.axis}
            aria-current={component.active || undefined}
            className={`cad-transform-component${component.active ? ' is-active' : ''}`}
          >{component.axis.toUpperCase()}: {display}</span>;
        })}
        <span>{state.numericTransferred ? '' : state.kind === 'scale' ? '×' : 'm'}</span>
      </span>
    ) : (
      <span>{state.numeric || state.displayValue || values.map(format).join(" / ")}{state.numericTransferred ? "" : state.kind === "translate" ? " m" : "×"}</span>
    )}
    {state.numericTransferred && state.valid && state.displayValue ? <small>{modeCopy.result} {state.displayValue}{rotation ? "°" : state.kind === "scale" ? "×" : " m"}</small> : null}
    {!state.valid ? <span>{state.reason==='numeric'?copy.numericError:state.reason==='shear'?copy.shearError:state.kind==='scale'?copy.scaleError:copy.rangeError}</span> : null}
    {!state.pending && typeof snap === 'boolean' ? <small>{snap ? rotationCopy.snapOn : rotationCopy.snapOff}{state.kind === 'translate' && snap && state.translationSnapStep !== undefined && Number.isFinite(state.translationSnapStep) && state.translationSnapStep > 0 ? ` · ${cadNumericDisplay(state.translationSnapStep)} m` : ''}</small> : null}
    {state.pending?<small>{editor.generating}</small>:<small className={state.numericFull || !gizmo && state.duplicate ? undefined : "cad-transform-hud-help"}>{gizmo?(state.numericFull?cadTransformGizmoCopy(locale).fullDragHint:cadTransformGizmoCopy(locale).dragHint):state.duplicate?(state.numericFull?duplicateCopy.fullSettle:duplicateCopy.settle):state.numericFull?rotationCopy.fullHint:trackball?rotationCopy.shortcuts:copy.shortcuts}</small>}
    {!state.pending&&!gizmo&&!state.numericFull?<small className="cad-transform-hud-help">{copy.numericShortcuts}</small>:null}
    {!state.pending && !gizmo && rotation && !state.numericFull ? <small className="cad-transform-hud-help">{rotationCopy.rotationHint} · {rotationCopy.numericHint}</small> : null}
    {!state.pending && !gizmo && (state.kind === 'translate' || state.kind === 'scale') ? <small className="cad-transform-hud-help">{state.kind === 'scale' ? cadScaleComponentShortcuts(locale) : copy.componentShortcuts}</small> : null}
    {!state.pending && !gizmo && !state.numericFull ? <small className="cad-transform-hud-help">{modeCopy.shortcuts}</small> : null}
    {!state.pending && !gizmo && !trackball ? <small className={state.selectingConstraint ? undefined : "cad-transform-hud-help"}>{state.selectingConstraint ? constraintCopy[state.selectingConstraint] : constraintCopy.shortcuts}</small> : null}
    {!state.pending?<small className="cad-transform-hud-help">{state.duplicate?duplicateCopy.preview:copy.preview}</small>:null}
  </div>;
}
