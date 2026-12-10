import "../../../styles/vendor/blueprint-deferred-forms.scss";
import {useId, useLayoutEffect, useRef, useState} from 'react';
import {FormGroup, InputGroup, Menu, MenuDivider, MenuItem} from '@blueprintjs/core';
import {cad3dCursorCopy} from '../i18n/cad3dCursorCopy';
import {CadViewerMenuPopover} from './CadViewerMenuPopover';
import {CadStablePopoverButton} from './CadStablePopoverButton';
import type {CadViewportControls} from './useCadViewportControls';
import type {CadWorkbenchAction} from './CadViewportWorkbench';
import type {Cad3dCursorPosition} from '../modeling/cad3dCursor';
import './Cad3dCursorMenu.css';

type Controls = Pick<CadViewportControls,
  'cursorPosition' | 'setCursorPosition' | 'cursorRotation' | 'setCursorRotation' |
  'snapOpen' | 'setSnapOpen' | 'appearance' | 'captureFocusLease' | 'isFocusOwnerCurrent'>;

type CoordinateProps = {
  axis: 0 | 1 | 2;
  vector: Cad3dCursorPosition;
  setter: (value: Cad3dCursorPosition) => void;
  unit: 'm' | '°';
};

function Coordinate({axis, vector, setter, unit}: CoordinateProps) {
  const format = String(vector[axis]);
  const id = useId();
  const [draft, setDraft] = useState({setter, value: format});
  const skipBlur = useRef(false);
  useLayoutEffect(() => {setDraft({setter, value: format});}, [setter, format]);
  const text = draft.setter === setter ? draft.value : format;
  const reset = () => setDraft({setter, value: format});
  const commit = () => {
    if (skipBlur.current) {skipBlur.current = false; return;}
    if (draft.setter !== setter) return;
    const raw = text.trim();
    const next = Number(raw);
    if (!raw || !Number.isFinite(next) || Math.abs(next) > 100000) {reset(); return;}
    const value: [number, number, number] = [...vector];
    value[axis] = next;
    setter(value);
    setDraft({setter, value: String(next)});
  };
  const label = `${'XYZ'[axis]} (${unit})`;
  return <FormGroup label={label} labelFor={id}>
    <InputGroup id={id} aria-label={label} inputMode="decimal" value={text}
      onChange={event => setDraft({setter, value: event.target.value})} onBlur={commit}
      onKeyDown={event => {
        if (event.key === 'Enter') {
          event.preventDefault();
          event.stopPropagation();
          commit();
          skipBlur.current = true;
          event.currentTarget.blur();
        }
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          skipBlur.current = true;
          reset();
          event.currentTarget.blur();
        }
      }}/>
  </FormGroup>;
}

export function Cad3dCursorMenu({controls: c, locale, actions}: {
  controls: Controls; locale: string; actions: readonly CadWorkbenchAction[];
}) {
  const copy = cad3dCursorCopy(locale);
  const popoverClassName = `cad-viewport-popover${c.appearance === 'dark' ? ' bp6-dark' : ''}`;
  return <CadViewerMenuPopover captureFocusLease={c.captureFocusLease}
    isFocusOwnerCurrent={c.isFocusOwnerCurrent} isOpen={c.snapOpen} onInteraction={c.setSnapOpen}
    placement="bottom-start" popoverClassName={popoverClassName}
    renderTarget={targetProps => <CadStablePopoverButton targetProps={targetProps} buttonProps={{
      small: true, minimal: true, icon: 'locate', title: `${copy.snap} · Shift S`,
      'aria-label': copy.snap, 'aria-haspopup': 'menu',
    }}/>} renderContent={run => <div className="cad-3d-cursor-menu">
      <fieldset><legend>{copy.position}</legend>{([0, 1, 2] as const).map(axis =>
        <Coordinate key={axis} axis={axis} vector={c.cursorPosition} setter={c.setCursorPosition} unit="m"/>)}</fieldset>
      <fieldset><legend>{copy.rotation}</legend>{([0, 1, 2] as const).map(axis =>
        <Coordinate key={axis} axis={axis} vector={c.cursorRotation} setter={c.setCursorRotation} unit="°"/>)}</fieldset>
      <Menu><MenuDivider title={copy.label}/>{actions.map(action =>
        <MenuItem key={action.id} text={action.label} icon={action.icon} disabled={action.disabled} title={action.reason}
          onClick={() => {
            if (action.disabled || !c.isFocusOwnerCurrent()) return;
            run({...action, run: () => {
              if (!c.isFocusOwnerCurrent()) return;
              action.run();
              c.setSnapOpen(false);
            }});
          }}/>)}</Menu>
    </div>}/>;
}
