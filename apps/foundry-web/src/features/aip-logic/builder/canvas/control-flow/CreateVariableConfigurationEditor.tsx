import { FormGroup, HTMLSelect, InputGroup, NumericInput, TextArea } from "@blueprintjs/core";
import "../../../../../styles/vendor/blueprint-deferred-forms.scss";
import { useEffect, useState } from "react";
import type { LogicBlockDefinition, LogicParameterDefinition } from "../../../../../shared/types";
import { useI18n } from "../../../../../i18n/context";
import type { MessageKey } from "../../../../../i18n/core";

type CreateVariableMode =
  | "formula"
  | "aggregation"
  | "join"
  | "collection"
  | "object_set"
  | "batch"
  | "table"
  | "text"
  | "identity"
  | "proposal";

export function CreateVariableConfigurationEditor({
  availableValues,
  block,
  disabled,
  onUpdate
}: {
  availableValues: LogicParameterDefinition[];
  block: LogicBlockDefinition;
  disabled: boolean;
  onUpdate: (
    blockId: string,
    blockPatch: Partial<LogicBlockDefinition>,
    outputPatch?: Partial<LogicParameterDefinition>
  ) => void;
}) {
  const copy = useCreateVariableCopy();
  const mode = configuredMode(block);
  if (block.semanticSearch) return null;
  const setMode = (nextMode: CreateVariableMode) =>
    onUpdate(block.id, modePatch(nextMode, availableValues), outputPatch(nextMode, availableValues));

  return (
    <div className="logic-builder-variable-configuration logic-builder-variable-expression">
      <FormGroup label={copy.computation}>
        <HTMLSelect
          aria-label={copy.computation}
          disabled={disabled}
          fill
          value={mode}
          onChange={(event) => setMode(event.currentTarget.value as CreateVariableMode)}
        >
          <option value="formula">{copy.formula}</option>
          <option value="aggregation">{copy.aggregation}</option>
          <option value="join">{copy.join}</option>
          <option value="collection">{copy.collection}</option>
          <option value="object_set">{copy.objectSetOperation}</option>
          <option value="batch">{copy.objectKeyedBatch}</option>
          <option value="table">{copy.tableProjection}</option>
          <option value="text">{copy.textProjection}</option>
          <option value="identity">{copy.identityResolution}</option>
          <option value="proposal">{copy.governedMutationProposal}</option>
        </HTMLSelect>
      </FormGroup>
      {mode === "formula" ? (
        <TextArea
          aria-label={copy.formulaExpression}
          disabled={disabled}
          fill
          placeholder="clamp(input.value, 0, 100)"
          value={block.calculationSource ?? ""}
          onChange={(event) => onUpdate(block.id, {
            calculationSource: event.currentTarget.value,
            calculation: undefined
          })}
        />
      ) : null}
      {mode === "aggregation" && block.aggregation ? (
        <AggregationEditor
          availableValues={availableValues}
          block={block}
          disabled={disabled}
          onUpdate={onUpdate}
        />
      ) : null}
      {mode === "join" && block.joinCalculation ? (
        <JoinEditor
          availableValues={availableValues}
          block={block}
          disabled={disabled}
          onUpdate={onUpdate}
        />
      ) : null}
      {mode === "collection" && block.collectionCalculation ? (
        <CollectionEditor
          availableValues={availableValues}
          block={block}
          disabled={disabled}
          onUpdate={onUpdate}
        />
      ) : null}
      {mode === "object_set" && block.objectSetOperation ? (
        <ObjectSetEditor block={block} disabled={disabled} onUpdate={onUpdate} />
      ) : null}
      {mode === "batch" && block.batchCalculation ? (
        <BatchEditor
          availableValues={availableValues}
          block={block}
          disabled={disabled}
          onUpdate={onUpdate}
        />
      ) : null}
      {mode === "table" && block.table ? (
        <TableEditor
          availableValues={availableValues}
          block={block}
          disabled={disabled}
          onUpdate={onUpdate}
        />
      ) : null}
      {mode === "text" && block.textProjection ? (
        <TextProjectionEditor
          availableValues={availableValues}
          block={block}
          disabled={disabled}
          onUpdate={onUpdate}
        />
      ) : null}
      {mode === "identity" && block.identityResolution ? (
        <IdentityResolutionEditor
          availableValues={availableValues}
          block={block}
          disabled={disabled}
          onUpdate={onUpdate}
        />
      ) : null}
      {mode === "proposal" && block.governedMutationProposal ? (
        <GovernedMutationProposalEditor
          availableValues={availableValues}
          block={block}
          disabled={disabled}
          onUpdate={onUpdate}
        />
      ) : null}
    </div>
  );
}

type EditorProps = {
  block: LogicBlockDefinition;
  disabled: boolean;
  onUpdate: (
    blockId: string,
    blockPatch: Partial<LogicBlockDefinition>,
    outputPatch?: Partial<LogicParameterDefinition>
  ) => void;
};

