import {CadInspectorEditingFocusContext,useCadInspectorEditingFocus} from './useCadInspectorEditingFocus';
import type {CadInspectorEditingFocusPort} from './cadInspectorEditingFocus';
import {useCadInspectorNameDraft} from './useCadInspectorNameDraft';
import {useCadProfilePointsDraft} from './useCadProfilePointsDraft';
import {useCadInspectorTransformEdit} from './useCadInspectorTransformEdit';
import { CadCommittedNumberField } from './CadCommittedNumberField';
import {CadObjectDimensionsFields} from './CadObjectDimensionsFields';
import {CadSubtractiveCutFields} from './CadSubtractiveCutFields';
import { cadCopyTransform } from './cadObjectTransform';
import {cadSourceComponentLink,type CadSourceComponentLink} from "./cadSourceComponentLink";
import "../../../styles/vendor/blueprint-deferred-forms.scss";
import { Button, Callout, FormGroup, Icon, InputGroup, NumericInput, TextArea } from "@blueprintjs/core";
import { useLayoutEffect, useMemo, useRef } from "react";
import type { CadModelComponent } from "./cadModelingContracts";
import type { CadModelingController } from "./useCadModeling";
import { cadComponentName, type CadWorkspaceCopy } from "../i18n/cadWorkspaceCopy";
import { useI18n } from "../../../i18n/context";
import { cadEditorCopy, cadEditorObjectName, cadDisplayObjectName } from "../i18n/cadEditorCopy";
import { cadNumericDisplay } from "./cadNumericDisplay";

export function CadNumberField({ label, displayLabel, value, onChange, disabled = false, positive = false }: {
  label: string; displayLabel?: string; value: number; onChange: (value: number) => void; disabled?: boolean; positive?: boolean;
}) {
  const displayedValue=cadNumericDisplay(value);
  return <FormGroup label={displayLabel??label} className="cad-native-number-field">
    <NumericInput aria-label={label} value={displayedValue} disabled={disabled} min={positive ? .001 : -100000} max={100000}
      stepSize={.1} minorStepSize={.01} buttonPosition="none" fill
      onValueChange={next => { if (Number.isFinite(next)&&next!==displayedValue) onChange(next); }} />
  </FormGroup>;
}

