import {
  Button,
  Callout,
  Checkbox,
  Divider,
  Dialog,
  FormGroup,
  HTMLSelect,
  Icon,
  InputGroup,
  ProgressBar,
  Switch,
  Tag,
  TextArea
} from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import { LocalizedDialog } from "../../../components/LocalizedDialog";
import { useI18n } from "../../../i18n/context";
import type {
  ActionType,
  ObjectType,
  OntologyInterface,
  OntologyRegistryResponse,
  ProjectResourceBinding
} from "../../../shared/types";
import type { OntologyAuxiliaryResourceDraft } from "../../../shared/ontology-auxiliary-resource-model";
import type {
  OntologyInterfaceActionTypeConstraint,
  OntologyInterfaceActionParameterConstraint,
  OntologyInterfaceImplementationDefinition,
  OntologyInterfaceLinkTypeConstraint,
  OntologyPropertyType
} from "#shared/ontology";
import { ontologyWritablePropertyTypes } from "#shared/ontology";

import { InterfaceIcon, apiName, displayText } from "./OntologyInterfaceUi";
import type { InterfaceCopy } from "./ontologyInterfaceCopy";

export function interfaceConstraintIdConflict(
  idValue: string,
  existingIds: string[],
  editingId?: string | null
): boolean {
  const id = idValue.trim();
  return Boolean(id && id !== editingId && existingIds.includes(id));
}

export function duplicateConstraintParameterIndexes(
  parameters: OntologyInterfaceActionParameterConstraint[]
): number[] {
  const indexesById = new Map<string, number[]>();
  parameters.forEach((parameter, index) => {
    const id = parameter.id.trim();
    if (!id) return;
    indexesById.set(id, [...(indexesById.get(id) ?? []), index]);
  });
  return Array.from(indexesById.values()).filter((indexes) => indexes.length > 1).flat();
}

export function InterfaceLinkConstraintDialog({
  constraint,
  copy,
  open,
  registry,
  existingConstraintIds,
  saving,
  onClose,
  onSave
}: {
  constraint: OntologyInterfaceLinkTypeConstraint | null;
  copy: InterfaceCopy;
  open: boolean;
  registry: OntologyRegistryResponse;
  existingConstraintIds: string[];
  saving: boolean;
  onClose: () => void;
  onSave: (constraint: OntologyInterfaceLinkTypeConstraint) => Promise<void>;
}) {
  const i18n = useI18n();
  const [draft, setDraft] = useState<OntologyInterfaceLinkTypeConstraint>(() => constraint ?? emptyLinkConstraint());
  useEffect(() => {
    if (open) setDraft(constraint ?? emptyLinkConstraint());
  }, [constraint, open]);
  const targets = draft.targetKind === "interface" ? registry.interfaces ?? [] : registry.objectTypes;
  const idConflict = interfaceConstraintIdConflict(draft.id, existingConstraintIds, constraint?.id);
  return (
    <LocalizedDialog
      className="ontology-interface-constraint-dialog"
      isOpen={open}
      onClose={saving ? () => undefined : onClose}
      title={constraint ? copy.editConstraint : copy.createLinkConstraint}
    >
      <div className="bp6-dialog-body">
        <fieldset disabled={saving} style={{ border: 0, margin: 0, minInlineSize: 0, padding: 0 }}>
        <h4>{copy.settings}</h4>
        <section className="ontology-interface-constraint-section">
          <div className="ontology-interface-constraint-setting">
            <span><strong>{copy.linkTarget}</strong><small>{copy.linkTargetDescription}</small></span>
            <div className="ontology-interface-choice-pair">
              <Button
                active={draft.targetKind === "interface"}
                icon="diagram-tree"
                text={copy.interfaceType}
                onClick={() => setDraft((current) => ({ ...current, targetKind: "interface", targetId: "" }))}
              />
              <Button
                active={draft.targetKind === "objectType"}
                icon="cube"
                text={copy.objectType}
                onClick={() => setDraft((current) => ({ ...current, targetKind: "objectType", targetId: "" }))}
              />
            </div>
          </div>
          <div className="ontology-interface-constraint-setting">
            <span><strong>{draft.targetKind === "interface" ? copy.targetInterface : copy.targetObjectType}</strong><small>{copy.targetDescription}</small></span>
            <HTMLSelect
              fill
              value={draft.targetId}
              onChange={(event) => setDraft((current) => ({ ...current, targetId: event.currentTarget.value }))}
            >
              <option value="">{copy.selectTarget}</option>
              {targets.map((target) => (
                <option key={target.id} value={target.id}>{displayText(target.label, i18n.locale) || target.id}</option>
              ))}
            </HTMLSelect>
          </div>
          <div className="ontology-interface-constraint-setting">
            <span><strong>{copy.cardinality}</strong><small>{copy.cardinalityDescription}</small></span>
            <div className="ontology-interface-choice-pair">
              <Button
                active={draft.cardinality === "one_to_one"}
                icon="minus"
                text={copy.one}
                onClick={() => setDraft((current) => ({ ...current, cardinality: "one_to_one" }))}
              />
              <Button
                active={draft.cardinality === "one_to_many"}
                icon="git-branch"
                text={copy.many}
                onClick={() => setDraft((current) => ({ ...current, cardinality: "one_to_many" }))}
              />
            </div>
          </div>
        </section>
        <h4>{copy.metadata}</h4>
        <section className="ontology-interface-constraint-section ontology-interface-constraint-section--metadata">
          <FormGroup label={copy.displayName} helperText={copy.linkDisplayNameDescription}>
            <InputGroup
              value={displayText(draft.label, i18n.locale)}
              onChange={(event) => {
                const label = event.currentTarget.value;
                setDraft((current) => ({
                  ...current,
                  label,
                  ...(!current.id ? { id: apiName(label) } : {})
                }));
              }}
            />
          </FormGroup>
          <FormGroup
            label={copy.constraintId}
            helperText={idConflict ? copy.duplicateConstraintId : copy.constraintApiNameDescription}
            intent={idConflict ? "danger" : "none"}
          >
            <InputGroup
              disabled={Boolean(constraint)}
              intent={idConflict ? "danger" : "none"}
              value={draft.id}
              onChange={(event) => setDraft((current) => ({ ...current, id: apiName(event.currentTarget.value) }))}
            />
          </FormGroup>
        </section>
        <h4>{copy.requiredness}</h4>
        <section className="ontology-interface-constraint-section">
          <Switch
            alignIndicator="right"
            checked={draft.required}
            innerLabel={copy.optional}
            innerLabelChecked={copy.required}
            labelElement={<span><strong>{copy.required}</strong><small>{copy.requireImplementation}</small></span>}
            onChange={(event) => setDraft((current) => ({ ...current, required: event.currentTarget.checked }))}
          />
        </section>
        </fieldset>
      </div>
      <div className="bp6-dialog-footer"><div className="bp6-dialog-footer-actions">
        <Button disabled={saving} text={copy.cancel} onClick={onClose} />
        <Button
          disabled={saving || !draft.id || !draft.targetId || idConflict}
          intent="primary"
          loading={saving}
          text={copy.confirm}
          onClick={() => void onSave(draft)}
        />
      </div></div>
    </LocalizedDialog>
  );
}

