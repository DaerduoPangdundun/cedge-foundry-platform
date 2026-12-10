import {
  Button,
  Callout,
  Checkbox,
  Divider,
  FormGroup,
  HTMLSelect,
  Icon,
  InputGroup,
  Tag,
  TextArea
} from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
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
  OntologyInterfacePropertyRequirement,
  OntologyPropertyType
} from "#shared/ontology";
import { OntologyAuxiliaryResourceEditor } from "../auxiliary-resource-editor/OntologyAuxiliaryResourceEditor";
import { useI18n } from "../../../i18n/context";

import {
  compatibleActionParameters,
  compatibleInterfaceLinks,
  compatibleObjectProperties,
  interfaceContract,
  interfaceImplementationCount,
  interfaceImplementationDraft,
  interfaceImplementationFor,
  interfaceImplementationIds,
  interfaceImplementationLimit,
  interfaceImplementationSelectionComplete
} from "./OntologyInterfaceModel";
import { InterfaceIcon, displayText } from "./OntologyInterfaceUi";
import { InterfaceWizardShell } from "./OntologyInterfaceWizardShell";
import type { InterfaceCopy, InterfaceImplementationCopy } from "./ontologyInterfaceCopy";

export function InterfaceImplementationDialog({
  actionTypes,
  copy,
  ontologyInterface,
  open,
  projectBinding,
  registry,
  saving,
  initialObjectTypeId,
  onClose,
  onSave
}: {
  actionTypes: ActionType[];
  copy: InterfaceImplementationCopy;
  ontologyInterface: OntologyInterface;
  open: boolean;
  projectBinding?: ProjectResourceBinding;
  registry: OntologyRegistryResponse;
  saving: boolean;
  initialObjectTypeId?: string;
  onClose: () => void;
  onSave: (draft: OntologyAuxiliaryResourceDraft) => Promise<void>;
}) {
  const i18n = useI18n();
  const [step, setStep] = useState(0);
  const [objectTypeId, setObjectTypeId] = useState("");
  const [createLinkConstraintId, setCreateLinkConstraintId] = useState<string | null>(null);
  const [implementation, setImplementation] = useState<OntologyInterfaceImplementationDefinition>(() => interfaceImplementationFor(ontologyInterface, ""));
  const [saveError, setSaveError] = useState<string | null>(null);
  const contract = useMemo(() => interfaceContract(ontologyInterface, registry.interfaces ?? []), [ontologyInterface, registry.interfaces]);
  const objectType = registry.objectTypes?.find((item) => item.id === objectTypeId) ?? null;
  const implementationIds = useMemo(
    () => new Set(interfaceImplementationIds(ontologyInterface, registry)),
    [ontologyInterface, registry]
  );
  const implementationCount = interfaceImplementationCount(ontologyInterface, registry);
  const implementationLimit = interfaceImplementationLimit(ontologyInterface.searchable ?? true);
  const nextImplementationCount = implementationCount + (
    objectTypeId && !implementationIds.has(objectTypeId) ? 1 : 0
  );
  const implementationLimitExceeded = nextImplementationCount > implementationLimit;
  const eligibleObjectTypes = (registry.objectTypes ?? []).filter((item) => !implementationIds.has(item.id) || item.id === objectTypeId);
  useEffect(() => {
    if (!open) return;
    setStep(0);
    setCreateLinkConstraintId(null);
    setObjectTypeId(initialObjectTypeId ?? "");
    setImplementation(interfaceImplementationFor(ontologyInterface, initialObjectTypeId ?? ""));
    setSaveError(null);
  }, [initialObjectTypeId, ontologyInterface, open]);
  const selectObject = (id: string) => {
    setObjectTypeId(id);
    setImplementation(interfaceImplementationFor(ontologyInterface, id));
  };
  const complete = objectType ? interfaceImplementationSelectionComplete(contract, implementation) : false;
  const propertyMappingsComplete = contract.propertyRequirements.every(
    (requirement) => !requirement.required || Boolean(
      implementation.propertyMappings.find(
        (mapping) => mapping.interfacePropertyId === requirement.propertyId
      )?.objectPropertyId
    )
  );
  const linkMappingsComplete = contract.linkTypeConstraints.every(
    (constraint) => !constraint.required || Boolean(
      implementation.linkTypeMappings.find(
        (mapping) => mapping.constraintId === constraint.id
      )?.linkTypeId
    )
  );
  const canAdvance = step === 1
    ? Boolean(objectType) && !implementationLimitExceeded
    : step === 2
      ? propertyMappingsComplete
      : step === 3
        ? linkMappingsComplete
        : true;
  async function submit() {
    if (!objectType) return;
    setSaveError(null);
    try {
      await onSave(interfaceImplementationDraft({ implementation, ontologyInterface, objectType, projectBinding }));
      onClose();
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : String(error));
    }
  }
  const steps = [
    { label: copy.overview },
    { label: copy.selectObjectType },
    { label: copy.mapping },
    { label: copy.linkTypes },
    { label: copy.actionConstraints }
  ];
  return (
    <>
      <InterfaceWizardShell
      className="ontology-interface-implementation-dialog"
      currentStep={step}
      disabled={saving}
      stepLabel={copy.step}
      footer={(
        <>
          <Button disabled={saving} text={copy.close} onClick={onClose} />
          <span />
          {step > 0 ? <Button disabled={saving} text={copy.back} onClick={() => setStep((current) => current - 1)} /> : null}
          {step < steps.length - 1 ? (
            <Button
              disabled={saving || !canAdvance}
              intent="primary"
              text={copy.next}
              onClick={() => setStep((current) => current + 1)}
            />
          ) : (
            <Button
              disabled={saving || !objectType || !complete || implementationLimitExceeded}
              intent="primary"
              loading={saving}
              text={copy.confirm}
              onClick={() => {
                if (!objectType) return;
                void submit();
              }}
            />
          )}
        </>
      )}
      isOpen={open}
      steps={steps}
      title={copy.implementInterface}
      onClose={saving ? () => undefined : onClose}
      onStepChange={setStep}
    >
        {saveError ? <Callout intent="danger" icon="error">{saveError}</Callout> : null}
        {step === 0 ? (
          <div className="ontology-interface-implementation-overview">
            <h2>{copy.implementInterface}</h2>
            <p>{copy.implementationOverviewDescription}</p>
            <div>
              <InterfaceIcon icon={ontologyInterface.icon} large />
              <Icon icon="arrow-right" />
              <span className="ontology-object-icon"><Icon icon="cube" /></span>
            </div>
            <h3>{displayText(ontologyInterface.label, i18n.locale) || ontologyInterface.id}</h3>
          </div>
        ) : null}
        {step === 1 ? (
          <div className="ontology-interface-object-picker">
            <h2>{copy.chooseObjectType}</h2>
            <p>{copy.selectObjectDescription}</p>
            <HTMLSelect fill large value={objectTypeId} onChange={(event) => selectObject(event.currentTarget.value)}>
              <option value="">{copy.chooseObjectType}</option>
              {eligibleObjectTypes.map((item) => (
                <option key={item.id} value={item.id}>{displayText(item.label, i18n.locale) || item.id}</option>
              ))}
            </HTMLSelect>
            {objectType ? (
              <div className="ontology-interface-object-preview">
                <span className="ontology-object-icon"><Icon icon="cube" /></span>
                <div><strong>{displayText(objectType.label, i18n.locale) || objectType.id}</strong><code>{objectType.apiName || objectType.id}</code></div>
                <Tag intent="success" minimal>{objectType.properties.length} {copy.properties}</Tag>
              </div>
            ) : null}
            {implementationLimitExceeded ? (
              <Callout icon="error" intent="danger">
                {copy.implementationLimitReached
                  .replace("{count}", String(nextImplementationCount))
                  .replace("{limit}", String(implementationLimit))}
              </Callout>
            ) : null}
          </div>
        ) : null}
        {step === 2 && objectType ? (
          <MappingList
            copy={copy}
            title={copy.mapping}
            description={copy.mapPropertiesDescription}
            rows={contract.propertyRequirements.map((requirement) => ({
              id: requirement.propertyId,
              label: displayText(requirement.label, i18n.locale) || requirement.propertyId,
              required: requirement.required,
              value: implementation.propertyMappings.find((mapping) => mapping.interfacePropertyId === requirement.propertyId)?.objectPropertyId || "",
              options: compatibleObjectProperties(objectType, requirement, registry).map((property) => ({ id: property.id, label: displayText(property.label, i18n.locale) || property.id })),
              onChange: (value) => setImplementation({
                ...implementation,
                propertyMappings: [
                  ...implementation.propertyMappings.filter((mapping) => mapping.interfacePropertyId !== requirement.propertyId),
                  ...(value ? [{ interfacePropertyId: requirement.propertyId, objectPropertyId: value }] : [])
                ]
              })
            }))}
          />
        ) : null}
        {step === 3 && objectType ? (
          <MappingList
            copy={copy}
            title={copy.satisfyLinkConstraints}
            description={copy.mapLinksDescription}
            rows={contract.linkTypeConstraints.map((constraint) => ({
              id: constraint.id,
              label: displayText(constraint.label, i18n.locale) || constraint.id,
              required: constraint.required,
              value: implementation.linkTypeMappings.find((mapping) => mapping.constraintId === constraint.id)?.linkTypeId || "",
              options: compatibleInterfaceLinks(objectType, constraint, registry)
                .map((link) => ({ id: link.id, label: displayText(link.label, i18n.locale) || link.id })),
              onCreate: () => setCreateLinkConstraintId(constraint.id),
              onChange: (value) => setImplementation({
                ...implementation,
                linkTypeMappings: [
                  ...implementation.linkTypeMappings.filter((mapping) => mapping.constraintId !== constraint.id),
                  ...(value ? [{ constraintId: constraint.id, linkTypeId: value }] : [])
                ]
              })
            }))}
          />
        ) : null}
        {step === 4 ? (
          <ActionMappingList
            actionTypes={objectType
              ? actionTypes.filter((action) => action.objectTypes.includes(objectType.id))
              : []}
            copy={copy}
            constraints={contract.actionTypeConstraints}
            description={copy.mapActionsDescription}
            implementation={implementation}
            title={copy.satisfyActionConstraints}
            onChange={setImplementation}
          />
        ) : null}
      </InterfaceWizardShell>
      <OntologyAuxiliaryResourceEditor
        kind="linkType"
        open={Boolean(createLinkConstraintId)}
        projectBinding={projectBinding}
        registry={registry}
        resource={null}
        saving={saving}
        onClose={() => {
          if (!saving) setCreateLinkConstraintId(null);
        }}
        onSubmit={async (draft) => {
          const linkTypeId = (draft.payload as { links?: Array<{ id: string }> }).links?.[0]?.id;
          await onSave(draft);
          if (createLinkConstraintId && linkTypeId) {
            setImplementation((current) => ({
              ...current,
              linkTypeMappings: [
                ...current.linkTypeMappings.filter(
                  (mapping) => mapping.constraintId !== createLinkConstraintId
                ),
                { constraintId: createLinkConstraintId, linkTypeId }
              ]
            }));
          }
          setCreateLinkConstraintId(null);
        }}
      />
    </>
  );
}

