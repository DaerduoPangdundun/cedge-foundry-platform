import "../../../styles/vendor/blueprint-deferred-forms.scss";
import {CadInspectorEditingFocusContext} from './useCadInspectorEditingFocus';
import {useCadDraftActivation} from './useCadDraftActivation';
import { FormGroup, NumericInput } from '@blueprintjs/core';
import { useContext, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { cadParseNumericValue, type CadNumericDimension } from './cadNumericInput';
import { cadNumericDisplay } from './cadNumericDisplay';

export interface CadCommittedNumberFieldProps {
  label: string;
  displayLabel?: string;
  value: number;
  onCommit: (value: number) => void;
  selectionOwnerKey?: string;
  onCommitSelected?: (value: number, mode: 'delta' | 'copy') => boolean | void;
  disabled?: boolean;
  positive?: boolean;
  min?: number;
  max?: number;
  dimension?: CadNumericDimension;
  inputHint?: string;
  ownerKey: string;
}

type Entry = {
  token: object;
  copy: boolean;
  selectionOwnerKey: string | undefined;
  selected: CadCommittedNumberFieldProps['onCommitSelected'];
  settled: boolean;
  selectionInvalidated: boolean;
};

type Draft = { token: object; text: string; initialText: string; settled: boolean };
const completeNumber = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

const legacyNumericPrefix = /^[+-]?(?:\.?|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?)?)$/;

function parse(text: string, min: number, max: number, dimension: CadNumericDimension): number | undefined {
  let result = cadParseNumericValue(text, dimension, true);
  if (result.kind !== 'valid' && !text.trimStart().startsWith('=')) {
    result = cadParseNumericValue(`=${text}`, dimension, true);
  }
  if (result.kind !== 'valid') return undefined;
  return result.value >= min && result.value <= max
    ? result.value : undefined;
}