function AggregationEditor({
  availableValues,
  block,
  disabled,
  onUpdate
}: EditorProps & { availableValues: LogicParameterDefinition[] }) {
  const copy = useCreateVariableCopy();
  const configuration = block.aggregation!;
  const definition = configuration.definition;
  const update = (
    patch: Partial<typeof configuration>,
    definitionPatch: Partial<typeof definition> = {}
  ) => onUpdate(block.id, {
    aggregation: {
      ...configuration,
      ...patch,
      definition: { ...definition, ...definitionPatch }
    }
  }, {
    type: (definitionPatch.dimensions ?? definition.dimensions).length ? "object" : "number"
  });
  return (
    <>
      <ValueSelect
        availableValues={availableValues}
        disabled={disabled}
        label={copy.sourceObjectSetOrList}
        value={configuration.sourceRef}
        onChange={(sourceRef) => update({ sourceRef })}
      />
      <FormGroup label={copy.reducer}>
        <HTMLSelect
          disabled={disabled}
          fill
          value={definition.reducer}
          onChange={(event) => update({}, {
            reducer: event.currentTarget.value as typeof definition.reducer,
            percentile: event.currentTarget.value === "percentile" ? definition.percentile ?? 50 : undefined
          })}
        >
          {[
            "count", "sum", "average", "min", "max", "cardinality", "median", "percentile",
            "variance_population", "variance_sample",
            "standard_deviation_population", "standard_deviation_sample"
          ].map((reducer) => <option key={reducer} value={reducer}>{copy.reducerLabels[reducer] ?? reducer}</option>)}
        </HTMLSelect>
      </FormGroup>
      {definition.reducer !== "count" ? (
        <FormGroup label={copy.valuePropertyPath}>
          <InputGroup
            disabled={disabled}
            placeholder="properties.value"
            value={definition.valuePath ?? ""}
            onChange={(event) => update({}, { valuePath: event.currentTarget.value })}
          />
        </FormGroup>
      ) : null}
      {definition.reducer === "percentile" ? (
        <FormGroup label={copy.percentile}>
          <NumericInput
            disabled={disabled}
            fill
            max={100}
            min={0}
            value={definition.percentile ?? 50}
            onValueChange={(value) => update({}, { percentile: value })}
          />
        </FormGroup>
      ) : null}
      <FormGroup helperText={copy.groupPathsHelp} label={copy.groupPaths}>
        <InputGroup
          disabled={disabled}
          placeholder="properties.status, properties.region"
          value={definition.dimensions.map((dimension) => dimension.path).join(", ")}
          onChange={(event) => {
            const dimensions = event.currentTarget.value
              .split(",")
              .map((path) => path.trim())
              .filter(Boolean)
              .slice(0, 2)
              .map((path, index) => ({ id: `group${index + 1}`, path }));
            update({}, { dimensions: dimensions as typeof definition.dimensions });
          }}
        />
      </FormGroup>
    </>
  );
}

function JoinEditor({
  availableValues,
  block,
  disabled,
  onUpdate
}: EditorProps & { availableValues: LogicParameterDefinition[] }) {
  const copy = useCreateVariableCopy();
  const configuration = block.joinCalculation!;
  const definition = configuration.definition;
  const update = (
    patch: Partial<typeof configuration>,
    definitionPatch: Partial<typeof definition> = {}
  ) => onUpdate(block.id, {
    joinCalculation: {
      ...configuration,
      ...patch,
      definition: { ...definition, ...definitionPatch }
    }
  });
  return (
    <>
      <ValueSelect availableValues={availableValues} disabled={disabled} label={copy.leftSource} value={configuration.leftSourceRef} onChange={(leftSourceRef) => update({ leftSourceRef })} />
      <ValueSelect availableValues={availableValues} disabled={disabled} label={copy.rightSource} value={configuration.rightSourceRef} onChange={(rightSourceRef) => update({ rightSourceRef })} />
      <FormGroup label={copy.joinType}>
        <HTMLSelect disabled={disabled} fill value={definition.joinType} onChange={(event) => update({}, { joinType: event.currentTarget.value as typeof definition.joinType })}>
          <option value="inner">{copy.innerJoin}</option>
          <option value="left">{copy.leftJoin}</option>
        </HTMLSelect>
      </FormGroup>
      <FormGroup label={copy.cardinality}>
        <HTMLSelect disabled={disabled} fill value={definition.cardinality} onChange={(event) => update({}, { cardinality: event.currentTarget.value as typeof definition.cardinality })}>
          <option value="one_to_one">{copy.oneToOne}</option>
          <option value="many_to_one">{copy.manyToOne}</option>
          <option value="one_to_many">{copy.oneToMany}</option>
        </HTMLSelect>
      </FormGroup>
      <TextField disabled={disabled} label={copy.leftKeyPath} value={definition.leftKeyPath} onChange={(leftKeyPath) => update({}, { leftKeyPath })} />
      <TextField disabled={disabled} label={copy.rightKeyPath} value={definition.rightKeyPath} onChange={(rightKeyPath) => update({}, { rightKeyPath })} />
      <TextField disabled={disabled} label={copy.leftAlias} value={definition.leftAlias} onChange={(leftAlias) => update({}, { leftAlias })} />
      <TextField disabled={disabled} label={copy.rightAlias} value={definition.rightAlias} onChange={(rightAlias) => update({}, { rightAlias })} />
    </>
  );
}