export function InterfaceActionConstraintDialog({
  constraint,
  copy,
  open,
  existingConstraintIds,
  saving,
  onClose,
  onSave
}: {
  constraint: OntologyInterfaceActionTypeConstraint | null;
  copy: InterfaceCopy;
  open: boolean;
  existingConstraintIds: string[];
  saving: boolean;
  onClose: () => void;
  onSave: (constraint: OntologyInterfaceActionTypeConstraint) => Promise<void>;
}) {
  const i18n = useI18n();
  const [draft, setDraft] = useState<OntologyInterfaceActionTypeConstraint>(() => constraint ?? emptyActionConstraint());
  useEffect(() => {
    if (open) setDraft(constraint ?? emptyActionConstraint());
  }, [constraint, open]);
  const idConflict = interfaceConstraintIdConflict(draft.id, existingConstraintIds, constraint?.id);
  const duplicateParameterIndexes = duplicateConstraintParameterIndexes(draft.parameterConstraints);
  const duplicateParameters = new Set(duplicateParameterIndexes);
  return (
    <LocalizedDialog
      className="ontology-interface-action-constraint-dialog"
      isOpen={open}
      onClose={saving ? () => undefined : onClose}
      title={constraint ? copy.editConstraint : copy.createActionConstraint}
    >
      <div className="bp6-dialog-body">
        <fieldset disabled={saving} style={{ border: 0, margin: 0, minInlineSize: 0, padding: 0 }}>
        <h4>{copy.parameterConfiguration}</h4>
        <section className="ontology-interface-constraint-section">
          {draft.parameterConstraints.length ? (
            <div className="ontology-interface-action-parameters__columns">
              <span>{copy.type}</span><span>{copy.singleOrList}</span><span>{copy.displayName}</span><span>{copy.apiName}</span><span>{copy.required}</span><span />
            </div>
          ) : null}
          <div className="ontology-interface-action-parameters">
            {draft.parameterConstraints.map((parameter, index) => (
              <div key={`${parameter.id}-${index}`}>
                <HTMLSelect
                  fill
                  value={parameter.type}
                  onChange={(event) => setDraft((current) => ({
                    ...current,
                    parameterConstraints: current.parameterConstraints.map((item, itemIndex) => (
                      itemIndex === index ? { ...item, type: event.currentTarget.value } : item
                    ))
                  }))}
                >
                  {ontologyWritablePropertyTypes.map((type) => <option key={type} value={type}>{type}</option>)}
                </HTMLSelect>
                <HTMLSelect fill value="single" disabled><option value="single">{copy.single}</option></HTMLSelect>
                <InputGroup
                  intent={duplicateParameters.has(index) ? "danger" : "none"}
                  placeholder={copy.parameter}
                  value={displayText(parameter.label, i18n.locale)}
                  onChange={(event) => setDraft((current) => ({
                    ...current,
                    parameterConstraints: current.parameterConstraints.map((item, itemIndex) => (
                      itemIndex === index ? { ...item, label: event.currentTarget.value } : item
                    ))
                  }))}
                />
                <InputGroup
                  placeholder={copy.constraintId}
                  value={parameter.id}
                  onChange={(event) => setDraft((current) => ({
                    ...current,
                    parameterConstraints: current.parameterConstraints.map((item, itemIndex) => (
                      itemIndex === index ? { ...item, id: apiName(event.currentTarget.value) } : item
                    ))
                  }))}
                />
                <Checkbox
                  checked={parameter.required}
                  aria-label={copy.required}
                  onChange={(event) => setDraft((current) => ({
                    ...current,
                    parameterConstraints: current.parameterConstraints.map((item, itemIndex) => (
                      itemIndex === index ? { ...item, required: event.currentTarget.checked } : item
                    ))
                  }))}
                />
                <Button
                  icon="cross"
                  minimal
                  aria-label={copy.remove}
                  onClick={() => setDraft((current) => ({
                    ...current,
                    parameterConstraints: current.parameterConstraints.filter((_, itemIndex) => itemIndex !== index)
                  }))}
                />
              </div>
            ))}
          </div>
          {duplicateParameterIndexes.length ? (
            <Callout icon="error" intent="danger">{copy.duplicateConstraintParameterId}</Callout>
          ) : null}
          <Button
            className="ontology-interface-add-parameter"
            icon="plus"
            minimal
            text={copy.addParameter}
            onClick={() => setDraft((current) => ({
              ...current,
              parameterConstraints: [
                ...current.parameterConstraints,
                { id: "", label: "", type: "string", required: true }
              ]
            }))}
          />
        </section>
        <h4>{copy.metadata}</h4>
        <section className="ontology-interface-constraint-section ontology-interface-constraint-section--metadata">
          <FormGroup label={copy.displayName} helperText={copy.actionDisplayNameDescription}>
            <InputGroup
              value={displayText(draft.label, i18n.locale)}
              onChange={(event) => {
                const label = event.currentTarget.value;
                setDraft((current) => ({ ...current, label, ...(!current.id ? { id: apiName(label) } : {}) }));
              }}
            />
          </FormGroup>
          <FormGroup label={copy.descriptionOptional} helperText={copy.actionDescriptionHelp}>
            <TextArea
              fill
              rows={4}
              value={displayText(draft.description, i18n.locale)}
              onChange={(event) => setDraft((current) => ({ ...current, description: event.currentTarget.value }))}
            />
          </FormGroup>
          <FormGroup
            label={copy.constraintId}
            helperText={idConflict ? copy.duplicateConstraintId : copy.constraintApiNameDescription}
            intent={idConflict ? "danger" : "none"}
          >
            <InputGroup
              disabled={Boolean(constraint)}
              intent={idConflict ? "danger" : "none"}
              value={draft.id}
              onChange={(event) => setDraft((current) => ({ ...current, id: apiName(event.currentTarget.value) }))}
            />
          </FormGroup>
        </section>
        <h4>{copy.requiredness}</h4>
        <section className="ontology-interface-constraint-section">
          <Switch
            alignIndicator="right"
            checked={draft.required}
            innerLabel={copy.optional}
            innerLabelChecked={copy.required}
            labelElement={<span><strong>{copy.required}</strong><small>{copy.requireImplementation}</small></span>}
            onChange={(event) => setDraft((current) => ({ ...current, required: event.currentTarget.checked }))}
          />
        </section>
        </fieldset>
      </div>
      <div className="bp6-dialog-footer"><div className="bp6-dialog-footer-actions">
        <Button disabled={saving} text={copy.cancel} onClick={onClose} />
        <Button
          disabled={
            saving
            || !draft.id
            || idConflict
            || duplicateParameterIndexes.length > 0
            || draft.parameterConstraints.some((parameter) => !parameter.id)
          }
          intent="primary"
          loading={saving}
          text={copy.confirm}
          onClick={() => void onSave(draft)}
        />
      </div></div>
    </LocalizedDialog>
  );
}

function emptyLinkConstraint(): OntologyInterfaceLinkTypeConstraint {
  return {
    id: "",
    label: "",
    targetKind: "objectType",
    targetId: "",
    cardinality: "one_to_many",
    required: true,
    fulfilledByLinkTypeIds: []
  };
}

function emptyActionConstraint(): OntologyInterfaceActionTypeConstraint {
  return {
    id: "",
    label: "",
    description: "",
    required: true,
    parameterConstraints: [],
    fulfilledByActionTypeIds: []
  };
}
