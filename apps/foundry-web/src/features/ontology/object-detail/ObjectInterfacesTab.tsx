import { Button, Callout, Icon, Tag } from "@blueprintjs/core";
import { useMemo, useState } from "react";
import type { ActionType, ObjectType, OntologyInterface, OntologyRegistryResponse, ProjectResourceBinding } from "../../../shared/types";
import type { OntologyAuxiliaryResourceDraft } from "../../../shared/ontology-auxiliary-resource-model";
import { useI18n } from "../../../i18n/context";
import { LocalizedDialog } from "../../../components/LocalizedDialog";
import { InterfaceImplementationDialog } from "../interface-manager/OntologyInterfacesWorkspace";
import { InterfaceImplementationEditor } from "../interface-manager/OntologyInterfaceImplementationEditor";
import { interfaceContract, interfaceImplementationComplete, interfaceImplementationFor } from "../interface-manager/OntologyInterfaceModel";
import { objectInterfaceDialogCopy } from "./ObjectInterfaceCopy";

export function ObjectInterfacesTab({
  actionTypes,
  canEdit,
  objectType,
  projectBinding,
  registry,
  saving,
  onSaveDraft
}: {
  actionTypes: ActionType[];
  canEdit: boolean;
  objectType: ObjectType;
  projectBinding?: ProjectResourceBinding;
  registry: OntologyRegistryResponse;
  saving: boolean;
  onSaveDraft: (draft: OntologyAuxiliaryResourceDraft) => Promise<void>;
}) {
  const i18n = useI18n();
  const [chooserOpen, setChooserOpen] = useState(false);
  const [selected, setSelected] = useState<OntologyInterface | null>(null);
  const implemented = useMemo(() => (registry.interfaces ?? []).filter((item) =>
    objectType.interfaces?.includes(item.id)
    || item.implementedBy.includes(objectType.id)
    || item.implementations?.some((implementation) => implementation.objectTypeId === objectType.id)
  ), [objectType.id, objectType.interfaces, registry.interfaces]);
  const candidates = (registry.interfaces ?? []).filter((item) => !implemented.some((current) => current.id === item.id));
  const openMapping = (ontologyInterface: OntologyInterface) => {
    setSelected(ontologyInterface);
    setChooserOpen(false);
  };
  const editingExisting = selected
    ? implemented.some((ontologyInterface) => ontologyInterface.id === selected.id)
    : false;
  if (selected && editingExisting) {
    return (
      <InterfaceImplementationEditor
        actionTypes={actionTypes}
        canEdit={canEdit}
        locale={i18n.locale}
        objectType={objectType}
        ontologyInterface={selected}
        projectBinding={projectBinding}
        registry={registry}
        saving={saving}
        onBack={() => setSelected(null)}
        onSaveDraft={onSaveDraft}
      />
    );
  }
  return (
    <>
      <div className="ontology-interface-panel object-interface-tab">
        <div className="ontology-interface-panel__heading">
          <div>
            <h2>{i18n.t("detail.interfaces")}</h2>
            <p>{i18n.t("detail.objectInterfacesDescription")}</p>
          </div>
          {canEdit ? <Button disabled={saving} intent="primary" icon="plus" text={i18n.t("objectWizard.implementInterface")} onClick={() => setChooserOpen(true)} /> : null}
        </div>
        <Callout icon="info-sign">
          {i18n.t("detail.objectInterfacesApiNotice")}
        </Callout>
        <div className="ontology-interface-implementation-list">
          {implemented.map((ontologyInterface) => {
            const contract = interfaceContract(ontologyInterface, registry.interfaces ?? []);
            const implementation = interfaceImplementationFor(ontologyInterface, objectType.id);
            const complete = interfaceImplementationComplete(contract, implementation);
            return (
              <Button disabled={saving} className="object-interface-implementation" key={ontologyInterface.id} minimal onClick={() => openMapping(ontologyInterface)}>
                <span className="ontology-interface-icon"><Icon icon={(ontologyInterface.icon || "widget") as never} /></span>
                <span className="object-interface-implementation__identity">
                  <strong>{displayText(ontologyInterface.label, i18n.locale) || ontologyInterface.id}</strong>
                  <code>{ontologyInterface.apiName || ontologyInterface.id}</code>
                </span>
                <span>{i18n.t("detail.objectInterfacesMappingCount", {
                  mapped: implementation.propertyMappings.length,
                  total: contract.propertyRequirements.length
                })}</span>
                <Tag intent={complete ? "success" : "warning"} minimal>
                  {i18n.t(complete ? "detail.objectInterfacesComplete" : "detail.objectInterfacesIncomplete")}
                </Tag>
                <Icon icon="chevron-right" />
              </Button>
            );
          })}
          {!implemented.length ? (
            <div className="ontology-interface-muted">{i18n.t("detail.objectInterfacesNone")}</div>
          ) : null}
        </div>
      </div>
      <LocalizedDialog
        isOpen={canEdit && chooserOpen}
        onClose={() => setChooserOpen(false)}
        title={i18n.t("detail.objectInterfacesSelect")}
      >
        <div className="bp6-dialog-body ontology-interface-object-picker">
          {candidates.map((ontologyInterface) => (
            <Button disabled={saving} key={ontologyInterface.id} minimal onClick={() => openMapping(ontologyInterface)}>
              <span className="ontology-interface-icon"><Icon icon={(ontologyInterface.icon || "widget") as never} /></span>
              <span><strong>{displayText(ontologyInterface.label, i18n.locale) || ontologyInterface.id}</strong><code>{ontologyInterface.apiName || ontologyInterface.id}</code></span>
              <Icon icon="chevron-right" />
            </Button>
          ))}
          {!candidates.length ? <Callout icon="tick-circle" intent="success">{i18n.t("detail.objectInterfacesAllImplemented")}</Callout> : null}
        </div>
      </LocalizedDialog>
      {canEdit && selected ? (
        <InterfaceImplementationDialog
          actionTypes={actionTypes}
          copy={objectInterfaceDialogCopy(i18n.locale)}
          initialObjectTypeId={objectType.id}
          ontologyInterface={selected}
          open
          projectBinding={projectBinding}
          registry={registry}
          saving={saving}
          onClose={() => setSelected(null)}
          onSave={onSaveDraft}
        />
      ) : null}
    </>
  );
}

function displayText(value: unknown, locale: string): string {
  if (typeof value === "string") return value;
  if (!value || typeof value !== "object" || Array.isArray(value)) return "";
  const record = value as Record<string, unknown>;
  const candidate = record[locale] ?? record["en-US"] ?? record.en ?? record["zh-CN"] ?? Object.values(record)[0];
  return typeof candidate === "string" ? candidate : "";
}
