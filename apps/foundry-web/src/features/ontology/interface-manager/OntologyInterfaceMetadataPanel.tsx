import {
  Button,
  Callout,
  FormGroup,
  HTMLSelect,
  InputGroup,
  Switch,
  TextArea
} from "@blueprintjs/core";
import { useEffect, useState } from "react";
import type { OntologyInterface } from "../../../shared/types";
import { useI18n } from "../../../i18n/context";
import { InterfaceIcon, displayText } from "./OntologyInterfaceUi";
import type { InterfaceCopy } from "./ontologyInterfaceCopy";
import {
  interfaceApiNameAlreadyExists,
  interfaceImplementationLimit
} from "./OntologyInterfaceModel";

export type InterfaceMetadataDraft = {
  apiName: string;
  description: string;
  icon: string;
  label: string;
  searchable: boolean;
  status: "promoted" | "active" | "experimental" | "deprecated" | "example" | "unknown";
  visibility: "public" | "project" | "private";
};

export function InterfaceMetadataPanel({
  copy,
  implementationCount,
  interfaces,
  ontologyInterface,
  saving,
  onCancel,
  onSave
}: {
  copy: InterfaceCopy;
  implementationCount: number;
  interfaces: OntologyInterface[];
  ontologyInterface: OntologyInterface;
  saving: boolean;
  onCancel: () => void;
  onSave: (draft: InterfaceMetadataDraft) => Promise<void>;
}) {
  const i18n = useI18n();
  const [draft, setDraft] = useState<InterfaceMetadataDraft>(() => metadataDraft(ontologyInterface, i18n.locale));
  useEffect(() => {
    setDraft(metadataDraft(ontologyInterface, i18n.locale));
  }, [i18n.locale, ontologyInterface]);
  const implementationLimit = interfaceImplementationLimit(draft.searchable);
  const implementationLimitExceeded = implementationCount > implementationLimit;
  const apiNameConflict = interfaceApiNameAlreadyExists(
    draft.apiName,
    interfaces,
    ontologyInterface.id
  );
  const valid = Boolean(draft.label.trim() && draft.apiName.trim())
    && !implementationLimitExceeded
    && !apiNameConflict;

  return (
    <aside className="ontology-interface-metadata-side-panel" aria-label={copy.interfaceMetadata}>
      <header>
        <span><InterfaceIcon icon={draft.icon} /><strong>{copy.interfaceMetadata}</strong></span>
        <Button aria-label={copy.close} disabled={saving} icon="cross" minimal onClick={onCancel} />
      </header>
      <nav aria-label={copy.interfaceMetadata}>
        <span className="bp6-button bp6-minimal bp6-active">{copy.metadata}</span>
      </nav>
      <div className="ontology-interface-metadata-side-panel__body">
        <h3>{copy.overview}</h3>
        <FormGroup label={copy.displayName} labelFor="interface-metadata-display-name">
          <InputGroup
            disabled={saving}
            id="interface-metadata-display-name"
            value={draft.label}
            onChange={(event) => setDraft({ ...draft, label: event.currentTarget.value })}
          />
        </FormGroup>
        <FormGroup label={copy.descriptionOptional} labelFor="interface-metadata-description">
          <TextArea
            disabled={saving}
            fill
            id="interface-metadata-description"
            value={draft.description}
            onChange={(event) => setDraft({ ...draft, description: event.currentTarget.value })}
          />
        </FormGroup>
        <FormGroup
          helperText={apiNameConflict ? copy.duplicateInterfaceApiName : undefined}
          intent={apiNameConflict ? "danger" : "none"}
          label={copy.apiName}
          labelFor="interface-metadata-api-name"
        >
          <InputGroup
            disabled={saving}
            id="interface-metadata-api-name"
            intent={apiNameConflict ? "danger" : "none"}
            value={draft.apiName}
            onChange={(event) => setDraft({ ...draft, apiName: event.currentTarget.value })}
          />
        </FormGroup>
        <Callout icon="warning-sign" intent="warning">{copy.apiNameNotice}</Callout>
        <h3>{copy.settings}</h3>
        <FormGroup label={copy.icon} labelFor="interface-metadata-icon">
          <HTMLSelect
            disabled={saving}
            fill
            id="interface-metadata-icon"
            value={draft.icon}
            onChange={(event) => setDraft({ ...draft, icon: event.currentTarget.value })}
          >
            <option value="widget">widget</option>
            <option value="diagram-tree">diagram-tree</option>
            <option value="properties">properties</option>
            <option value="cube">cube</option>
          </HTMLSelect>
        </FormGroup>
        <FormGroup label={copy.visibility} labelFor="interface-metadata-visibility">
          <HTMLSelect
            disabled={saving}
            fill
            id="interface-metadata-visibility"
            value={draft.visibility}
            onChange={(event) => setDraft({
              ...draft,
              visibility: event.currentTarget.value as InterfaceMetadataDraft["visibility"]
            })}
          >
            <option value="public">{copy.public}</option>
            <option value="project">{copy.project}</option>
            <option value="private">{copy.private}</option>
          </HTMLSelect>
        </FormGroup>
        <FormGroup label={copy.status} labelFor="interface-metadata-status">
          <HTMLSelect
            disabled={saving}
            fill
            id="interface-metadata-status"
            value={draft.status}
            onChange={(event) => setDraft({
              ...draft,
              status: event.currentTarget.value as InterfaceMetadataDraft["status"]
            })}
          >
            <option value="experimental">{copy.experimental}</option>
            <option value="active">{copy.active}</option>
            <option value="deprecated">{copy.deprecated}</option>
            <option value="example">{copy.example}</option>
          </HTMLSelect>
        </FormGroup>
        <FormGroup
          helperText={`${copy.searchableDescription} ${copy.implementationLimitDescription
            .replace("{count}", String(implementationCount))
            .replace("{limit}", String(implementationLimit))}`}
          label={copy.searchable}
          labelFor="interface-metadata-searchable"
        >
          <Switch
            checked={draft.searchable}
            disabled={saving}
            id="interface-metadata-searchable"
            label={draft.searchable ? copy.enabled : copy.disabled}
            onChange={(event) => setDraft({ ...draft, searchable: event.currentTarget.checked })}
          />
        </FormGroup>
        {implementationLimitExceeded ? (
          <Callout icon="error" intent="danger">
            {copy.implementationLimitReached
              .replace("{count}", String(implementationCount))
              .replace("{limit}", String(implementationLimit))}
          </Callout>
        ) : null}
        <div className="ontology-interface-metadata-side-panel__rid">
          <span>{copy.rid}</span>
          <code>{ontologyInterface.rid || ontologyInterface.id}</code>
        </div>
      </div>
      <footer>
        <Button disabled={saving} text={copy.cancel} onClick={onCancel} />
        <Button
          disabled={saving || !valid}
          intent="primary"
          loading={saving}
          text={copy.saveChanges}
          onClick={() => void onSave(draft)}
        />
      </footer>
    </aside>
  );
}

function metadataDraft(ontologyInterface: OntologyInterface, locale: string): InterfaceMetadataDraft {
  return {
    apiName: ontologyInterface.apiName || ontologyInterface.id,
    description: displayText(ontologyInterface.description, locale),
    icon: ontologyInterface.icon || "widget",
    label: displayText(ontologyInterface.label, locale) || ontologyInterface.id,
    searchable: ontologyInterface.searchable ?? true,
    status: ontologyInterface.developmentStatus ?? "experimental",
    visibility: ontologyInterface.visibility ?? "project"
  };
}