function CollectionEditor({
  availableValues,
  block,
  disabled,
  onUpdate
}: EditorProps & { availableValues: LogicParameterDefinition[] }) {
  const copy = useCreateVariableCopy();
  const configuration = block.collectionCalculation!;
  const definition = configuration.definition;
  const update = (
    patch: Partial<typeof configuration>,
    definitionPatch: Partial<typeof definition> = {}
  ) => {
    const nextDefinition = { ...definition, ...definitionPatch };
    onUpdate(block.id, {
      collectionCalculation: { ...configuration, ...patch, definition: nextDefinition }
    }, {
      type: nextDefinition.outputType,
      elementType: nextDefinition.elementType,
      mapValueType: nextDefinition.mapValueType,
      rangeValueType: nextDefinition.rangeValueType
    });
  };
  return (
    <>
      <FormGroup label={copy.operation}>
        <HTMLSelect disabled={disabled} fill value={definition.operation} onChange={(event) => update({}, { operation: event.currentTarget.value as typeof definition.operation })}>
          {["concat", "distinct", "sort", "slice", "set_union", "set_intersect", "set_subtract", "map_keys", "map_values", "map_entries", "range_contains"]
            .map((operation) => <option key={operation} value={operation}>{copy.operationLabels[operation] ?? operation}</option>)}
        </HTMLSelect>
      </FormGroup>
      <FormGroup helperText={copy.sourcesHelp} label={copy.sources}>
        <InputGroup
          disabled={disabled}
          list="logic-create-variable-values"
          value={configuration.sourceRefs.join(", ")}
          onChange={(event) => update({
            sourceRefs: event.currentTarget.value.split(",").map((value) => value.trim()).filter(Boolean)
          })}
        />
      </FormGroup>
      <FormGroup label={copy.outputCollectionType}>
        <HTMLSelect disabled={disabled} fill value={definition.outputType} onChange={(event) => update({}, { outputType: event.currentTarget.value as typeof definition.outputType })}>
          {["array", "list", "set", "map", "range"].map((type) => <option key={type} value={type}>{copy.collectionTypeLabels[type] ?? type}</option>)}
        </HTMLSelect>
      </FormGroup>
      <datalist id="logic-create-variable-values">
        {availableValues.map((value) => <option key={value.id} value={value.id} />)}
      </datalist>
    </>
  );
}

function ObjectSetEditor({ block, disabled, onUpdate }: EditorProps) {
  const copy = useCreateVariableCopy();
  const configuration = block.objectSetOperation!;
  const definition = configuration.definition;
  const update = (
    patch: Partial<typeof configuration>,
    definitionPatch: Partial<typeof definition> = {}
  ) => onUpdate(block.id, {
    objectSetOperation: {
      ...configuration,
      ...patch,
      definition: { ...definition, ...definitionPatch }
    }
  });
  return (
    <>
      <FormGroup label={copy.operation}>
        <HTMLSelect disabled={disabled} fill value={definition.operation} onChange={(event) => update({}, { operation: event.currentTarget.value as typeof definition.operation })}>
          <option value="union">{copy.union}</option>
          <option value="intersect">{copy.intersect}</option>
          <option value="subtract">{copy.subtract}</option>
        </HTMLSelect>
      </FormGroup>
      <TextField disabled={disabled} label={copy.sourceObjectSets} value={configuration.sourceRefs.join(", ")} onChange={(value) => update({ sourceRefs: value.split(",").map((item) => item.trim()).filter(Boolean) })} />
      <TextField disabled={disabled} label={copy.identityPath} value={definition.identityPath} onChange={(identityPath) => update({}, { identityPath })} />
      <TextField disabled={disabled} label={copy.objectTypePath} value={definition.objectTypePath} onChange={(objectTypePath) => update({}, { objectTypePath })} />
    </>
  );
}

function BatchEditor({
  availableValues,
  block,
  disabled,
  onUpdate
}: EditorProps & { availableValues: LogicParameterDefinition[] }) {
  const copy = useCreateVariableCopy();
  const configuration = block.batchCalculation!;
  const update = (patch: Partial<typeof configuration>) => onUpdate(block.id, {
    batchCalculation: { ...configuration, ...patch }
  });
  return (
    <>
      <ValueSelect availableValues={availableValues} disabled={disabled} label={copy.sourceObjectSetOrList} value={configuration.sourceRef} onChange={(sourceRef) => update({ sourceRef })} />
      <TextField disabled={disabled} label={copy.identityPath} value={configuration.identityPath} onChange={(identityPath) => update({ identityPath })} />
      <FormGroup label={copy.perObjectFormula}>
        <TextArea disabled={disabled} fill value={configuration.calculationSource ?? ""} onChange={(event) => update({ calculationSource: event.currentTarget.value, calculation: undefined })} />
      </FormGroup>
    </>
  );
}

