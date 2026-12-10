import {cadTransformNavigationCopy} from '../i18n/cadTransformNavigationCopy';
import {cadDuplicatePreviewCopy} from '../i18n/cadDuplicatePreviewCopy';
import {cadEditorCopy} from '../i18n/cadEditorCopy';
import {cadTrackballCopy} from '../i18n/cadTrackballCopy';
import {cadTransformConstraintCopy} from '../i18n/cadTransformConstraintCopy';
import {cadTransformGizmoCopy} from '../i18n/cadTransformGizmoCopy';
import {cadTransformHudCopy} from '../i18n/cadTransformHudCopy';
import {cadTransformModeCopy} from '../i18n/cadTransformModeCopy';

export function CadTransformHelp({locale = 'en-US'}: {locale?: string}) {
  const editor = cadEditorCopy(locale);
  const hud = cadTransformHudCopy(locale);
  const constraint = cadTransformConstraintCopy(locale);
  const rotation = cadTrackballCopy(locale);
  const duplicate = cadDuplicatePreviewCopy(locale);
  return <section className="cad-viewport-help cad-viewport-transform-help" data-testid="cad-transform-keyboard-help">
    <p data-transform-help="ordinary">
      <strong>{editor.transform}</strong><br/>
      {cadTransformModeCopy(locale).shortcuts}<br/>
      {hud.shortcuts}<br/>
      {hud.numericShortcuts}<br/>
      {hud.preview}<br/>
      {cadTransformNavigationCopy(locale)}
    </p>
    <p data-transform-help="constraints">
      {constraint.shortcuts}<br/>
      {constraint.axis}<br/>
      {constraint.plane}
    </p>
    <p data-transform-help="components">
      <strong>G / S · {hud.translate} / {hud.scale}</strong><br/>
      {hud.componentShortcuts}
    </p>
    <p data-transform-help="rotation">
      <strong>R · {hud.rotate}</strong><br/>
      {rotation.rotationHint}<br/>
      {rotation.numericHint}<br/>
      {rotation.fullHint}
    </p>
    <p data-transform-help="trackball">
      <strong>{rotation.label}</strong><br/>
      {rotation.shortcuts}
    </p>
    <p data-transform-help="duplicate">
      <strong>{editor.duplicate}</strong><br/>
      {duplicate.settle}<br/>
      {duplicate.fullSettle}<br/>
      {duplicate.preview}
    </p>
    <p data-transform-help="gizmo">
      <strong>{editor.transform}</strong><br/>
      {cadTransformGizmoCopy(locale).dragHint}
    </p>
  </section>;
}
