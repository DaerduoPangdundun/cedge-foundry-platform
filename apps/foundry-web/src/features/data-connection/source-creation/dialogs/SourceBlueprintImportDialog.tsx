import { Button, Callout, Dialog, DialogBody, DialogFooter, Intent, Tag } from "@blueprintjs/core";
import { useRef, useState, type ChangeEvent } from "react";
import { useI18n } from "../../../../i18n/context";
import type { Source, SourceType } from "../domain/sourceCreationModel";
import {
  parseSourceBlueprintImport,
  SOURCE_BLUEPRINT_IMPORT_MAX_BYTES,
  type SourceBlueprintImportPreview
} from "./sourceBlueprintImport";
import "./SourceBlueprintImportDialog.css";

export function SourceBlueprintImportDialog({
  existingSources,
  projectId,
  sourceType,
  onApply,
  onClose
}: {
  existingSources: Source[];
  projectId: string;
  sourceType: SourceType;
  onApply: (preview: SourceBlueprintImportPreview) => void;
  onClose: () => void;
}) {
  const i18n = useI18n();
  const inputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState("");
  const [preview, setPreview] = useState<SourceBlueprintImportPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reading, setReading] = useState(false);

  async function readFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    setFileName(file.name);
    setPreview(null);
    setError(null);
    if (!file.name.toLowerCase().endsWith(".json")) {
      setError(i18n.t("dataConnection.import.jsonRequired"));
      return;
    }
    if (file.size > SOURCE_BLUEPRINT_IMPORT_MAX_BYTES) {
      setError(i18n.t("dataConnection.import.tooLarge"));
      return;
    }
    setReading(true);
    try {
      const text = await file.text();
      setPreview(parseSourceBlueprintImport(text, {
        projectId,
        sourceType,
        existingSourceIds: existingSources.map((source) => source.id),
        existingSourceNames: existingSources.map((source) => source.name)
      }));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : i18n.t("dataConnection.import.invalid"));
    } finally {
      setReading(false);
    }
  }

  return (
    <Dialog className="dc-source-blueprint-import" icon="import" isOpen onClose={onClose} title={i18n.t("dataConnection.import.title")}>
      <DialogBody>
        <p>{i18n.t("dataConnection.import.description")}</p>
        <Callout intent={Intent.PRIMARY}>{i18n.t("dataConnection.import.governance")}</Callout>
        <input
          accept="application/json,.json"
          aria-label={i18n.t("dataConnection.import.chooseFile")}
          className="dc-source-blueprint-import__file"
          ref={inputRef}
          type="file"
          onChange={(event) => void readFile(event)}
        />
        <Button
          className="dc-source-blueprint-import__choose"
          icon="document-open"
          loading={reading}
          onClick={() => inputRef.current?.click()}
          text={fileName || i18n.t("dataConnection.import.chooseFile")}
        />
        {error ? <Callout className="dc-source-blueprint-import__callout" intent={Intent.DANGER}>{error}</Callout> : null}
        {preview ? (
          <Callout className="dc-source-blueprint-import__callout" intent={Intent.SUCCESS}>
            <div className="dc-source-blueprint-import__summary">
              <Tag minimal>{preview.summary.endpoint}</Tag>
              <Tag minimal>{preview.summary.apiRoot}</Tag>
              <Tag minimal>{i18n.t("dataConnection.import.pagination", { mode: preview.summary.paginationMode })}</Tag>
              {preview.summary.recordProjection !== "none"
                ? <Tag minimal>{i18n.t("dataConnection.import.projection", { mode: preview.summary.recordProjection })}</Tag>
                : null}
              <Tag minimal>{i18n.t("dataConnection.import.pageSize", { count: i18n.number(preview.summary.pageSize) })}</Tag>
              <Tag minimal>{i18n.t("dataConnection.import.maxPages", { count: i18n.number(preview.summary.maxPages) })}</Tag>
              {preview.summary.expectedRecords !== undefined
                ? <Tag minimal>{i18n.t("dataConnection.import.records", { count: i18n.number(preview.summary.expectedRecords) })}</Tag>
                : null}
              {preview.summary.targetObjectTypeId
                ? <Tag minimal>{i18n.t("dataConnection.import.target", { target: preview.summary.targetObjectTypeId })}</Tag>
                : null}
            </div>
            {preview.warnings.map((warning) => <p key={warning}>{warning}</p>)}
          </Callout>
        ) : null}
      </DialogBody>
      <DialogFooter actions={<>
        <Button disabled={reading} onClick={onClose} text={i18n.t("common.cancel")} />
        <Button
          disabled={!preview || reading}
          icon="import"
          intent={Intent.PRIMARY}
          onClick={() => {
            if (!preview) return;
            onApply(preview);
            onClose();
          }}
          text={i18n.t("dataConnection.import.apply")}
        />
      </>} />
    </Dialog>
  );
}