function TableEditor({
  availableValues,
  block,
  disabled,
  onUpdate
}: EditorProps & { availableValues: LogicParameterDefinition[] }) {
  const copy = useCreateVariableCopy();
  const configuration = block.table!;
  const [definitionDraft, setDefinitionDraft] = useState(() =>
    JSON.stringify(configuration.definition, null, 2));
  useEffect(() => {
    setDefinitionDraft(JSON.stringify(configuration.definition, null, 2));
  }, [configuration.definition]);
  return (
    <>
      <ValueSelect
        availableValues={availableValues}
        disabled={disabled}
        label={copy.sourceObjectSetOrList}
        value={configuration.sourceRef}
        onChange={(sourceRef) => onUpdate(block.id, {
          table: { ...configuration, sourceRef }
        })}
      />
      <FormGroup
        helperText={copy.projectionDefinitionHelp}
        label={copy.projectionDefinition}
      >
        <TextArea
          aria-label={copy.projectionDefinition}
          disabled={disabled}
          fill
          value={definitionDraft}
          onChange={(event) => {
            const nextDraft = event.currentTarget.value;
            setDefinitionDraft(nextDraft);
            try {
              const definition = JSON.parse(nextDraft) as typeof configuration.definition;
              if (!definition || typeof definition !== "object" || !Array.isArray(definition.fields)) return;
              onUpdate(block.id, { table: { ...configuration, definition } });
            } catch {
              // Keep invalid JSON local until the user completes the edit.
            }
          }}
        />
      </FormGroup>
    </>
  );
}

function TextProjectionEditor({
  availableValues,
  block,
  disabled,
  onUpdate
}: EditorProps & { availableValues: LogicParameterDefinition[] }) {
  const copy = useCreateVariableCopy();
  const configuration = block.textProjection!;
  const definition = configuration.definition;
  const update = (
    patch: Partial<typeof configuration>,
    definitionPatch: Partial<typeof definition> = {}
  ) => onUpdate(block.id, {
    textProjection: {
      ...configuration,
      ...patch,
      definition: { ...definition, ...definitionPatch }
    }
  }, { type: "string", elementType: undefined, objectTypeId: undefined });
  return (
    <>
      <ValueSelect
        availableValues={availableValues}
        disabled={disabled}
        label={copy.sourceFunctionValue}
        value={configuration.sourceRef}
        onChange={(sourceRef) => update({ sourceRef })}
      />
      <TextField
        disabled={disabled}
        label={copy.itemCollectionPaths}
        value={definition.itemSourcePaths.join(", ")}
        onChange={(value) => update({}, { itemSourcePaths: commaSeparated(value) })}
      />
      <TextField
        disabled={disabled}
        label={copy.itemTextPaths}
        value={definition.itemTextPaths.join(", ")}
        onChange={(value) => update({}, { itemTextPaths: commaSeparated(value) })}
      />
      <FormGroup
        helperText={copy.headerFieldsHelp}
        label={copy.headerFields}
      >
        <TextArea
          aria-label={copy.headerFields}
          disabled={disabled}
          fill
          value={(definition.headers ?? []).map((header) => `${header.label}=${header.valuePath}`).join("\n")}
          onChange={(event) => update({}, {
            headers: event.currentTarget.value
              .split(/\r?\n/)
              .map((line) => {
                const separatorIndex = line.indexOf("=");
                return separatorIndex < 1
                  ? null
                  : {
                    label: line.slice(0, separatorIndex).trim(),
                    valuePath: line.slice(separatorIndex + 1).trim()
                  };
              })
              .filter((header): header is { label: string; valuePath: string } =>
                Boolean(header?.label && header.valuePath))
          })}
        />
      </FormGroup>
      <FormGroup label={copy.maximumItems}>
        <NumericInput
          disabled={disabled}
          fill
          min={1}
          value={definition.maxItems ?? 100}
          onValueChange={(maxItems) => update({}, { maxItems })}
        />
      </FormGroup>
      <TextField
        disabled={disabled}
        label={copy.separator}
        value={definition.separator ?? "\n"}
        onChange={(separator) => update({}, { separator })}
      />
      <FormGroup label={copy.duplicateText}>
        <HTMLSelect
          disabled={disabled}
          fill
          value={definition.deduplicate === false ? "keep" : "remove"}
          onChange={(event) => update({}, { deduplicate: event.currentTarget.value !== "keep" })}
        >
          <option value="remove">{copy.removeDuplicates}</option>
          <option value="keep">{copy.keepDuplicates}</option>
        </HTMLSelect>
      </FormGroup>
    </>
  );
}

