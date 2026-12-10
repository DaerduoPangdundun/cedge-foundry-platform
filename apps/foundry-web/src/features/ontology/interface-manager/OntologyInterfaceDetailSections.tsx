import { Button, Divider, Icon, Tag } from "@blueprintjs/core";
import type {
  ActionType,
  ObjectType,
  OntologyInterface,
  ProjectResourceBinding
} from "../../../shared/types";
import type { OntologyAuxiliaryResourceDraft } from "../../../shared/ontology-auxiliary-resource-model";
import type {
  OntologyInterfaceActionTypeConstraint,
  OntologyInterfaceLinkTypeConstraint
} from "#shared/ontology";
import { useI18n } from "../../../i18n/context";
import {
  interfaceImplementationComplete,
  interfaceImplementationFor,
  removeInterfaceImplementationDraft,
  type InterfaceContract
} from "./OntologyInterfaceModel";
import { displayText, interfaceLinkConstraintSummary } from "./OntologyInterfaceUi";
import { interfaceStatusLabel, type InterfaceCopy } from "./ontologyInterfaceCopy";

export function InterfaceOverview({
  canEdit,
  contract,
  copy,
  implementations,
  ontologyInterface,
  saving,
  onEditMetadata,
  onEditProperties,
  onImplement,
  onSelectObjectType
}: {
  canEdit: boolean;
  contract: InterfaceContract;
  copy: InterfaceCopy;
  implementations: ObjectType[];
  ontologyInterface: OntologyInterface;
  saving: boolean;
  onEditMetadata: () => void;
  onEditProperties: () => void;
  onImplement: () => void;
  onSelectObjectType: (objectType: ObjectType) => void;
}) {
  const i18n = useI18n();
  return (
    <div className="ontology-interface-overview">
      <section className="ontology-interface-panel ontology-interface-overview__metadata">
        <div className="ontology-interface-overview__fields">
          <span>{copy.descriptionOptional}</span><strong>{displayText(ontologyInterface.description, i18n.locale) || copy.noDescription}</strong>
          <span>{copy.ontology}</span><strong>{copy.ontology}</strong>
          <span>{copy.apiName}</span><strong>{ontologyInterface.apiName || ontologyInterface.id}</strong>
          {canEdit ? <Button disabled={saving} icon="edit" minimal aria-label={copy.editInterface} onClick={onEditMetadata} /> : null}
        </div>
        <div className="ontology-interface-overview__status">
          <span>{copy.status}</span><Tag minimal>{interfaceStatusLabel(ontologyInterface.developmentStatus ?? ontologyInterface.status, copy)}</Tag>
          <span>{copy.extensions}</span><Tag minimal>{ontologyInterface.extendsInterfaceIds?.length ?? 0}</Tag>
          <span>{copy.implementations}</span><Tag minimal>{implementations.length}</Tag>
          <Divider />
          <span>{copy.rid}</span><code>{ontologyInterface.rid || ontologyInterface.id}</code>
        </div>
      </section>
      <section className="ontology-interface-panel ontology-interface-overview__properties">
        <div className="ontology-interface-panel__heading">
          <div><h2>{copy.properties} <Tag minimal>{contract.propertyRequirements.length}</Tag></h2></div>
          {canEdit ? <Button disabled={saving} minimal text={copy.edit} onClick={onEditProperties} /> : null}
        </div>
        <div className="ontology-interface-overview__property-list">
          {contract.propertyRequirements.map((property) => (
            <span key={property.propertyId}>
              <Icon icon="citation" />
              <strong>{displayText(property.label, i18n.locale) || property.propertyId}</strong>
              {!property.required ? <Tag minimal intent="primary">{copy.optional}</Tag> : null}
            </span>
          ))}
        </div>
      </section>
      <section className="ontology-interface-panel ontology-interface-overview__implementations">
        <div className="ontology-interface-panel__heading">
          <div><h2>{copy.implementations} <Tag minimal>{implementations.length}</Tag></h2></div>
          {canEdit ? <Button disabled={saving} icon="plus" minimal text={copy.new} onClick={onImplement} /> : null}
        </div>
        <div className="ontology-interface-implementation-list">
          {implementations.map((objectType) => (
            <div className="ontology-interface-implementation-row" key={objectType.id}>
              <Button
                className="ontology-interface-implementation-target"
                type="button"
                onClick={() => onSelectObjectType(objectType)}
              >
                <span className="ontology-object-icon"><Icon icon="cube" /></span>
                <span><strong>{displayText(objectType.label, i18n.locale) || objectType.id}</strong><code>{objectType.apiName || objectType.id}</code></span>
              </Button>
              <Tag intent="success" minimal>{copy.implemented}</Tag>
            </div>
          ))}
          {!implementations.length ? <p className="ontology-interface-muted">{copy.noImplementations}</p> : null}
        </div>
      </section>
    </div>
  );
}