function ActionMappingList({
  actionTypes,
  constraints,
  copy,
  description,
  implementation,
  title,
  onChange
}: {
  actionTypes: ActionType[];
  constraints: OntologyInterfaceActionTypeConstraint[];
  copy: InterfaceImplementationCopy;
  description: string;
  implementation: OntologyInterfaceImplementationDefinition;
  title: string;
  onChange: (implementation: OntologyInterfaceImplementationDefinition) => void;
}) {
  const i18n = useI18n();
  const updateAction = (
    constraint: OntologyInterfaceActionTypeConstraint,
    actionTypeId: string
  ) => {
    const current = implementation.actionTypeMappings.find((mapping) => mapping.constraintId === constraint.id);
    onChange({
      ...implementation,
      actionTypeMappings: [
        ...implementation.actionTypeMappings.filter((mapping) => mapping.constraintId !== constraint.id),
        ...(actionTypeId ? [{
          constraintId: constraint.id,
          actionTypeId,
          parameterMappings: current?.actionTypeId === actionTypeId ? current.parameterMappings : []
        }] : [])
      ]
    });
  };
  const updateActionParameter = (
    constraintId: string,
    constraintParameterId: string,
    actionParameterId: string
  ) => {
    onChange({
      ...implementation,
      actionTypeMappings: implementation.actionTypeMappings.map((mapping) => (
        mapping.constraintId !== constraintId
          ? mapping
          : {
              ...mapping,
              parameterMappings: [
                ...mapping.parameterMappings.filter((parameter) =>
                  parameter.constraintParameterId !== constraintParameterId
                ),
                ...(actionParameterId ? [{ constraintParameterId, actionParameterId }] : [])
              ]
            }
      ))
    });
  };
  return (
    <div className="ontology-interface-mapping ontology-interface-action-mapping">
      <h2>{title}</h2>
      <p>{description}</p>
      {constraints.map((constraint) => {
        const mapping = implementation.actionTypeMappings.find((item) => item.constraintId === constraint.id);
        const selectedAction = actionTypes.find((action) => action.id === mapping?.actionTypeId);
        return (
          <section key={constraint.id}>
            <div className="ontology-interface-mapping__row">
              <span>
                <Icon icon="endorsed" />
                <strong>{displayText(constraint.label, i18n.locale) || constraint.id}</strong>
                {!constraint.required ? <Tag minimal intent="primary">{copy.optional}</Tag> : null}
              </span>
              <span className="ontology-interface-mapping__arrow"><Icon icon="arrow-right" /></span>
              <HTMLSelect
                fill
                value={mapping?.actionTypeId ?? ""}
                onChange={(event) => updateAction(constraint, event.currentTarget.value)}
              >
                <option value="">{constraint.required ? copy.selectRequiredMapping : copy.skipOptional}</option>
                {actionTypes.map((candidate) => (
                  <option key={candidate.id} value={candidate.id}>{candidate.name || candidate.title || candidate.id}</option>
                ))}
              </HTMLSelect>
              <Icon
                icon={mapping?.actionTypeId || !constraint.required ? "tick" : "error"}
                intent={mapping?.actionTypeId || !constraint.required ? "success" : "danger"}
              />
            </div>
            {selectedAction && constraint.parameterConstraints.length ? (
              <div className="ontology-interface-action-parameter-mappings">
                <strong>{copy.parameterConfiguration}</strong>
                {constraint.parameterConstraints.map((parameter) => {
                  const parameterMapping = mapping?.parameterMappings.find((item) =>
                    item.constraintParameterId === parameter.id
                  );
                  const options = compatibleActionParameters(selectedAction, parameter);
                  const mapped = Boolean(parameterMapping?.actionParameterId);
                  return (
                    <div className="ontology-interface-action-parameter-row" key={parameter.id}>
                      <span>
                        <Icon icon="variable" />
                        <strong>{displayText(parameter.label, i18n.locale) || parameter.id}</strong>
                        {!parameter.required ? <Tag minimal intent="primary">{copy.optional}</Tag> : null}
                      </span>
                      <span className="ontology-interface-mapping__arrow"><Icon icon="arrow-right" /></span>
                      <HTMLSelect
                        fill
                        value={parameterMapping?.actionParameterId ?? ""}
                        onChange={(event) => updateActionParameter(
                          constraint.id,
                          parameter.id,
                          event.currentTarget.value
                        )}
                      >
                        <option value="">{parameter.required ? copy.selectRequiredMapping : copy.skipOptional}</option>
                        {options.map((candidate) => (
                          <option key={candidate.id} value={candidate.id}>
                            {candidate.label || candidate.id}
                          </option>
                        ))}
                      </HTMLSelect>
                      <Icon
                        icon={mapped || !parameter.required ? "tick" : "error"}
                        intent={mapped || !parameter.required ? "success" : "danger"}
                      />
                    </div>
                  );
                })}
              </div>
            ) : null}
          </section>
        );
      })}
      {!constraints.length ? <Callout icon="tick-circle" intent="success">{copy.noMappingsRequired}</Callout> : null}
    </div>
  );
}

