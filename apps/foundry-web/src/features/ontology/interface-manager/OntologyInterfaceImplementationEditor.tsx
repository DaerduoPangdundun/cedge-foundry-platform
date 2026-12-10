import {
  Button,
  Callout,
  Dialog,
  HTMLSelect,
  Icon,
  Menu,
  MenuItem,
  Popover,
  Tag
} from "@blueprintjs/core";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { LocalizedDialog } from "../../../components/LocalizedDialog";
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
  OntologyInterfaceImplementationDefinition,
  OntologyInterfaceLinkTypeConstraint,
  OntologyInterfacePropertyRequirement
} from "#shared/ontology";
import {
  compatibleObjectProperties,
  compatibleInterfaceLinks,
  interfaceContract,
  interfaceImplementationComplete,
  interfaceImplementationDraft,
  interfaceImplementationFor,
  removeInterfaceImplementationDraft
} from "./OntologyInterfaceModel";
import { InterfaceIcon, displayText } from "./OntologyInterfaceUi";
import { objectInterfaceEditorCopy } from "../object-detail/ObjectInterfaceCopy";

export function InterfaceImplementationEditor({
  actionTypes,
  canEdit = true,
  locale,
  objectType,
  ontologyInterface,
  projectBinding,
  registry,
  saving,
  onBack,
  onSaveDraft
}: {
  actionTypes: ActionType[];
  canEdit?: boolean;
  locale: string;
  objectType: ObjectType;
  ontologyInterface: OntologyInterface;
  projectBinding?: ProjectResourceBinding;
  registry: OntologyRegistryResponse;
  saving: boolean;
  onBack: () => void;
  onSaveDraft: (draft: OntologyAuxiliaryResourceDraft) => Promise<void>;
}) {
  const copy = objectInterfaceEditorCopy(locale);
  const contract = useMemo(
    () => interfaceContract(ontologyInterface, registry.interfaces ?? []),
    [ontologyInterface, registry.interfaces]
  );
  const [implementation, setImplementation] = useState(() =>
    interfaceImplementationFor(ontologyInterface, objectType.id)
  );
  const [removeOpen, setRemoveOpen] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  useEffect(() => {
    setImplementation(interfaceImplementationFor(ontologyInterface, objectType.id));
  }, [objectType.id, ontologyInterface]);
  const complete = interfaceImplementationComplete(contract, implementation);
  const editsDisabled = saving || !canEdit;

  const stage = (next: OntologyInterfaceImplementationDefinition) => {
    if (editsDisabled) return;
    setImplementation(next);
    setSaveError(null);
    void onSaveDraft(interfaceImplementationDraft({
      implementation: next,
      objectType,
      ontologyInterface,
      projectBinding
    })).catch((error: unknown) => {
      setSaveError(error instanceof Error ? error.message : String(error));
    });
  };

  return (
    <div className="object-interface-implementation-editor">
      <header>
        <Button icon="arrow-left" minimal text={copy.interfaces} onClick={onBack} />
        <span />
        {canEdit ? <Popover
          content={(
            <Menu>
              <MenuItem
                icon="trash"
                intent="danger"
                text={copy.removeInterface}
                disabled={saving}
                onClick={() => setRemoveOpen(true)}
              />
            </Menu>
          )}
          placement="bottom-end"
        >
          <Button disabled={saving} icon="more" minimal aria-label={copy.interfaceActions} />
        </Popover> : null}
      </header>
      <section className="object-interface-implementation-editor__identity">
        <InterfaceIcon icon={ontologyInterface.icon} large />
        <span>
          <strong>{displayText(ontologyInterface.label, locale) || ontologyInterface.id}</strong>
          <code>{ontologyInterface.apiName || ontologyInterface.id}</code>
        </span>
        <Tag intent={complete ? "success" : "warning"} minimal>
          {complete ? copy.complete : copy.incomplete}
        </Tag>
      </section>
      {canEdit ? <Callout icon="info-sign">
        {copy.stagedNotice}
      </Callout> : null}
      {saveError ? <Callout icon="error" intent="danger">{saveError}</Callout> : null}
      <MappingSection
        title={copy.propertyMappings}
        empty={copy.noPropertyMappings}
      >
        {contract.propertyRequirements.map((requirement) => (
          <ImplementationMappingRow
            key={requirement.propertyId}
            label={displayText(requirement.label, locale) || requirement.propertyId}
            optionalLabel={copy.optional}
            optional={!requirement.required}
            placeholder={requirement.required
              ? copy.requiredMapping
              : copy.optionalMapping}
            saving={editsDisabled}
            value={implementation.propertyMappings.find(
              (mapping) => mapping.interfacePropertyId === requirement.propertyId
            )?.objectPropertyId ?? ""}
            options={compatibleObjectProperties(objectType, requirement, registry).map((property) => ({
              id: property.id,
              label: displayText(property.label, locale) || property.id
            }))}
            onChange={(value) => stage({
              ...implementation,
              propertyMappings: [
                ...implementation.propertyMappings.filter(
                  (mapping) => mapping.interfacePropertyId !== requirement.propertyId
                ),
                ...(value ? [{ interfacePropertyId: requirement.propertyId, objectPropertyId: value }] : [])
              ]
            })}
          />
        ))}
      </MappingSection>
      <MappingSection
        title={copy.linkMappings}
        empty={copy.noLinkConstraints}
      >
        {contract.linkTypeConstraints.map((constraint) => (
          <ImplementationMappingRow
            key={constraint.id}
            label={displayText(constraint.label, locale) || constraint.id}
            optionalLabel={copy.optional}
            optional={!constraint.required}
            placeholder={constraint.required
              ? copy.requiredMapping
              : copy.optionalMapping}
            saving={editsDisabled}
            value={implementation.linkTypeMappings.find(
              (mapping) => mapping.constraintId === constraint.id
            )?.linkTypeId ?? ""}
            options={compatibleInterfaceLinks(objectType, constraint, registry).map((link) => ({
              id: link.id,
              label: displayText(link.label, locale) || link.id
            }))}
            onChange={(value) => stage({
              ...implementation,
              linkTypeMappings: [
                ...implementation.linkTypeMappings.filter(
                  (mapping) => mapping.constraintId !== constraint.id
                ),
                ...(value ? [{ constraintId: constraint.id, linkTypeId: value }] : [])
              ]
            })}
          />
        ))}
      </MappingSection>
      <MappingSection
        title={copy.actionConstraints}
        empty={copy.noActionConstraints}
      >
        {contract.actionTypeConstraints.map((constraint) => (
          <ActionImplementationMapping
            actionTypes={actionTypes.filter((action) => action.objectTypes.includes(objectType.id))}
            constraint={constraint}
            implementation={implementation}
            key={constraint.id}
            locale={locale}
            saving={editsDisabled}
            onChange={stage}
          />
        ))}
      </MappingSection>
      <LocalizedDialog
        isOpen={canEdit && removeOpen}
        title={copy.removeInterface}
        onClose={() => {
          if (!saving) setRemoveOpen(false);
        }}
      >
        <div className="bp6-dialog-body">
          <Callout icon="warning-sign" intent="warning">
            {copy.removeWarning}
          </Callout>
        </div>
        <div className="bp6-dialog-footer">
          <div className="bp6-dialog-footer-actions">
            <Button disabled={saving} text={copy.cancel} onClick={() => setRemoveOpen(false)} />
            <Button
              disabled={saving}
              intent="danger"
              loading={saving}
              text={copy.removeInterface}
              onClick={() => void onSaveDraft(removeInterfaceImplementationDraft({
                objectType,
                ontologyInterface,
                projectBinding
              })).then(onBack).catch((error: unknown) => {
                setSaveError(error instanceof Error ? error.message : String(error));
              })}
            />
          </div>
        </div>
      </LocalizedDialog>
    </div>
  );
}

