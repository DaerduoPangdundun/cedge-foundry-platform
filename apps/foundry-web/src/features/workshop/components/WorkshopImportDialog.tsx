// @ts-nocheck -- restored legacy Workshop UI baseline; migrate to canonical contracts before activation.
import { Button, Callout, Dialog, DialogBody, DialogFooter, Intent, Tag } from "@blueprintjs/core";
import { useRef, useState, type ChangeEvent } from "react";
import type { WorkshopDraftPayload } from "#shared/workshop";
import { useI18n } from "../../../i18n/context";
import {
  parseWorkshopDraftImport,
  WORKSHOP_DRAFT_IMPORT_MAX_BYTES,
  type WorkshopDraftImportPreview
} from "../model/workshopDraftImport";
import "./WorkshopImportDialog.css";

export function WorkshopImportDialog({
  availableObjectTypeIds,
  projectId,
  onClose,
  onImport
}: {
  availableObjectTypeIds: string[];
  projectId: string;
  onClose: () => void;
  onImport: (payload: WorkshopDraftPayload, fileName: string) => void;
}) {
  const i18n = useI18n();
  const inputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState("");
  const [preview, setPreview] = useState<WorkshopDraftImportPreview | null>(null);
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
      setError(i18n.t("workshop.import.jsonRequired"));
      return;
    }
    if (file.size > WORKSHOP_DRAFT_IMPORT_MAX_BYTES) {
      setError(i18n.t("workshop.import.tooLarge"));
      return;
    }
    setReading(true);
    try {
      const text = await file.text();
      setPreview(parseWorkshopDraftImport(text, { projectId, availableObjectTypeIds }));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : i18n.t("workshop.import.invalid"));
    } finally {
      setReading(false);
    }
  }

  return (
    <Dialog className="workshop-import-dialog" icon="import" isOpen onClose={onClose} title={i18n.t("workshop.import.title")}>
      <DialogBody>
        <p>{i18n.t("workshop.import.description")}</p>
        <input
          accept="application/json,.json"
          aria-label={i18n.t("workshop.import.chooseFile")}
          className="workshop-import-dialog__file"
          ref={inputRef}
          type="file"
          onChange={(event) => void readFile(event)}
        />
        <Button
          icon="document-open"
          loading={reading}
          onClick={() => inputRef.current?.click()}
          text={fileName || i18n.t("workshop.import.chooseFile")}
        />
        {error ? <Callout className="workshop-import-dialog__callout" intent={Intent.DANGER}>{error}</Callout> : null}
        {preview ? (
          <Callout className="workshop-import-dialog__callout" intent={preview.warnings.length ? Intent.WARNING : Intent.SUCCESS}>
            <div className="workshop-import-dialog__summary">
              <Tag minimal>{i18n.t("workshop.import.pages", { count: i18n.number(preview.summary.pages) })}</Tag>
              <Tag minimal>{i18n.t("workshop.import.sections", { count: i18n.number(preview.summary.sections) })}</Tag>
              <Tag minimal>{i18n.t("workshop.import.variables", { count: i18n.number(preview.summary.variables) })}</Tag>
              <Tag minimal>{i18n.t("workshop.import.sources", { count: i18n.number(preview.summary.dataSources) })}</Tag>
              <Tag minimal>{i18n.t("workshop.import.widgets", { count: i18n.number(preview.summary.widgets) })}</Tag>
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
          onClick={() => preview && onImport(preview.payload, fileName)}
          text={i18n.t("workshop.import.createDraft")}
        />
      </>} />
    </Dialog>
  );
}
