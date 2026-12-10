import {useMemo} from 'react';
import {cadTransformGizmoCopy} from '../i18n/cadTransformGizmoCopy';
import {cadIsViewportTransformTool} from './cadViewportTransformTools';
import {useI18n} from '../../../i18n/context';
import {cad3dCursorCopy} from '../i18n/cad3dCursorCopy';
import type {CadViewportModel} from './cadViewportDisplayModel';
import type {CadViewportCopy} from '../i18n/cadViewportCopy';
import type {CadViewportControls} from './useCadViewportControls';
import {CadViewportObjectCaption} from './CadViewportObjectCaption';
import {cadViewportSelectionMembership, cadViewportStatistics} from './cadViewportStatistics';

export {cadViewportStatistics} from './cadViewportStatistics';

interface ObjectInfoProps {
  copy: CadViewportCopy;
  model: CadViewportModel | null;
  selectedId: string;
  selectedIds?: readonly string[];
  objectLabels?: ReadonlyMap<string, string>;
}

function useObjectStatistics(model: CadViewportModel | null, selectedId: string, selectedIds?: readonly string[]) {
  // Accepted display snapshots retain their identity until geometry changes.
  // Selection arrays can be recreated by visibility filtering on camera updates.
  const selectionKey = selectedIds === undefined ? null : JSON.stringify(selectedIds);
  return useMemo(() => {
    const members: string[] | undefined = selectionKey === null ? undefined : JSON.parse(selectionKey);
    return {
      stats: cadViewportStatistics(model, selectedId, members),
      selected: members === undefined ? undefined : cadViewportSelectionMembership(model, members),
    };
  }, [model, selectedId, selectionKey]);
}

export function CadViewportState({controls, copy, model, selectedId, selectedIds, objectLabels, activeLightName}: ObjectInfoProps & {controls: CadViewportControls; activeLightName?: string}) {
  const {locale} = useI18n();
  const {stats, selected} = useObjectStatistics(model, selectedId, selectedIds);
  const designation = controls.viewDesignation === undefined ? controls.activeView : controls.viewDesignation;
  const tool = controls.tool === 'cursor' ? cad3dCursorCopy(locale).toolLabel
    : controls.tool === 'box-select' ? copy.boxSelect
    : cadIsViewportTransformTool(controls.tool) ? cadTransformGizmoCopy(locale)[controls.tool] : copy[controls.tool];
  return <div className="cad-viewport-state" data-testid="cad-viewport-state">
    <span>{designation ? (designation === 'isometric' ? copy.iso : copy[designation]) : copy.userView} · {copy[controls.projection]}</span>
    <span>{tool} · {controls.wireframe ? copy.wire : copy.solid}</span>
    <span>WCS · m{controls.showGrid ? ` · ${copy.gridUnit}` : ''}</span>
    <span>{copy.allModel}: {stats.vertices} {copy.vertices} · {stats.triangles} {copy.triangles}</span>
    {controls.localView ? <span>{copy.isolate}: {controls.localView.ids.length}</span> : null}
    {selected !== undefined ? <span className="cad-viewport-selection-summary">
      <span>{copy.selectedObjects}: {activeLightName?1:selected.length} · </span>
      <span className="cad-viewport-active-object"><span>{copy.activeObject}: </span>{activeLightName?
        <span className="cad-viewport-object-caption" title={activeLightName}>{activeLightName}</span>:
        <CadViewportObjectCaption id={selectedId} labels={objectLabels} empty={copy.noActiveObject}/>}</span>
    </span> : null}
  </div>;
}

export function CadViewportProperties({copy, model, selectedId, selectedIds, objectLabels, modelIdentity}: ObjectInfoProps & {modelIdentity?: string}) {
  const {stats, selected} = useObjectStatistics(model, selectedId, selectedIds);
  if (!model) return null;
  const bounds = model.geometry.boundsMetres;
  const number = (value: number) => Number.isFinite(value) ? value.toLocaleString(undefined, {maximumFractionDigits: 6}) : '—';
  return <section className="cad-native-property-section cad-viewport-properties" aria-label={copy.statistics}>
    <strong>{copy.allModel} · {copy.bounds}</strong>
    <dl>
      {modelIdentity ? <div><dt>{copy.modelId}</dt><dd><code>{modelIdentity}</code></dd></div> : null}
      {['X', 'Y', 'Z'].map((axis, index) => <div key={axis}><dt>{axis} · m</dt><dd>{number(bounds[index])} … {number(bounds[index + 3])}</dd></div>)}
      <div><dt>{copy.vertices}</dt><dd>{stats.vertices}</dd></div>
      <div><dt>{copy.triangles}</dt><dd>{stats.triangles}</dd></div>
      <div><dt>{copy.unit}</dt><dd>m · {copy.gridUnit}</dd></div>
      {selected === undefined ? <div><dt>{copy.selected}</dt><dd className="cad-viewport-object-value"><CadViewportObjectCaption id={selectedId} labels={objectLabels} empty={copy.noSelection}/></dd></div>
        : <><div><dt>{copy.selectedObjects}</dt><dd>{selected.length}</dd></div>
          <div><dt>{copy.activeObject}</dt><dd className="cad-viewport-object-value"><CadViewportObjectCaption id={selectedId} labels={objectLabels} empty={copy.noActiveObject}/></dd></div></>}
      {(selected === undefined ? Boolean(selectedId) : selected.length > 0) ? <>
        <div><dt>{copy.vertices} · {selected === undefined ? copy.selected : copy.selectedObjects}</dt><dd>{stats.selectedVertices}</dd></div>
        <div><dt>{copy.triangles} · {selected === undefined ? copy.selected : copy.selectedObjects}</dt><dd>{stats.selectedTriangles}</dd></div>
      </> : null}
    </dl>
  </section>;
}