function MappingSection({
  children,
  empty,
  title
}: {
  children: ReactNode;
  empty: string;
  title: string;
}) {
  const hasChildren = Array.isArray(children) ? children.length > 0 : Boolean(children);
  return (
    <section className="object-interface-implementation-editor__section">
      <h3>{title}</h3>
      {hasChildren ? children : <p>{empty}</p>}
    </section>
  );
}

function ImplementationMappingRow({
  label,
  optionalLabel,
  optional,
  options,
  placeholder,
  saving,
  value,
  onChange
}: {
  label: string;
  optionalLabel: string;
  optional: boolean;
  options: Array<{ id: string; label: string }>;
  placeholder: string;
  saving: boolean;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="object-interface-implementation-editor__row">
      <span>
        <Icon icon="citation" />
        <strong>{label}</strong>
        {optional ? <Tag minimal>{optionalLabel}</Tag> : null}
      </span>
      <Icon icon="arrow-right" />
      <HTMLSelect
        disabled={saving}
        fill
        value={value}
        onChange={(event) => onChange(event.currentTarget.value)}
      >
        <option value="">{placeholder}</option>
        {options.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
      </HTMLSelect>
      <Icon icon={value || optional ? "tick" : "error"} intent={value || optional ? "success" : "danger"} />
    </div>
  );
}

function ActionImplementationMapping({
  actionTypes,
  constraint,
  implementation,
  locale,
  saving,
  onChange
}: {
  actionTypes: ActionType[];
  constraint: OntologyInterfaceActionTypeConstraint;
  implementation: OntologyInterfaceImplementationDefinition;
  locale: string;
  saving: boolean;
  onChange: (next: OntologyInterfaceImplementationDefinition) => void;
}) {
  const copy = objectInterfaceEditorCopy(locale);
  const mapping = implementation.actionTypeMappings.find((item) => item.constraintId === constraint.id);
  const action = actionTypes.find((item) => item.id === mapping?.actionTypeId);
  const updateAction = (actionTypeId: string) => onChange({
    ...implementation,
    actionTypeMappings: [
      ...implementation.actionTypeMappings.filter((item) => item.constraintId !== constraint.id),
      ...(actionTypeId ? [{
        constraintId: constraint.id,
        actionTypeId,
        parameterMappings: mapping?.actionTypeId === actionTypeId ? mapping.parameterMappings : []
      }] : [])
    ]
  });
  const updateParameter = (constraintParameterId: string, actionParameterId: string) => {
    if (!mapping) return;
    onChange({
      ...implementation,
      actionTypeMappings: implementation.actionTypeMappings.map((item) =>
        item.constraintId === constraint.id ? {
          ...item,
          parameterMappings: [
            ...item.parameterMappings.filter(
              (parameter) => parameter.constraintParameterId !== constraintParameterId
            ),
            ...(actionParameterId ? [{ constraintParameterId, actionParameterId }] : [])
          ]
        } : item
      )
    });
  };
  return (
    <div className="object-interface-action-mapping">
      <ImplementationMappingRow
        label={displayText(constraint.label, locale) || constraint.id}
        optionalLabel={copy.optional}
        optional={!constraint.required}
        placeholder={constraint.required
          ? copy.requiredAction
          : copy.optionalAction}
        saving={saving}
        value={mapping?.actionTypeId ?? ""}
        options={actionTypes.map((candidate) => ({
          id: candidate.id,
          label: candidate.name || candidate.title || candidate.id
        }))}
        onChange={updateAction}
      />
      {mapping && constraint.parameterConstraints.length ? (
        <div className="object-interface-action-mapping__parameters">
          <header>
            <strong>{copy.parameterConfiguration}</strong>
            <span>{copy.interfaceParameter}</span>
            <span>{copy.actionParameter}</span>
          </header>
          {constraint.parameterConstraints.map((parameter) => {
            const parameterMapping = mapping.parameterMappings.find(
              (item) => item.constraintParameterId === parameter.id
            );
            const options = (action?.parameters ?? []).filter(
              (candidate) => !parameter.type || !candidate.type || candidate.type === parameter.type
            );
            return (
              <div key={parameter.id}>
                <span><strong>{displayText(parameter.label, locale) || parameter.id}</strong><code>{parameter.type}</code></span>
                <Icon icon="arrow-right" />
                <HTMLSelect
                  disabled={saving}
                  fill
                  value={parameterMapping?.actionParameterId ?? ""}
                  onChange={(event) => updateParameter(parameter.id, event.currentTarget.value)}
                >
                  <option value="">{parameter.required
                    ? copy.requiredParameter
                    : copy.optionalParameter}</option>
                  {options.map((candidate) => (
                    <option key={candidate.id} value={candidate.id}>{candidate.label || candidate.id}</option>
                  ))}
                </HTMLSelect>
                <Icon
                  icon={parameterMapping?.actionParameterId || !parameter.required ? "tick" : "error"}
                  intent={parameterMapping?.actionParameterId || !parameter.required ? "success" : "danger"}
                />
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
