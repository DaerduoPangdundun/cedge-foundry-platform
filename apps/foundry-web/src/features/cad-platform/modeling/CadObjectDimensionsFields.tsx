import {Callout} from '@blueprintjs/core';
import {useLayoutEffect, useMemo, useRef, useState} from 'react';
import type {cadEditorCopy} from '../i18n/cadEditorCopy';
import {CadCommittedNumberField} from './CadCommittedNumberField';
import type {CadInspectorDimensionAxisCommit} from './cadInspectorComponentCommit';
import {cadObjectDimensions} from './cadObjectDimensions';
import type {CadModelingController} from './useCadModeling';

/** Object-axis dimensions derived from the accepted component tessellation. */
export function CadObjectDimensionsFields({model, ownerKey, canEdit, editor}: {
  model: CadModelingController;
  ownerKey: string;
  canEdit: boolean;
  editor: ReturnType<typeof cadEditorCopy>;
}) {
  const component = model.selectedComponent;
  const context = model.historyContext;
  const dimensions = useMemo(() => cadObjectDimensions(model.result, component), [model.result, component]);
  const resultEpoch = useMemo(() => crypto.randomUUID(), [model.result]);
  const key = JSON.stringify([ownerKey, resultEpoch]);
  type Baseline = Omit<CadInspectorDimensionAxisCommit, 'kind' | 'axis' | 'value' | 'publishGuard'>;
  const committed = useRef<{key: string; model: CadModelingController; baseline: Baseline} | null>(null);
  const [failure, setFailure] = useState<string>();
  const available = Boolean(canEdit && !model.busy && !model.source && dimensions
    && model.result && component && context?.entryId && model.commitInspectorComponent);

  useLayoutEffect(() => {
    if (!available || !component || !context?.entryId || !model.result) {
      committed.current = null;
      return;
    }
    const snapshot = {key, model, baseline: {
      scopeId: context.scopeId,
      entryId: context.entryId,
      navigationVersion: context.navigationVersion,
      selectionEpoch: model.selectionEpoch,
      id: component.id,
      acceptedResult: model.result,
      originalComponent: structuredClone(component),
    }};
    committed.current = snapshot;
    return () => { if (committed.current === snapshot) committed.current = null; };
  });

  function commit(axis: 0 | 1 | 2, value: number) {
    const snapshot = committed.current;
    if (!snapshot || snapshot.key !== key || !available) return;
    const accepted = snapshot.model.commitInspectorComponent?.({
      ...snapshot.baseline, kind: 'dimensions-axis', axis, value,
      publishGuard: () => committed.current === snapshot && available,
    });
    setFailure(accepted ? undefined : key);
  }

  if (!component) return null;
  return <div data-testid="cad-object-dimensions">
    <div className="cad-native-transform-vector">
      <strong>{editor.dimensionsMesh} (m)</strong>
      {dimensions ? <div>{([0, 1, 2] as const).map(axis => {
        const min = dimensions.spans[axis] * 1e-6;
        const max = dimensions.spans[axis] * 10000;
        const validBounds = Number.isFinite(min) && min > 0 && Number.isFinite(max) && max >= min;
        return <CadCommittedNumberField key={axis} ownerKey={key}
          label={`${editor.dimensions} ${'XYZ'[axis]}`} displayLabel={'XYZ'[axis]}
          value={dimensions.dimensions[axis]} dimension="length" min={min} max={max}
          inputHint={editor.numericLengthHint}
          disabled={!available || !dimensions.editable[axis] || !validBounds}
          onCommit={value => commit(axis, value)} />;
      })}</div> : <p className="cad-native-muted" role="status">{editor.dimensionsMeshUnavailable}</p>}
    </div>
    {dimensions ? <p className="cad-native-muted">{model.source ? editor.dimensionsMeshReadonly : editor.dimensionsMeshHint}</p> : null}
    {failure === key ? <Callout intent="warning" icon="warning-sign" role="alert">{editor.dimensionsMeshRejected}</Callout> : null}
  </div>;
}