function ValueSelect({
  availableValues,
  disabled,
  label,
  value,
  onChange
}: {
  availableValues: LogicParameterDefinition[];
  disabled: boolean;
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const copy = useCreateVariableCopy();
  return (
    <FormGroup label={label}>
      <HTMLSelect disabled={disabled} fill value={value} onChange={(event) => onChange(event.currentTarget.value)}>
        <option value="">{copy.selectFunctionValue}</option>
        {availableValues.map((candidate) => (
          <option key={candidate.id} value={candidate.id}>{candidate.id} ({candidate.type})</option>
        ))}
      </HTMLSelect>
    </FormGroup>
  );
}

function TextField({
  disabled,
  label,
  value,
  onChange
}: {
  disabled: boolean;
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <FormGroup label={label}>
      <InputGroup disabled={disabled} value={value} onChange={(event) => onChange(event.currentTarget.value)} />
    </FormGroup>
  );
}

function IdentityResolutionEditor({
  availableValues,
  block,
  disabled,
  onUpdate
}: EditorProps & { availableValues: LogicParameterDefinition[] }) {
  const copy = useCreateVariableCopy();
  const configuration = block.identityResolution!;
  const update = (patch: Partial<typeof configuration>) => onUpdate(block.id, {
    identityResolution: { ...configuration, ...patch }
  }, { type: "object", objectTypeId: undefined, elementType: undefined });
  const updateSignal = (index: number, patch: Partial<(typeof configuration.signals)[number]>) => update({
    signals: configuration.signals.map((signal, signalIndex) => signalIndex === index ? { ...signal, ...patch } : signal)
  });
  return (
    <div className="logic-builder-identity-resolution-editor">
      <TextField
        disabled={disabled}
        label={copy.governedTargetObjectTypeId}
        value={configuration.objectTypeId}
        onChange={(objectTypeId) => update({ objectTypeId })}
      />
      <div className="logic-builder-identity-signals">
        {configuration.signals.map((signal, index) => (
          <fieldset key={`${signal.id}-${index}`}>
            <legend>{copy.identitySignal(index + 1)}</legend>
            <TextField disabled={disabled} label={copy.signalId} value={signal.id} onChange={(id) => updateSignal(index, { id })} />
            <TextField disabled={disabled} label={copy.signalLabel} value={signal.label ?? ""} onChange={(label) => updateSignal(index, { label })} />
            <ValueSelect
              availableValues={availableValues}
              disabled={disabled}
              label={copy.sourceFunctionValue}
              value={signal.sourceRef}
              onChange={(sourceRef) => updateSignal(index, { sourceRef })}
            />
            <TextField disabled={disabled} label={copy.targetOntologyPropertyId} value={signal.targetPropertyId} onChange={(targetPropertyId) => updateSignal(index, { targetPropertyId })} />
            <FormGroup label={copy.normalizer}>
              <HTMLSelect disabled={disabled} fill value={signal.normalizer} onChange={(event) => updateSignal(index, { normalizer: event.currentTarget.value as typeof signal.normalizer })}>
                <option value="exact">{copy.exact}</option>
                <option value="trim_lowercase">{copy.trimLowercase}</option>
                <option value="email">{copy.email}</option>
                <option value="digits">{copy.digitsOnly}</option>
              </HTMLSelect>
            </FormGroup>
            <FormGroup label={copy.weight}>
              <NumericInput disabled={disabled} fill max={1} min={0.01} stepSize={0.05} value={signal.weight} onValueChange={(weight) => updateSignal(index, { weight })} />
            </FormGroup>
            <label>
              <input checked={Boolean(signal.required)} disabled={disabled} type="checkbox" onChange={(event) => updateSignal(index, { required: event.currentTarget.checked })} />
              {copy.requireSignal}
            </label>
            {configuration.signals.length > 1 ? (
              <button disabled={disabled} type="button" onClick={() => update({ signals: configuration.signals.filter((_, signalIndex) => signalIndex !== index) })}>
                {copy.removeSignal}
              </button>
            ) : null}
          </fieldset>
        ))}
        <button
          disabled={disabled}
          type="button"
          onClick={() => update({
            signals: [...configuration.signals, {
              id: `signal-${configuration.signals.length + 1}`,
              sourceRef: availableValues[0]?.id ?? "",
              targetPropertyId: "",
              normalizer: "exact",
              weight: 1
            }]
          })}
        >
          {copy.addIdentitySignal}
        </button>
      </div>
      <FormGroup label={copy.candidateMinimumScore}>
        <NumericInput disabled={disabled} fill max={1} min={0} stepSize={0.05} value={configuration.candidateMinimumScore} onValueChange={(candidateMinimumScore) => update({ candidateMinimumScore })} />
      </FormGroup>
      <FormGroup label={copy.matchedMinimumScore}>
        <NumericInput disabled={disabled} fill max={1} min={0} stepSize={0.05} value={configuration.matchedMinimumScore} onValueChange={(matchedMinimumScore) => update({ matchedMinimumScore })} />
      </FormGroup>
      <FormGroup label={copy.uniqueMatchMargin}>
        <NumericInput disabled={disabled} fill max={1} min={0} stepSize={0.05} value={configuration.uniqueMatchMargin} onValueChange={(uniqueMatchMargin) => update({ uniqueMatchMargin })} />
      </FormGroup>
      <FormGroup label={copy.minimumMatchedSignals}>
        <NumericInput disabled={disabled} fill min={1} stepSize={1} value={configuration.minimumMatchedSignals} onValueChange={(minimumMatchedSignals) => update({ minimumMatchedSignals })} />
      </FormGroup>
      <FormGroup label={copy.maximumReturnedCandidates}>
        <NumericInput disabled={disabled} fill max={25} min={1} stepSize={1} value={configuration.maxCandidates} onValueChange={(maxCandidates) => update({ maxCandidates })} />
      </FormGroup>
      <FormGroup label={copy.governedScanLimit}>
        <NumericInput disabled={disabled} fill max={10_000} min={1} stepSize={50} value={configuration.scanLimit} onValueChange={(scanLimit) => update({ scanLimit })} />
      </FormGroup>
      <p>{copy.identitySafetyHelp}</p>
    </div>
  );
}

function GovernedMutationProposalEditor({
  availableValues,
  block,
  disabled,
  onUpdate
}: EditorProps & { availableValues: LogicParameterDefinition[] }) {
  const copy = useCreateVariableCopy();
  const configuration = block.governedMutationProposal!;
  const update = (patch: Partial<typeof configuration>) => onUpdate(block.id, {
    governedMutationProposal: { ...configuration, ...patch }
  }, { type: "action_proposal", objectTypeId: undefined, elementType: undefined });
  return (
    <div className="logic-builder-governed-proposal-editor">
      <ValueSelect availableValues={availableValues} disabled={disabled} label={copy.identityResolutionValue} value={configuration.identityRef} onChange={(identityRef) => update({ identityRef })} />
      <ValueSelect availableValues={availableValues} disabled={disabled} label={copy.proposedChangesList} value={configuration.changesRef} onChange={(changesRef) => update({ changesRef })} />
      <ValueSelect availableValues={availableValues} disabled={disabled} label={copy.immutableEvidenceId} value={configuration.evidenceIdRef} onChange={(evidenceIdRef) => update({ evidenceIdRef })} />
      <ValueSelect availableValues={availableValues} disabled={disabled} label={copy.evidenceSha256} value={configuration.evidenceDigestRef} onChange={(evidenceDigestRef) => update({ evidenceDigestRef })} />
      <ValueSelect availableValues={availableValues} disabled={disabled} label={copy.evidenceSourceUri} value={configuration.sourceUriRef} onChange={(sourceUriRef) => update({ sourceUriRef })} />
      <TextField disabled={disabled} label={copy.actionTypeAfterReview} value={configuration.actionTypeId ?? ""} onChange={(actionTypeId) => update({ actionTypeId: actionTypeId || undefined })} />
      <TextField
        disabled={disabled}
        label={copy.allowedTargetPropertyIds}
        value={configuration.allowedTargetFieldIds.join(", ")}
        onChange={(value) => update({
          allowedTargetFieldIds: Array.from(new Set(value.split(",").map((field) => field.trim()).filter(Boolean)))
        })}
      />
      <FormGroup label={copy.minimumFieldConfidence}>
        <NumericInput disabled={disabled} fill max={1} min={0} stepSize={0.05} value={configuration.minimumChangeConfidence} onValueChange={(minimumChangeConfidence) => update({ minimumChangeConfidence })} />
      </FormGroup>
      <FormGroup label={copy.maximumFieldChanges}>
        <NumericInput disabled={disabled} fill max={100} min={1} stepSize={1} value={configuration.maximumChanges} onValueChange={(maximumChanges) => update({ maximumChanges })} />
      </FormGroup>
      <label>
        <input checked={configuration.requireMatchedIdentity} disabled={disabled} type="checkbox" onChange={(event) => update({ requireMatchedIdentity: event.currentTarget.checked })} />
        {copy.requireUniqueIdentity}
      </label>
      <p>{copy.proposalSafetyHelp}</p>
    </div>
  );
}

function useCreateVariableCopy() {
  const i18n = useI18n();
  const t = (key: string, values?: Record<string, string | number>) =>
    i18n.t(`logic.createVariableConfig.${key}` as MessageKey, values);
  const labels = (prefix: string, values: readonly string[]): Record<string, string> =>
    Object.fromEntries(values.map((value) => [value, t(`${prefix}.${value}`)]));
  return {
    actionTypeAfterReview: t("actionTypeAfterReview"), addIdentitySignal: t("addIdentitySignal"),
    aggregation: t("aggregation"), allowedTargetPropertyIds: t("allowedTargetPropertyIds"),
    candidateMinimumScore: t("candidateMinimumScore"), cardinality: t("cardinality"),
    collection: t("collection"), computation: t("computation"), digitsOnly: t("digitsOnly"),
    duplicateText: t("duplicateText"), email: t("email"), evidenceSha256: t("evidenceSha256"),
    evidenceSourceUri: t("evidenceSourceUri"), exact: t("exact"), formula: t("formula"),
    formulaExpression: t("formulaExpression"), governedMutationProposal: t("governedMutationProposal"),
    governedScanLimit: t("governedScanLimit"), governedTargetObjectTypeId: t("governedTargetObjectTypeId"),
    groupPaths: t("groupPaths"), groupPathsHelp: t("groupPathsHelp"), headerFields: t("headerFields"),
    headerFieldsHelp: t("headerFieldsHelp"), identityPath: t("identityPath"),
    identityResolution: t("identityResolution"), identityResolutionValue: t("identityResolutionValue"),
    identitySafetyHelp: t("identitySafetyHelp"), identitySignal: (index: number) => t("identitySignal", { index }),
    immutableEvidenceId: t("immutableEvidenceId"), innerJoin: t("innerJoin"), intersect: t("intersect"),
    itemCollectionPaths: t("itemCollectionPaths"), itemTextPaths: t("itemTextPaths"), join: t("join"),
    joinType: t("joinType"), keepDuplicates: t("keepDuplicates"), leftAlias: t("leftAlias"),
    leftJoin: t("leftJoin"), leftKeyPath: t("leftKeyPath"), leftSource: t("leftSource"),
    manyToOne: t("manyToOne"), matchedMinimumScore: t("matchedMinimumScore"),
    maximumFieldChanges: t("maximumFieldChanges"), maximumItems: t("maximumItems"),
    maximumReturnedCandidates: t("maximumReturnedCandidates"), minimumFieldConfidence: t("minimumFieldConfidence"),
    minimumMatchedSignals: t("minimumMatchedSignals"), normalizer: t("normalizer"),
    objectKeyedBatch: t("objectKeyedBatch"), objectSetOperation: t("objectSetOperation"),
    objectTypePath: t("objectTypePath"), oneToMany: t("oneToMany"), oneToOne: t("oneToOne"),
    operation: t("operation"), outputCollectionType: t("outputCollectionType"), percentile: t("percentile"),
    perObjectFormula: t("perObjectFormula"), projectionDefinition: t("projectionDefinition"),
    projectionDefinitionHelp: t("projectionDefinitionHelp"), proposalSafetyHelp: t("proposalSafetyHelp"),
    proposedChangesList: t("proposedChangesList"), reducer: t("reducer"), removeDuplicates: t("removeDuplicates"),
    removeSignal: t("removeSignal"), requireSignal: t("requireSignal"), requireUniqueIdentity: t("requireUniqueIdentity"),
    rightAlias: t("rightAlias"), rightKeyPath: t("rightKeyPath"), rightSource: t("rightSource"),
    selectFunctionValue: t("selectFunctionValue"), separator: t("separator"), signalId: t("signalId"),
    signalLabel: t("signalLabel"), sourceFunctionValue: t("sourceFunctionValue"),
    sourceObjectSetOrList: t("sourceObjectSetOrList"), sourceObjectSets: t("sourceObjectSets"),
    sources: t("sources"), sourcesHelp: t("sourcesHelp"), subtract: t("subtract"),
    tableProjection: t("tableProjection"), targetOntologyPropertyId: t("targetOntologyPropertyId"),
    textProjection: t("textProjection"), trimLowercase: t("trimLowercase"), union: t("union"),
    uniqueMatchMargin: t("uniqueMatchMargin"), valuePropertyPath: t("valuePropertyPath"), weight: t("weight"),
    collectionTypeLabels: labels("collectionType", ["array", "list", "set", "map", "range"]),
    operationLabels: labels("operation", ["concat", "distinct", "sort", "slice", "set_union", "set_intersect", "set_subtract", "map_keys", "map_values", "map_entries", "range_contains"]),
    reducerLabels: labels("reducer", ["count", "sum", "average", "min", "max", "cardinality", "median", "percentile", "variance_population", "variance_sample", "standard_deviation_population", "standard_deviation_sample"])
  };
}

function configuredMode(block: LogicBlockDefinition): CreateVariableMode {
  if (block.aggregation) return "aggregation";
  if (block.joinCalculation) return "join";
  if (block.collectionCalculation) return "collection";
  if (block.objectSetOperation) return "object_set";
  if (block.batchCalculation) return "batch";
  if (block.table) return "table";
  if (block.textProjection) return "text";
  if (block.identityResolution) return "identity";
  if (block.governedMutationProposal) return "proposal";
  return "formula";
}

function modePatch(
  mode: CreateVariableMode,
  availableValues: LogicParameterDefinition[]
): Partial<LogicBlockDefinition> {
  const objectCollections = availableValues.filter((value) =>
    value.type === "object_set"
    || ((value.type === "array" || value.type === "list" || value.type === "set")
      && (!value.elementType || value.elementType === "object")));
  const collections = availableValues.filter((value) =>
    ["array", "list", "set", "map", "range"].includes(value.type));
  const clear: Partial<LogicBlockDefinition> = {
    calculation: undefined,
    calculationSource: undefined,
    batchCalculation: undefined,
    aggregation: undefined,
    table: undefined,
    objectSetOperation: undefined,
    collectionCalculation: undefined,
    joinCalculation: undefined,
    textProjection: undefined,
    semanticSearch: undefined,
    identityResolution: undefined,
    governedMutationProposal: undefined
  };
  if (mode === "formula") return { ...clear, calculationSource: "0" };
  if (mode === "aggregation") {
    return {
      ...clear,
      aggregation: {
        sourceRef: objectCollections[0]?.id ?? availableValues[0]?.id ?? "",
        definition: { id: "aggregation", dimensions: [], reducer: "count" }
      }
    };
  }
  if (mode === "join") {
    return {
      ...clear,
      joinCalculation: {
        leftSourceRef: objectCollections[0]?.id ?? "",
        rightSourceRef: objectCollections[1]?.id ?? "",
        definition: {
          id: "join",
          joinType: "inner",
          cardinality: "many_to_one",
          leftKeyPath: "objectId",
          rightKeyPath: "objectId",
          leftAlias: "left",
          rightAlias: "right"
        }
      }
    };
  }
  if (mode === "collection") {
    return {
      ...clear,
      collectionCalculation: {
        sourceRefs: [collections[0]?.id ?? ""].filter(Boolean),
        definition: { id: "collection", operation: "distinct", outputType: "list" }
      }
    };
  }
  if (mode === "object_set") {
    return {
      ...clear,
      objectSetOperation: {
        sourceRefs: objectCollections.slice(0, 2).map((value) => value.id),
        definition: {
          id: "object-set",
          operation: "union",
          identityPath: "objectId",
          objectTypePath: "objectTypeId"
        }
      }
    };
  }
  if (mode === "table") {
    return {
      ...clear,
      table: {
        sourceRef: objectCollections[0]?.id ?? availableValues[0]?.id ?? "",
        definition: {
          id: "table",
          fields: [{
            id: "objectId",
            expression: { kind: "input", path: "row.objectId" }
          }]
        }
      }
    };
  }
  if (mode === "text") {
    return {
      ...clear,
      textProjection: {
        sourceRef: availableValues[0]?.id ?? "",
        definition: {
          id: "text-projection",
          itemSourcePaths: ["$"],
          itemTextPaths: ["$"],
          maxItems: 100
        }
      }
    };
  }
  if (mode === "identity") {
    return {
      ...clear,
      identityResolution: {
        objectTypeId: "",
        signals: [{
          id: "signal-1",
          sourceRef: availableValues[0]?.id ?? "",
          targetPropertyId: "",
          normalizer: "exact",
          weight: 1
        }],
        candidateMinimumScore: 0.5,
        matchedMinimumScore: 0.85,
        uniqueMatchMargin: 0.15,
        minimumMatchedSignals: 1,
        maxCandidates: 5,
        scanLimit: 500
      }
    };
  }
  if (mode === "proposal") {
    return {
      ...clear,
      governedMutationProposal: {
        identityRef: availableValues[0]?.id ?? "",
        changesRef: availableValues[1]?.id ?? availableValues[0]?.id ?? "",
        evidenceIdRef: availableValues[2]?.id ?? availableValues[0]?.id ?? "",
        evidenceDigestRef: availableValues[3]?.id ?? availableValues[0]?.id ?? "",
        sourceUriRef: availableValues[4]?.id ?? availableValues[0]?.id ?? "",
        allowedTargetFieldIds: [],
        minimumChangeConfidence: 0.8,
        maximumChanges: 20,
        requireMatchedIdentity: true
      }
    };
  }
  return {
    ...clear,
    batchCalculation: {
      sourceRef: objectCollections[0]?.id ?? "",
      identityPath: "objectId",
      calculationSource: "0"
    }
  };
}

function outputPatch(
  mode: CreateVariableMode,
  availableValues: LogicParameterDefinition[]
): Partial<LogicParameterDefinition> {
  if (mode === "join") return { type: "list", elementType: "object", objectTypeId: undefined };
  if (mode === "collection") return { type: "list", elementType: undefined, objectTypeId: undefined };
  if (mode === "object_set") {
    const objectTypeId = availableValues.find((value) => value.type === "object_set")?.objectTypeId;
    return { type: "object_set", elementType: undefined, objectTypeId };
  }
  if (mode === "batch") return { type: "object", elementType: undefined, objectTypeId: undefined };
  if (mode === "table") return { type: "object_set", elementType: undefined, objectTypeId: undefined };
  if (mode === "text") return { type: "string", elementType: undefined, objectTypeId: undefined };
  if (mode === "identity") return { type: "object", elementType: undefined, objectTypeId: undefined };
  if (mode === "proposal") return { type: "action_proposal", elementType: undefined, objectTypeId: undefined };
  return { type: "number", elementType: undefined, objectTypeId: undefined };
}

function commaSeparated(value: string): string[] {
  return value.split(",").map((item) => item.trim()).filter(Boolean);
}