export function CadModelInspector({ model, copy, canEdit = true, onLocateSource, ownerKey, editingFocus, transformVisibleIds }:  { model: CadModelingController; copy: CadWorkspaceCopy; canEdit?: boolean; onLocateSource?: (link:CadSourceComponentLink)=>void;ownerKey?:string;editingFocus?:CadInspectorEditingFocusPort;transformVisibleIds?:readonly string[] }) {
  const { locale } = useI18n(), editor = cadEditorCopy(locale);
  const component = model.selectedComponent;
  // The real controller's stable selection setter anchors its mounted authority.
  // A committed A -> B -> A switch gets a fresh nonce, even with reused IDs.
  const authority = typeof model.setSelectedId === 'function'
    ? model.setSelectedId
    : model.updateComponent;
  const authorityEpoch = useMemo(() => crypto.randomUUID(), [authority]);
  const context = model.historyContext;
  const editingFocusOwner = useMemo(() => ({}), [ownerKey, authorityEpoch, context?.scopeId,
    context?.navigationVersion, model.selectedId, model.selectionEpoch, component?.id, component?.kind, canEdit, model.busy]);
  const editingFocusContext = useCadInspectorEditingFocus(editingFocusOwner, editingFocus);
  const numericOwnerKey = JSON.stringify([
    ownerKey ?? null,
    authorityEpoch,
    context?.scopeId ?? null,
    context?.entryId ?? null,
    context?.navigationVersion ?? null,
    model.selectionEpoch,
    context?.ready ?? null,
    model.selectedId,
    component ?? null,
    canEdit,
    model.busy,
    model.source ?? null,
  ]);
  const numericCommitted = useRef<{
    key: string;
    model: CadModelingController;
    component: CadModelComponent | undefined;
    canEdit: boolean;
  } | null>(null);
  useLayoutEffect(() => {
    const committed = { key: numericOwnerKey, model, component, canEdit };
    numericCommitted.current = committed;
    return () => {
      if (numericCommitted.current === committed) numericCommitted.current = null;
    };
  });
  const commitNumeric = (
    changes: Partial<CadModelComponent>
      | ((current: CadModelComponent) => Partial<CadModelComponent>),
  ) => {
    const committed = numericCommitted.current;
    if (!committed || committed.key !== numericOwnerKey || !committed.canEdit
      || committed.model.busy || !committed.component
      || committed.model.selectedId !== committed.component.id
      || typeof committed.model.updateComponent !== 'function') return;
    const latest = committed.component;
    const changed = typeof changes === 'function' ? changes(latest) : changes;
    const context=committed.model.historyContext,commit=committed.model.commitInspectorComponent;
    if(!context?.entryId||!commit||!Number.isSafeInteger(committed.model.selectionEpoch)||committed.model.selectionEpoch<0)return;
    commit({kind:'component',scopeId:context.scopeId,entryId:context.entryId,selectionEpoch:committed.model.selectionEpoch,
      navigationVersion:context.navigationVersion,id:latest.id,originalComponent:latest,
      component:{...latest,...changed} as CadModelComponent,
      publishGuard:()=>numericCommitted.current===committed&&committed.canEdit&&!committed.model.busy
        &&committed.model.selectedId===latest.id});
  };
  const transformEdit = useCadInspectorTransformEdit({model, ownerKey:numericOwnerKey, canEdit, visibleIds:transformVisibleIds});
  const transformSelectionHint = transformEdit.available && transformEdit.count > 1
    ? editor.numericMultiHint.replace('{count}', String(transformEdit.count)) : '';
  const sourceLink=component?cadSourceComponentLink(model.source,model.result,component.id):null;
  const acceptedComponent=component?model.result?.parameters.components.find(item=>item.id===component.id&&item.kind===component.kind):undefined;
  const metadata=acceptedComponent&&Array.isArray(model.result?.components)?model.result.components.filter(item=>item.id===acceptedComponent.id&&item.kind===acceptedComponent.kind):undefined;
  const selectedVolume=metadata?.length===1&&Number.isFinite(metadata[0]!.geometry.volumeM3)&&metadata[0]!.geometry.volumeM3>=0?metadata[0]!.geometry.volumeM3:undefined;
  const pointDraft = useCadProfilePointsDraft({
    model, profile: component?.kind === 'profile_extrusion' ? component : undefined,
    ownerKey, canEdit, invalidPoints: copy.invalidPoints,
  });
  const displayName = component ? cadDisplayObjectName(model.objectNames, component, locale) : "";
  const nameDraft = useCadInspectorNameDraft({model, component, displayName, ownerKey, canEdit, editingFocus: editingFocusContext});
  return <CadInspectorEditingFocusContext.Provider value={editingFocusContext}><div className="cad-native-inspector-content" data-testid="cad-model-properties">
    {model.parameters?.components.length&&(model.dirty||model.busy)?<div className="cad-native-rebuild-notice" role="status"><span>{model.busy?editor.generating:editor.pending}</span><Button small icon="refresh" text={editor.generate} loading={model.busy} disabled={!canEdit||model.busy||model.capabilities?.ready!==true} onClick={()=>{if(canEdit&&!model.busy)void model.generate();}}/></div>:null}
    <section className="cad-native-property-section"><fieldset disabled={!canEdit||model.busy} style={{border:0,padding:0,margin:0,minWidth:0}}>
      <div className="cad-native-section-label"><Icon icon="cube" /><span>{copy.parameters}</span><span className="cad-native-unit">m</span></div>
      {!component ? <p className="cad-native-muted">{copy.noSelection}</p> : <>
        <div className="cad-native-component-identity"><strong>{component.kind === "primitive" ? cadEditorObjectName(component, locale) : cadComponentName(component.kind, copy)}</strong>
          <InputGroup key={nameDraft.widgetKey} aria-label={editor.name} value={nameDraft.text} disabled={!canEdit || model.busy}
            onFocus={nameDraft.focus} onChange={event => nameDraft.change(event.currentTarget.value)}
            onBlur={nameDraft.blur} onKeyDown={nameDraft.keyDown} /><code>{component.id}</code></div>
        {!model.source ? <details className="cad-native-transform-fields" open><summary>{editor.transform}</summary>
          {transformSelectionHint?<p className="cad-native-muted" role="note">{transformSelectionHint}</p>:null}
          {transformEdit.failed?<Callout intent="warning" icon="warning-sign" role="alert">{editor.numericMultiRejected}</Callout>:null}
          {(["location", "rotation", "scale"] as const).map(field => <div key={field} className="cad-native-transform-vector">
            <strong>{editor[field]} {field === "location" ? "(m)" : field === "rotation" ? "(°)" : ""}</strong>
            <div>{([0, 1, 2] as const).map(axis => <CadCommittedNumberField dimension={field === "location" ? "length" : field === "rotation" ? "angle" : "scale"} inputHint={[field === "location" ? editor.numericLengthHint : field === "rotation" ? editor.numericAngleHint : editor.numericScaleHint,transformSelectionHint].filter(Boolean).join(" ")} selectionOwnerKey={transformEdit.ownerKey} onCommitSelected={transformEdit.available?(value,mode)=>transformEdit.commit(field,axis,value,mode,transformEdit.ownerKey):undefined} ownerKey={numericOwnerKey} key={axis} label={`${editor[field]} ${"XYZ"[axis]}`} displayLabel={"XYZ"[axis]}
              value={component.transform?.[field][axis] ?? (field === "scale" ? 1 : 0)} positive={field === "scale"} disabled={!canEdit || model.busy}
              onCommit={value => commitNumeric(current => {
                const transform = cadCopyTransform(current.transform);
                transform[field][axis] = value;
                return { transform };
              })} />)}</div>
          </div>)}
        </details> : null}
        <CadObjectDimensionsFields model={model} ownerKey={numericOwnerKey} canEdit={canEdit} editor={editor} />
        {canEdit&&model.source&&model.source.selections.length>1?<p className="cad-native-muted" role="note">{copy.sourceBatchDimensionsHint}</p>:null}
        <div className="cad-native-fields">
          {component.kind !== "primitive" ? <><CadCommittedNumberField dimension="length" inputHint={editor.numericLengthHint} ownerKey={numericOwnerKey} label={`${copy.height} (m)`} value={component.height} positive disabled={!canEdit || model.busy} onCommit={height => commitNumeric({ height })} />
          <CadCommittedNumberField dimension="length" inputHint={editor.numericLengthHint} ownerKey={numericOwnerKey} label={`${copy.base} (m)`} value={component.base} disabled={!canEdit || model.busy} onCommit={base => commitNumeric({ base })} /></> : null}
          {component.kind === "primitive" && component.primitive==='cylinder' && model.source?.kind==='circle_extrusion' ? <>
            <CadCommittedNumberField dimension="length" inputHint={editor.numericLengthHint} ownerKey={numericOwnerKey} label={`${copy.height} (m)`} value={component.depth!} positive disabled={!canEdit||model.busy} onCommit={depth => commitNumeric(current => {
              if (current.kind !== 'primitive') return {};
              const transform = current.transform!;
              return { depth, transform: { ...transform, location: [
                transform.location[0], transform.location[1],
                transform.location[2] + (depth - current.depth!) / 2,
              ] } };
            })}/>
            <CadCommittedNumberField dimension="length" inputHint={editor.numericLengthHint} ownerKey={numericOwnerKey} label={`${copy.base} (m)`} value={component.transform!.location[2]-component.depth!/2} disabled={!canEdit||model.busy} onCommit={base => commitNumeric(current => {
              if (current.kind !== 'primitive') return {};
              const transform = current.transform!;
              return { transform: { ...transform, location: [
                transform.location[0], transform.location[1], base + current.depth! / 2,
              ] } };
            })}/>
            <CadCommittedNumberField dimension="length" inputHint={editor.numericLengthHint} ownerKey={numericOwnerKey} label={`${editor.radius} (m)`} value={component.radius!} positive disabled onCommit={()=>{}}/>
          </> : component.kind === "primitive" ? <>
            {(["size", "radius", "radius2", "depth", "minorRadius"] as const).filter(field => component[field] !== undefined).map(field => <CadCommittedNumberField dimension="length" inputHint={editor.numericLengthHint} ownerKey={numericOwnerKey} key={field}
              label={`${field === "radius2" ? editor.topRadius : editor[field]} (m)`} value={component[field]!} positive={field !== "radius2"} disabled={!canEdit || model.busy}
              onCommit={value => commitNumeric({ [field]: value })} />)}
          </> : component.kind === "wall" ? <>
            <CadCommittedNumberField dimension="length" inputHint={editor.numericLengthHint} ownerKey={numericOwnerKey} label={`${copy.thickness} (m)`} value={component.thickness} positive disabled={!canEdit || model.busy} onCommit={thickness => commitNumeric({ thickness })} />
            {(["start", "end"] as const).map(key => <div className="cad-native-coordinate-pair" key={key}>
              {[0, 1].map(axis => <CadCommittedNumberField dimension="length" inputHint={editor.numericLengthHint} ownerKey={numericOwnerKey} key={axis} label={`${copy[key]} ${axis === 0 ? "X" : "Y"}`} value={component[key][axis]!}
                disabled={!canEdit || model.busy || Boolean(model.source)} onCommit={value => commitNumeric(current => {
                  if (current.kind !== 'wall') return {};
                  const point: [number, number] = [...current[key]];
                  point[axis] = value;
                  return { [key]: point };
                })} />)}
            </div>)}
          </> : component.kind === "slab" ? <>
            <CadCommittedNumberField dimension="length" inputHint={editor.numericLengthHint} ownerKey={numericOwnerKey} label={`${copy.width} (m)`} value={component.width} positive disabled={!canEdit || model.busy} onCommit={width => commitNumeric({ width })} />
            <CadCommittedNumberField dimension="length" inputHint={editor.numericLengthHint} ownerKey={numericOwnerKey} label={`${copy.depth} (m)`} value={component.depth} positive disabled={!canEdit || model.busy} onCommit={depth => commitNumeric({ depth })} />
            <div className="cad-native-coordinate-pair">
              <CadCommittedNumberField dimension="length" inputHint={editor.numericLengthHint} ownerKey={numericOwnerKey} label="X" value={component.x} disabled={!canEdit || model.busy} onCommit={x => commitNumeric({ x })} />
              <CadCommittedNumberField dimension="length" inputHint={editor.numericLengthHint} ownerKey={numericOwnerKey} label="Y" value={component.y} disabled={!canEdit || model.busy} onCommit={y => commitNumeric({ y })} />
            </div>
          </> : <FormGroup label={copy.advanced}>
            <TextArea aria-label={copy.advanced} value={pointDraft.text} fill rows={5} disabled={!canEdit || model.busy} onFocus={pointDraft.focus} onBlur={pointDraft.blur} onChange={event => pointDraft.change(event.currentTarget.value)} />
            {pointDraft.error ? <p role="alert">{pointDraft.error}</p> : null}
            <Button small text={copy.apply} disabled={!canEdit || model.busy} onClick={pointDraft.apply} />
          </FormGroup>}
        </div>
        {!model.source&&(component.kind==='slab'||component.kind==='profile_extrusion')?<CadSubtractiveCutFields component={component}
          locale={locale} ownerKey={numericOwnerKey} disabled={!canEdit||model.busy} onChange={cuts=>commitNumeric({cuts})}/>:null}
        {component.kind === "wall" && component.openings?.length ? <div className="cad-native-openings">{component.openings.map((opening, index) => <div className="cad-native-opening" key={`${index}-${opening.kind}`}>
          <div className="cad-native-opening-title"><strong>{opening.kind === "door" ? copy.door : copy.window} {index + 1}</strong>
            <Button icon="cross" minimal small aria-label={`${copy.remove} ${index + 1}`} disabled={!canEdit || model.busy} onClick={() => commitNumeric({ openings: component.openings?.filter((_, item) => item !== index) })} /></div>
          <div className="cad-native-coordinate-pair">
            <CadCommittedNumberField dimension="length" inputHint={editor.numericLengthHint} ownerKey={numericOwnerKey} label={`${copy.width} (m)`} value={opening.width} positive disabled={!canEdit || model.busy} onCommit={width => commitNumeric(current => {
                if (current.kind !== 'wall') return {};
                return { openings: current.openings?.map((old, item) =>
                  item === index ? { ...old, width } : old) };
              })} />
            <CadCommittedNumberField dimension="length" inputHint={editor.numericLengthHint} ownerKey={numericOwnerKey} label={`${copy.height} (m)`} value={opening.height} positive disabled={!canEdit || model.busy} onCommit={height => commitNumeric(current => {
                if (current.kind !== 'wall') return {};
                return { openings: current.openings?.map((old, item) =>
                  item === index ? { ...old, height } : old) };
              })} />
            <CadCommittedNumberField dimension="length" inputHint={editor.numericLengthHint} ownerKey={numericOwnerKey} label={`${copy.offset} (m)`} value={opening.offset} disabled={!canEdit || model.busy} onCommit={offset => commitNumeric(current => {
                if (current.kind !== 'wall') return {};
                return { openings: current.openings?.map((old, item) =>
                  item === index ? { ...old, offset } : old) };
              })} />
            <CadCommittedNumberField dimension="length" inputHint={editor.numericLengthHint} ownerKey={numericOwnerKey} label={`${copy.sill} (m)`} value={opening.sill} disabled={!canEdit || model.busy} onCommit={sill => commitNumeric(current => {
                if (current.kind !== 'wall') return {};
                return { openings: current.openings?.map((old, item) =>
                  item === index ? { ...old, sill } : old) };
              })} />
          </div>
        </div>)}</div> : null}
      </>}
    </fieldset></section>
    {model.parameters && model.dirty ? <section className="cad-native-property-section"><p className="cad-native-muted">{editor.pending}</p>
      <Button fill intent="primary" icon="refresh" text={editor.generate} disabled={!canEdit || model.busy || model.capabilities?.ready !== true} loading={model.busy} onClick={() => {if(canEdit&&!model.busy)void model.generate();}} /></section> : null}
    {model.source ? <section className="cad-native-property-section"><div className="cad-native-section-label"><Icon icon="link" />{copy.currentComponentSource}</div>
      {sourceLink?<><strong>{sourceLink.file.name}</strong><p>{copy.sourceHandle}: <span data-testid="cad-selected-source-handle">{sourceLink.handle}</span></p>{onLocateSource?<Button small icon="locate" text={copy.locateSource} disabled={model.busy} onClick={()=>onLocateSource(sourceLink)}/>:null}</>:<p className="cad-native-muted">{component?copy.sourceLinkUnavailable:copy.noSelection}</p>}
      <p className="cad-native-muted">{copy.readonlySource}</p>
      <details><summary>{copy.allSourceLines} ({model.source.selections.length})</summary><p>{model.source.file.name}</p><p>{model.source.selections.map(item=>item.handle).join(", ")}</p></details>
    </section> : null}
    {model.result ? <section className="cad-native-property-section"><div className="cad-native-section-label"><Icon icon="properties" />{model.dirty ? copy.snapshot : copy.latest}</div>
      {model.dirty?<p className="cad-native-muted" role="status">{copy.lastGeneratedVolumes}</p>:null}
      <dl className="cad-native-property-list">{component?<div><dt>{copy.selectedComponentVolume}</dt><dd data-testid="cad-selected-component-volume">{selectedVolume===undefined?copy.quantityUnavailable:`${selectedVolume.toLocaleString(undefined,{maximumFractionDigits:6})} m³`}</dd></div>:null}<div><dt>{copy.modelNetVolume}</dt><dd data-testid="cad-model-volume">{model.result.geometry.volumeM3.toLocaleString(undefined, { maximumFractionDigits: 6 })} m³</dd></div>
        <div><dt>{copy.solids}</dt><dd>{model.result.geometry.solidCount}</dd></div><div><dt>{copy.components}</dt><dd>{model.result.parameters.components.length}</dd></div></dl>
      <p className="cad-native-muted">{copy.volumeBasisHint}</p>
      <span className="cad-native-review-status"><Icon icon="annotation" size={12} />{copy.review}</span>
    </section> : null}
  </div></CadInspectorEditingFocusContext.Provider>;
}