export function InterfaceLinks({
  canEdit,
  copy,
  constraints,
  saving,
  onCreate,
  onDelete,
  onEdit
}: {
  canEdit: boolean;
  copy: InterfaceCopy;
  constraints: OntologyInterfaceLinkTypeConstraint[];
  saving: boolean;
  onCreate: () => void;
  onDelete: (id: string) => void;
  onEdit: (constraint: OntologyInterfaceLinkTypeConstraint) => void;
}) {
  const i18n = useI18n();
  return (
    <section className="ontology-interface-panel">
      <div className="ontology-interface-panel__heading">
        <div><h2>{copy.linkConstraints}</h2><p>{copy.linkDescription}</p></div>
        {canEdit ? <Button disabled={saving} icon="plus" text={copy.createConstraint} onClick={onCreate} /> : null}
      </div>
      {constraints.map((constraint) => (
        <div className="ontology-interface-constraint" key={constraint.id}>
          <span className="ontology-interface-constraint__icon"><Icon icon="git-merge" /></span>
          <span><strong>{displayText(constraint.label, i18n.locale) || constraint.id}</strong><small>{interfaceLinkConstraintSummary(constraint, i18n)}</small></span>
          <Tag minimal intent={constraint.required ? "primary" : "none"}>{constraint.required ? copy.required : copy.optional}</Tag>
          {canEdit ? (
            <>
              <Button disabled={saving} icon="edit" minimal aria-label={copy.editConstraint} onClick={() => onEdit(constraint)} />
              <Button disabled={saving} icon="trash" minimal aria-label={copy.removeConstraint} onClick={() => onDelete(constraint.id)} />
            </>
          ) : null}
        </div>
      ))}
      {!constraints.length ? <p className="ontology-interface-muted">{copy.noLinkConstraints}</p> : null}
    </section>
  );
}

export function InterfaceActions({
  actionTypes,
  canEdit,
  copy,
  constraints,
  saving,
  onCreate,
  onDelete,
  onEdit
}: {
  actionTypes: ActionType[];
  canEdit: boolean;
  copy: InterfaceCopy;
  constraints: OntologyInterfaceActionTypeConstraint[];
  saving: boolean;
  onCreate: () => void;
  onDelete: (id: string) => void;
  onEdit: (constraint: OntologyInterfaceActionTypeConstraint) => void;
}) {
  const i18n = useI18n();
  return (
    <section className="ontology-interface-panel">
      <div className="ontology-interface-panel__heading">
        <div><h2>{copy.actionConstraints}</h2><p>{copy.actionDescription}</p></div>
        {canEdit ? <Button disabled={saving} icon="plus" text={copy.createConstraint} onClick={onCreate} /> : null}
      </div>
      {constraints.map((constraint) => (
        <div className="ontology-interface-constraint" key={constraint.id}>
          <span className="ontology-interface-constraint__icon"><Icon icon="endorsed" /></span>
          <span>
            <strong>{displayText(constraint.label, i18n.locale) || constraint.id}</strong>
            <small>{constraint.parameterConstraints.length} {copy.parameters} · {constraint.fulfilledByActionTypeIds.map((id) => actionTypes.find((action) => action.id === id)?.name || id).join(", ") || copy.unmapped}</small>
          </span>
          <Tag minimal intent={constraint.required ? "primary" : "none"}>{constraint.required ? copy.required : copy.optional}</Tag>
          {canEdit ? (
            <>
              <Button disabled={saving} icon="edit" minimal aria-label={copy.editConstraint} onClick={() => onEdit(constraint)} />
              <Button disabled={saving} icon="trash" minimal aria-label={copy.removeConstraint} onClick={() => onDelete(constraint.id)} />
            </>
          ) : null}
        </div>
      ))}
      {!constraints.length ? <p className="ontology-interface-muted">{copy.noActionConstraints}</p> : null}
    </section>
  );
}

export function InterfaceImplementations({
  canEdit,
  contract,
  copy,
  implementations,
  ontologyInterface,
  projectBinding,
  saving,
  onImplement,
  onSelectObjectType,
  onSaveDraft
}: {
  canEdit: boolean;
  contract: InterfaceContract;
  copy: InterfaceCopy;
  implementations: ObjectType[];
  ontologyInterface: OntologyInterface;
  projectBinding?: ProjectResourceBinding;
  saving: boolean;
  onImplement: () => void;
  onSelectObjectType: (objectType: ObjectType) => void;
  onSaveDraft: (draft: OntologyAuxiliaryResourceDraft) => Promise<void>;
}) {
  const i18n = useI18n();
  return (
    <section className="ontology-interface-panel">
      <div className="ontology-interface-panel__heading">
        <div><h2>{copy.implementations}</h2><p>{copy.implementationDescription}</p></div>
        {canEdit ? <Button disabled={saving} icon="plus" text={copy.newImplementation} onClick={onImplement} /> : null}
      </div>
      {implementations.map((objectType) => {
        const implementation = interfaceImplementationFor(ontologyInterface, objectType.id);
        const complete = interfaceImplementationComplete(contract, implementation);
        return (
          <div className="ontology-interface-implementation-row" key={objectType.id}>
            <Button
              className="ontology-interface-implementation-target"
              type="button"
              onClick={() => onSelectObjectType(objectType)}
            >
              <span className="ontology-object-icon"><Icon icon="cube" /></span>
              <span><strong>{displayText(objectType.label, i18n.locale) || objectType.id}</strong><small>{implementation.propertyMappings.length} / {contract.propertyRequirements.length} {copy.propertiesMapped}</small></span>
            </Button>
            <Tag intent={complete ? "success" : "warning"} minimal>{complete ? copy.complete : copy.incomplete}</Tag>
            {canEdit ? <Button
              disabled={saving}
              icon="trash"
              minimal
              aria-label={copy.removeImplementation}
              onClick={() => void onSaveDraft(removeInterfaceImplementationDraft({ ontologyInterface, objectType, projectBinding })).catch(() => undefined)}
            /> : null}
          </div>
        );
      })}
      {!implementations.length ? <p className="ontology-interface-muted">{copy.noImplementations}</p> : null}
    </section>
  );
}
