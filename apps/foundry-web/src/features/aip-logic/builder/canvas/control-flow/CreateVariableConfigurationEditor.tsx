import { FormGroup, HTMLSelect, InputGroup, NumericInput, TextArea } from "@blueprintjs/core";
import "../../../../../styles/vendor/blueprint-deferred-forms.scss";
import { useEffect, useState } from "react";
import type { LogicBlockDefinition, LogicParameterDefinition } from "../../../../../shared/types";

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
  const mode = configuredMode(block);
  if (block.semanticSearch) return null;
  const setMode = (nextMode: CreateVariableMode) =>
    onUpdate(block.id, modePatch(nextMode, availableValues), outputPatch(nextMode, availableValues));

  return (
    <div className="logic-builder-variable-configuration logic-builder-variable-expression">
      <FormGroup label="Computation">
        <HTMLSelect
          aria-label="Create variable computation"
          disabled={disabled}
          fill
          value={mode}
          onChange={(event) => setMode(event.currentTarget.value as CreateVariableMode)}
        >
          <option value="formula">Formula</option>
          <option value="aggregation">Aggregation</option>
          <option value="join">Join</option>
          <option value="collection">Collection</option>
          <option value="object_set">ObjectSet operation</option>
          <option value="batch">Object-keyed batch</option>
          <option value="table">Table projection</option>
          <option value="text">Text projection</option>
          <option value="identity">Identity resolution</option>
          <option value="proposal">Governed mutation proposal</option>
        </HTMLSelect>
      </FormGroup>
      {mode === "formula" ? (
        <TextArea
          aria-label="Formula expression"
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
        label="Source ObjectSet or list"
        value={configuration.sourceRef}
        onChange={(sourceRef) => update({ sourceRef })}
      />
      <FormGroup label="Reducer">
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
          ].map((reducer) => <option key={reducer} value={reducer}>{reducer}</option>)}
        </HTMLSelect>
      </FormGroup>
      {definition.reducer !== "count" ? (
        <FormGroup label="Value property path">
          <InputGroup
            disabled={disabled}
            placeholder="properties.value"
            value={definition.valuePath ?? ""}
            onChange={(event) => update({}, { valuePath: event.currentTarget.value })}
          />
        </FormGroup>
      ) : null}
      {definition.reducer === "percentile" ? (
        <FormGroup label="Percentile">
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
      <FormGroup helperText="Zero, one, or two comma-separated property paths." label="Group paths">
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
      <ValueSelect availableValues={availableValues} disabled={disabled} label="Left source" value={configuration.leftSourceRef} onChange={(leftSourceRef) => update({ leftSourceRef })} />
      <ValueSelect availableValues={availableValues} disabled={disabled} label="Right source" value={configuration.rightSourceRef} onChange={(rightSourceRef) => update({ rightSourceRef })} />
      <FormGroup label="Join type">
        <HTMLSelect disabled={disabled} fill value={definition.joinType} onChange={(event) => update({}, { joinType: event.currentTarget.value as typeof definition.joinType })}>
          <option value="inner">inner</option>
          <option value="left">left</option>
        </HTMLSelect>
      </FormGroup>
      <FormGroup label="Cardinality">
        <HTMLSelect disabled={disabled} fill value={definition.cardinality} onChange={(event) => update({}, { cardinality: event.currentTarget.value as typeof definition.cardinality })}>
          <option value="one_to_one">one_to_one</option>
          <option value="many_to_one">many_to_one</option>
          <option value="one_to_many">one_to_many</option>
        </HTMLSelect>
      </FormGroup>
      <TextField disabled={disabled} label="Left key path" value={definition.leftKeyPath} onChange={(leftKeyPath) => update({}, { leftKeyPath })} />
      <TextField disabled={disabled} label="Right key path" value={definition.rightKeyPath} onChange={(rightKeyPath) => update({}, { rightKeyPath })} />
      <TextField disabled={disabled} label="Left alias" value={definition.leftAlias} onChange={(leftAlias) => update({}, { leftAlias })} />
      <TextField disabled={disabled} label="Right alias" value={definition.rightAlias} onChange={(rightAlias) => update({}, { rightAlias })} />
    </>
  );
}

function CollectionEditor({
  availableValues,
  block,
  disabled,
  onUpdate
}: EditorProps & { availableValues: LogicParameterDefinition[] }) {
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
      <FormGroup label="Operation">
        <HTMLSelect disabled={disabled} fill value={definition.operation} onChange={(event) => update({}, { operation: event.currentTarget.value as typeof definition.operation })}>
          {["concat", "distinct", "sort", "slice", "set_union", "set_intersect", "set_subtract", "map_keys", "map_values", "map_entries", "range_contains"]
            .map((operation) => <option key={operation} value={operation}>{operation}</option>)}
        </HTMLSelect>
      </FormGroup>
      <FormGroup helperText="Comma-separated exact Function inputs or prior block outputs." label="Sources">
        <InputGroup
          disabled={disabled}
          list="logic-create-variable-values"
          value={configuration.sourceRefs.join(", ")}
          onChange={(event) => update({
            sourceRefs: event.currentTarget.value.split(",").map((value) => value.trim()).filter(Boolean)
          })}
        />
      </FormGroup>
      <FormGroup label="Output collection type">
        <HTMLSelect disabled={disabled} fill value={definition.outputType} onChange={(event) => update({}, { outputType: event.currentTarget.value as typeof definition.outputType })}>
          {["array", "list", "set", "map", "range"].map((type) => <option key={type} value={type}>{type}</option>)}
        </HTMLSelect>
      </FormGroup>
      <datalist id="logic-create-variable-values">
        {availableValues.map((value) => <option key={value.id} value={value.id} />)}
      </datalist>
    </>
  );
}