/** Isolated inspector transaction field; default CadNumberField remains unchanged. */
export function CadCommittedNumberField({
  label, displayLabel, value, onCommit, onCommitSelected, selectionOwnerKey, disabled = false, positive = false, min = positive ? .001 : -100000, max = 100000, dimension = 'scale', inputHint, ownerKey,
}: CadCommittedNumberFieldProps) {
  const focusPort = useContext(CadInspectorEditingFocusContext);
  const exitHandle = useRef<ReturnType<NonNullable<typeof focusPort>['capture']>>();
  const owner = useMemo(() => ({widgetKey:crypto.randomUUID()}), [ownerKey, value, disabled, positive, dimension, min, max]);
  const activation = useCadDraftActivation(owner);
  const token = activation.token;
  const committed = useRef<{
    token: object; value: number; disabled: boolean; positive: boolean; min: number; max: number; dimension: CadNumericDimension;
    onCommit: (value: number) => void; onCommitSelected: CadCommittedNumberFieldProps['onCommitSelected']; selectionOwnerKey: string | undefined; mounted: boolean;
  }>();
  const editing = useRef<Draft>();
  const entry = useRef<Entry>();
  const skippedBlur = useRef<object>();
  const composing = useRef(false);
  const [draft, setDraft] = useState<Draft>();
  const initialText = String(cadNumericDisplay(value));
  const text = draft?.token === token ? draft.text : initialText;
  const invalid = draft?.token === token && !draft.settled && parse(text, min, max, dimension) === undefined;

  useLayoutEffect(() => {
    if (committed.current?.token !== token) {
      editing.current = undefined;
      entry.current = undefined;
      exitHandle.current = undefined;
      skippedBlur.current = undefined;
      composing.current = false;
    }
    if (entry.current && (entry.current.selectionOwnerKey !== selectionOwnerKey || !onCommitSelected)) {
      entry.current.selectionInvalidated = true;
    }
    committed.current = { token, value, disabled, positive, min, max, dimension, onCommit, onCommitSelected, selectionOwnerKey, mounted: true };
  });
  useLayoutEffect(() => () => {
    if (committed.current) committed.current.mounted = false;
    editing.current = undefined;
    entry.current = undefined;
    skippedBlur.current = undefined;
  }, []);

  function authority() {
    const current = committed.current;
    return activation.isCurrent(token) && current?.mounted && current.token === token && !current.disabled ? current : undefined;
  }

  function captureEntry(current: NonNullable<ReturnType<typeof authority>>, copy = false) {
    if (editing.current?.settled) editing.current = undefined;
    const next: Entry = {
      token: current.token,
      copy: copy && current.onCommitSelected !== undefined,
      selectionInvalidated: false,
      selected: current.onCommitSelected,
      selectionOwnerKey: current.selectionOwnerKey,
      settled: false,
    };
    entry.current = next;
    return next;
  }

  function change(nextText: string) {
    const current = authority();
    if (!current) return;
    if (!entry.current || entry.current.token !== current.token || entry.current.settled) captureEntry(current);
    const next: Draft = {
      token: current.token,
      text: nextText,
      initialText: String(cadNumericDisplay(current.value)),
      settled: false,
    };
    editing.current = next;
    setDraft(next);
  }

  function cancel() {
    if (!authority()) return;
    editing.current = undefined;
    entry.current = undefined;
    setDraft(undefined);
  }

  function commit(selectedRequested = false): boolean {
    const current = authority();
    const pending = editing.current;
    if (!current || composing.current) return false;
    const intent = entry.current;
    if (intent?.settled || pending?.settled) return true;
    const batch = intent?.token === current.token && (intent.copy || selectedRequested && intent.selected !== undefined);
    if (!batch && (!pending || pending.token !== current.token)) {
      if (intent) intent.settled = true;
      return true;
    }
    const next = pending?.token === current.token
      ? parse(pending.text, current.min, current.max, current.dimension)
      : current.value;
    if (pending) pending.settled = true;
    if (intent) intent.settled = true;
    setDraft(undefined);
    if (next === undefined || !Number.isFinite(next)
      || next < current.min || next > current.max) {
      editing.current = undefined;
      return true;
    }
    if (batch) {
      if (!intent.selectionInvalidated && intent.selected && current.onCommitSelected && intent.selectionOwnerKey === current.selectionOwnerKey) {
        const exact = pending && next === Number(pending.initialText) ? current.value : next;
        intent.selected(exact, intent.copy ? 'copy' : 'delta');
      }
      return true;
    }
    if (pending && next !== current.value && next !== Number(pending.initialText)) current.onCommit(next);
    return true;
  }

  return <FormGroup label={displayLabel ?? label} className="cad-native-number-field">
    <NumericInput key={owner.widgetKey} aria-label={label} title={inputHint} aria-description={inputHint} value={text} disabled={disabled}
      min={min} max={max} stepSize={.1} minorStepSize={.01}
      buttonPosition="none" fill clampValueOnBlur={false} allowNumericCharactersOnly={false}
      intent={invalid ? 'danger' : undefined} aria-invalid={invalid || undefined}
      onValueChange={(_next, nextText) => change(nextText)}
      onCompositionStart={() => { if (authority()) composing.current = true; }}
      onCompositionEndCapture={() => { if (authority()) composing.current = false; }}
      onPointerDownCapture={event => {
        const current = authority();
        if (current && document.activeElement !== event.currentTarget) captureEntry(current, event.altKey);
      }}
      onFocus={event => {
        const current = authority();
        if (current) {
          if (!entry.current || entry.current.token !== current.token || entry.current.settled) captureEntry(current);
          skippedBlur.current = undefined;
          exitHandle.current = focusPort?.capture(event.currentTarget);
        }
      }}
      onBlur={() => {
        exitHandle.current = undefined;
        if (skippedBlur.current === token) {
          skippedBlur.current = undefined;
          return;
        }
        commit();
      }}
      onKeyDownCapture={event => {
        if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
        if (event.nativeEvent.isComposing || composing.current) {
          event.stopPropagation();
          return;
        }
        const text = event.currentTarget.value.trim();
        if (completeNumber.test(text) || legacyNumericPrefix.test(text)) return;
        event.preventDefault();
        event.stopPropagation();
        const current = authority();
        if (!current) return;
        const value = parse(event.currentTarget.value, current.min, current.max, current.dimension);
        if (value === undefined) return;
        const step = event.shiftKey ? 10 : event.altKey ? .01 : .1;
        const delta = event.key === 'ArrowUp' ? step : -step;
        const rounded = Math.round((value + delta) * 100) / 100;
        const bounded = Math.min(current.max, Math.max(current.min, rounded));
        change(String(bounded));
      }}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing || composing.current) return;
        if (event.key !== 'Enter' && event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        if (event.repeat || !authority()) return;
        const finishFocus = exitHandle.current?.prepareExit(event.currentTarget, event.key === 'Escape' ? 'cancel' : 'confirm');
        exitHandle.current = undefined;
        try {
          if (event.key === 'Escape') cancel();
          else if (!commit(event.altKey)) return;
          skippedBlur.current = document.activeElement === event.currentTarget ? token : undefined;
          event.currentTarget.blur();
          finishFocus?.finish();
        } finally {finishFocus?.cancel();}
      }} />
  </FormGroup>;
}
