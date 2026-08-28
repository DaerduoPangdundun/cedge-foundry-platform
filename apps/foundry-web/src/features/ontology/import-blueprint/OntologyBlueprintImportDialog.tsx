import { Button, Callout, Checkbox, DialogBody, DialogFooter, Intent, Tag } from "@blueprintjs/core";
import { useRef, useState, type ChangeEvent } from "react";
import { LocalizedDialog } from "../../../components/LocalizedDialog";
import { useI18n } from "../../../i18n/context";
import type { OntologyBlueprintDraft } from "../../../shared/ontology-blueprint-model";
import {
  ONTOLOGY_BLUEPRINT_IMPORT_MAX_BYTES,
  parseOntologyBlueprintImport,
  type ExistingOntologyLinkType,
  type ExistingOntologyObjectType,
  type ExistingOntologySourceMapping,
  type OntologyBlueprintImportPreview
} from "./OntologyBlueprintImportModel";
import "./OntologyBlueprintImportDialog.css";

export function OntologyBlueprintImportDialog({
  existingLinkTypes,
  existingObjectTypes,
  existingSourceMappings,
  pendingLinkTypeIds,
  pendingObjectTypeIds,
  projectId,
  saving,
  onClose,
  onImport
}: {
  existingLinkTypes: ExistingOntologyLinkType[];
  existingObjectTypes: ExistingOntologyObjectType[];
  existingSourceMappings: ExistingOntologySourceMapping[];
  pendingLinkTypeIds: string[];
  pendingObjectTypeIds: string[];
  projectId: string;
  saving: boolean;
  onClose: () => void;
  onImport: (draft: OntologyBlueprintDraft, fileName: string) => Promise<void>;
}) {
  const i18n = useI18n();
  const inputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState("");
  const [preview, setPreview] = useState<OntologyBlueprintImportPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [governedUpdateConfirmed, setGovernedUpdateConfirmed] = useState(false);

  async function readFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    setFileName(file.name);
    setPreview(null);
    setError(null);
    setGovernedUpdateConfirmed(false);
    if (!file.name.toLowerCase().endsWith(".json")) {
      setError(i18n.t("ontology.import.jsonRequired"));
      return;
    }
    if (file.size > ONTOLOGY_BLUEPRINT_IMPORT_MAX_BYTES) {
      setError(i18n.t("ontology.import.tooLarge"));
      return;
    }
    setReading(true);
    try {
      const text = await file.text();
      setPreview(parseOntologyBlueprintImport(text, {
        projectId,
        existingObjectTypes,
        existingLinkTypes,
        existingSourceMappings,
        pendingObjectTypeIds,
        pendingLinkTypeIds
      }));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : i18n.t("ontology.import.invalid"));
    } finally {
      setReading(false);
    }
  }

  async function importDraft() {
    if (!preview) return;
    setError(null);
    try {
      await onImport(preview.draft, fileName);
      onClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : i18n.t("ontology.import.failed"));
    }
  }

  return (
    <LocalizedDialog className="ontology-blueprint-import" icon="import" isOpen onClose={onClose} title={i18n.t("ontology.import.title")}>
      <DialogBody>
        <p>{i18n.t("ontology.import.description")}</p>
        <Callout intent={Intent.PRIMARY}>{i18n.t("ontology.import.governance")}</Callout>
        <input
          accept="application/json,.json"
          aria-label={i18n.t("ontology.import.chooseFile")}
          className="ontology-blueprint-import__file"
          ref={inputRef}
          type="file"
          onChange={(event) => void readFile(event)}
        />
        <Button
          className="ontology-blueprint-import__choose"
          icon="document-open"
          loading={reading}
          onClick={() => inputRef.current?.click()}
          text={fileName || i18n.t("ontology.import.chooseFile")}
        />
        {error ? <Callout className="ontology-blueprint-import__callout" intent={Intent.DANGER}>{error}</Callout> : null}
        {preview ? (
          <Callout className="ontology-blueprint-import__callout" intent={preview.warnings.length ? Intent.WARNING : Intent.SUCCESS}>
            <div className="ontology-blueprint-import__summary">
              <Tag minimal>{i18n.t("ontology.import.objects", { count: i18n.number(preview.summary.objects) })}</Tag>
              <Tag minimal intent="success">{i18n.t("ontology.import.createdObjects", { count: i18n.number(preview.summary.createdObjects) })}</Tag>
              <Tag minimal intent={preview.summary.updatedObjects ? "warning" : "none"}>{i18n.t("ontology.import.updatedObjects", { count: i18n.number(preview.summary.updatedObjects) })}</Tag>
              <Tag minimal>{i18n.t("ontology.import.properties", { count: i18n.number(preview.summary.properties) })}</Tag>
              <Tag minimal>{i18n.t("ontology.import.links", { count: i18n.number(preview.summary.links) })}</Tag>
              <Tag minimal intent="success">{i18n.t("ontology.import.createdLinks", { count: i18n.number(preview.summary.createdLinks) })}</Tag>
              <Tag minimal intent={preview.summary.updatedLinks ? "warning" : "none"}>{i18n.t("ontology.import.updatedLinks", { count: i18n.number(preview.summary.updatedLinks) })}</Tag>
              <Tag minimal>{i18n.t("ontology.import.sources", { count: i18n.number(preview.summary.sources) })}</Tag>
              <Tag minimal>{i18n.t("ontology.import.deployed", { count: i18n.number(preview.summary.deployedSources) })}</Tag>
              <Tag minimal>{i18n.t("ontology.import.prepared", { count: i18n.number(preview.summary.preparedSources) })}</Tag>
              {preview.summary.sourceRows !== undefined
                ? <Tag minimal>{i18n.t("ontology.import.rows", { count: i18n.number(preview.summary.sourceRows) })}</Tag>
                : null}
            </div>
            {preview.requiresGovernedUpdateConfirmation ? (
              <div className="ontology-blueprint-import__updates">
                <strong>{i18n.t("ontology.import.updateHeading")}</strong>
                <ul>
                  {preview.changes.objectTypes.filter((change) => change.operation === "update").map((change) => (
                    <li key={`object:${change.id}`}>
                      <code>{change.id}</code>
                      {change.addedProperties?.length ? ` · +${change.addedProperties.length} ${i18n.t("ontology.import.propertyChanges")}` : ""}
                      {change.removedProperties?.length ? ` · -${change.removedProperties.length} ${i18n.t("ontology.import.propertyChanges")}` : ""}
                      {change.changedProperties?.length ? ` · ~${change.changedProperties.length} ${i18n.t("ontology.import.propertyChanges")}` : ""}
                    </li>
                  ))}
                  {preview.changes.linkTypes.filter((change) => change.operation === "update").map((change) => (
                    <li key={`link:${change.id}`}><code>{change.id}</code></li>
                  ))}
                </ul>
                <Checkbox
                  checked={governedUpdateConfirmed}
                  label={i18n.t("ontology.import.confirmUpdates")}
                  onChange={(event) => setGovernedUpdateConfirmed(event.currentTarget.checked)}
                />
              </div>
            ) : null}
            {preview.warnings.map((warning) => <p key={warning}>{warning}</p>)}
          </Callout>
        ) : null}
      </DialogBody>
      <DialogFooter actions={<>
        <Button disabled={reading || saving} onClick={onClose} text={i18n.t("common.cancel")} />
        <Button
          disabled={!preview || reading || saving || (preview.requiresGovernedUpdateConfirmation && !governedUpdateConfirmed)}
          icon="import"
          intent={Intent.PRIMARY}
          loading={saving}
          onClick={() => void importDraft()}
          text={i18n.t("ontology.import.createDraft")}
        />
      </>} />
    </LocalizedDialog>
  );
}