function ObjectSetEditor({ block, disabled, onUpdate }: EditorProps) {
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
      <FormGroup label="Operation">
        <HTMLSelect disabled={disabled} fill value={definition.operation} onChange={(event) => update({}, { operation: event.currentTarget.value as typeof definition.operation })}>
          <option value="union">union</option>
          <option value="intersect">intersect</option>
          <option value="subtract">subtract</option>
        </HTMLSelect>
      </FormGroup>
      <TextField disabled={disabled} label="Source ObjectSets" value={configuration.sourceRefs.join(", ")} onChange={(value) => update({ sourceRefs: value.split(",").map((item) => item.trim()).filter(Boolean) })} />
      <TextField disabled={disabled} label="Identity path" value={definition.identityPath} onChange={(identityPath) => update({}, { identityPath })} />
      <TextField disabled={disabled} label="Object type path" value={definition.objectTypePath} onChange={(objectTypePath) => update({}, { objectTypePath })} />
    </>
  );
}

function BatchEditor({
  availableValues,
  block,
  disabled,
  onUpdate
}: EditorProps & { availableValues: LogicParameterDefinition[] }) {
  const configuration = block.batchCalculation!;
  const update = (patch: Partial<typeof configuration>) => onUpdate(block.id, {
    batchCalculation: { ...configuration, ...patch }
  });
  return (
    <>
      <ValueSelect availableValues={availableValues} disabled={disabled} label="Source ObjectSet or list" value={configuration.sourceRef} onChange={(sourceRef) => update({ sourceRef })} />
      <TextField disabled={disabled} label="Identity path" value={configuration.identityPath} onChange={(identityPath) => update({ identityPath })} />
      <FormGroup label="Per-object formula">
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
        label="Source ObjectSet or list"
        value={configuration.sourceRef}
        onChange={(sourceRef) => onUpdate(block.id, {
          table: { ...configuration, sourceRef }
        })}
      />
      <FormGroup
        helperText="Configuration is stored in the Function definition; expressions use the deterministic calculation AST."
        label="Projection definition"
      >
        <TextArea
          aria-label="Table projection definition"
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
        label="Source Function value"
        value={configuration.sourceRef}
        onChange={(sourceRef) => update({ sourceRef })}
      />
      <TextField
        disabled={disabled}
        label="Item collection paths"
        value={definition.itemSourcePaths.join(", ")}
        onChange={(value) => update({}, { itemSourcePaths: commaSeparated(value) })}
      />
      <TextField
        disabled={disabled}
        label="Item text paths"
        value={definition.itemTextPaths.join(", ")}
        onChange={(value) => update({}, { itemTextPaths: commaSeparated(value) })}
      />
      <FormGroup
        helperText="One Label=property.path entry per line. Every path is persisted with the Function version."
        label="Header fields"
      >
        <TextArea
          aria-label="Text projection header fields"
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
      <FormGroup label="Maximum items">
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
        label="Separator"
        value={definition.separator ?? "\n"}
        onChange={(separator) => update({}, { separator })}
      />
      <FormGroup label="Duplicate text">
        <HTMLSelect
          disabled={disabled}
          fill
          value={definition.deduplicate === false ? "keep" : "remove"}
          onChange={(event) => update({}, { deduplicate: event.currentTarget.value !== "keep" })}
        >
          <option value="remove">Remove duplicates</option>
          <option value="keep">Keep duplicates</option>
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
  return (
    <FormGroup label={label}>
      <HTMLSelect disabled={disabled} fill value={value} onChange={(event) => onChange(event.currentTarget.value)}>
        <option value="">Select a Function value</option>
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
        label="Governed target object type ID"
        value={configuration.objectTypeId}
        onChange={(objectTypeId) => update({ objectTypeId })}
      />
      <div className="logic-builder-identity-signals">
        {configuration.signals.map((signal, index) => (
          <fieldset key={`${signal.id}-${index}`}>
            <legend>Identity signal {index + 1}</legend>
            <TextField disabled={disabled} label="Signal ID" value={signal.id} onChange={(id) => updateSignal(index, { id })} />
            <TextField disabled={disabled} label="Signal label" value={signal.label ?? ""} onChange={(label) => updateSignal(index, { label })} />
            <ValueSelect
              availableValues={availableValues}
              disabled={disabled}
              label="Source Function value"
              value={signal.sourceRef}
              onChange={(sourceRef) => updateSignal(index, { sourceRef })}
            />
            <TextField disabled={disabled} label="Target ontology property ID" value={signal.targetPropertyId} onChange={(targetPropertyId) => updateSignal(index, { targetPropertyId })} />
            <FormGroup label="Normalizer">
              <HTMLSelect disabled={disabled} fill value={signal.normalizer} onChange={(event) => updateSignal(index, { normalizer: event.currentTarget.value as typeof signal.normalizer })}>
                <option value="exact">Exact</option>
                <option value="trim_lowercase">Trim and lowercase</option>
                <option value="email">Email</option>
                <option value="digits">Digits only</option>
              </HTMLSelect>
            </FormGroup>
            <FormGroup label="Weight (0–1)">
              <NumericInput disabled={disabled} fill max={1} min={0.01} stepSize={0.05} value={signal.weight} onValueChange={(weight) => updateSignal(index, { weight })} />
            </FormGroup>
            <label>
              <input checked={Boolean(signal.required)} disabled={disabled} type="checkbox" onChange={(event) => updateSignal(index, { required: event.currentTarget.checked })} />
              Require this signal at runtime
            </label>
            {configuration.signals.length > 1 ? (
              <button disabled={disabled} type="button" onClick={() => update({ signals: configuration.signals.filter((_, signalIndex) => signalIndex !== index) })}>
                Remove signal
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
          Add identity signal
        </button>
      </div>
      <FormGroup label="Candidate minimum score">
        <NumericInput disabled={disabled} fill max={1} min={0} stepSize={0.05} value={configuration.candidateMinimumScore} onValueChange={(candidateMinimumScore) => update({ candidateMinimumScore })} />
      </FormGroup>
      <FormGroup label="Matched minimum score">
        <NumericInput disabled={disabled} fill max={1} min={0} stepSize={0.05} value={configuration.matchedMinimumScore} onValueChange={(matchedMinimumScore) => update({ matchedMinimumScore })} />
      </FormGroup>
      <FormGroup label="Unique match margin">
        <NumericInput disabled={disabled} fill max={1} min={0} stepSize={0.05} value={configuration.uniqueMatchMargin} onValueChange={(uniqueMatchMargin) => update({ uniqueMatchMargin })} />
      </FormGroup>
      <FormGroup label="Minimum matched signals">
        <NumericInput disabled={disabled} fill min={1} stepSize={1} value={configuration.minimumMatchedSignals} onValueChange={(minimumMatchedSignals) => update({ minimumMatchedSignals })} />
      </FormGroup>
      <FormGroup label="Maximum returned candidates">
        <NumericInput disabled={disabled} fill max={25} min={1} stepSize={1} value={configuration.maxCandidates} onValueChange={(maxCandidates) => update({ maxCandidates })} />
      </FormGroup>
      <FormGroup label="Governed scan limit">
        <NumericInput disabled={disabled} fill max={10_000} min={1} stepSize={50} value={configuration.scanLimit} onValueChange={(scanLimit) => update({ scanLimit })} />
      </FormGroup>
      <p>Identity resolution never writes to CRM. Ambiguous or low-confidence results remain review candidates.</p>
    </div>
  );
}

function GovernedMutationProposalEditor({
  availableValues,
  block,
  disabled,
  onUpdate
}: EditorProps & { availableValues: LogicParameterDefinition[] }) {
  const configuration = block.governedMutationProposal!;
  const update = (patch: Partial<typeof configuration>) => onUpdate(block.id, {
    governedMutationProposal: { ...configuration, ...patch }
  }, { type: "action_proposal", objectTypeId: undefined, elementType: undefined });
  return (
    <div className="logic-builder-governed-proposal-editor">
      <ValueSelect availableValues={availableValues} disabled={disabled} label="Identity resolution value" value={configuration.identityRef} onChange={(identityRef) => update({ identityRef })} />
      <ValueSelect availableValues={availableValues} disabled={disabled} label="Proposed changes list" value={configuration.changesRef} onChange={(changesRef) => update({ changesRef })} />
      <ValueSelect availableValues={availableValues} disabled={disabled} label="Immutable evidence ID" value={configuration.evidenceIdRef} onChange={(evidenceIdRef) => update({ evidenceIdRef })} />
      <ValueSelect availableValues={availableValues} disabled={disabled} label="Evidence SHA-256" value={configuration.evidenceDigestRef} onChange={(evidenceDigestRef) => update({ evidenceDigestRef })} />
      <ValueSelect availableValues={availableValues} disabled={disabled} label="Evidence HTTPS source URI" value={configuration.sourceUriRef} onChange={(sourceUriRef) => update({ sourceUriRef })} />
      <TextField disabled={disabled} label="Action type ID after review (optional)" value={configuration.actionTypeId ?? ""} onChange={(actionTypeId) => update({ actionTypeId: actionTypeId || undefined })} />
      <TextField
        disabled={disabled}
        label="Allowed target property IDs (comma separated)"
        value={configuration.allowedTargetFieldIds.join(", ")}
        onChange={(value) => update({
          allowedTargetFieldIds: Array.from(new Set(value.split(",").map((field) => field.trim()).filter(Boolean)))
        })}
      />
      <FormGroup label="Minimum field confidence">
        <NumericInput disabled={disabled} fill max={1} min={0} stepSize={0.05} value={configuration.minimumChangeConfidence} onValueChange={(minimumChangeConfidence) => update({ minimumChangeConfidence })} />
      </FormGroup>
      <FormGroup label="Maximum field changes">
        <NumericInput disabled={disabled} fill max={100} min={1} stepSize={1} value={configuration.maximumChanges} onValueChange={(maximumChanges) => update({ maximumChanges })} />
      </FormGroup>
      <label>
        <input checked={configuration.requireMatchedIdentity} disabled={disabled} type="checkbox" onChange={(event) => update({ requireMatchedIdentity: event.currentTarget.checked })} />
        Require a uniquely matched governed identity
      </label>
      <p>This block only packages a review candidate. It never persists a write proposal, creates an outbox entry, or updates a source system.</p>
    </div>
  );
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