function MappingList({
  copy,
  description,
  rows,
  title
}: {
  copy: Pick<InterfaceCopy, "createLinkType" | "noMappingsRequired" | "optional" | "required" | "selectRequiredMapping" | "skipOptional">;
  description: string;
  rows: Array<{
    id: string;
    label: string;
    required: boolean;
    value: string;
    options: Array<{ id: string; label: string }>;
    onChange: (value: string) => void;
    onCreate?: () => void;
  }>;
  title: string;
}) {
  return (
    <div className="ontology-interface-mapping">
      <h2>{title}</h2><p>{description}</p>
      {rows.map((row) => (
        <div className="ontology-interface-mapping__row" key={row.id}>
          <span><Icon icon="citation" /><strong>{row.label}</strong>{!row.required ? <Tag minimal intent="primary">{copy.optional}</Tag> : null}</span>
          <span className="ontology-interface-mapping__arrow"><Icon icon="arrow-right" /></span>
          <HTMLSelect
            fill
            value={row.value}
            onChange={(event) => {
              if (event.currentTarget.value === "__create_link_type__") {
                row.onCreate?.();
                return;
              }
              row.onChange(event.currentTarget.value);
            }}
          >
            <option value="">{row.required ? copy.selectRequiredMapping : copy.skipOptional}</option>
            {row.options.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
            {row.onCreate ? <option value="__create_link_type__">＋ {copy.createLinkType}</option> : null}
          </HTMLSelect>
          <Icon icon={row.value || !row.required ? "tick" : "error"} intent={row.value || !row.required ? "success" : "danger"} />
        </div>
      ))}
      {!rows.length ? <Callout icon="tick-circle" intent="success">{copy.noMappingsRequired}</Callout> : null}
    </div>
  );
}
