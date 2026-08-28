import { Button, Callout, Dialog, DialogBody, DialogFooter, FileInput, Tag, TextArea } from "@blueprintjs/core";
import { useEffect, useState } from "react";
import type { I18nApi } from "../../../i18n";
import "../../../styles/vendor/blueprint-file-input.scss";
import type { PipelineMappingBlueprintDraft } from "../core/pipelineTypes";
import {
  parsePipelineMappingBlueprintImport,
  type PipelineMappingBlueprintPreview
} from "./pipelineMappingBlueprintImport";

const MAX_BLUEPRINT_BYTES = 2 * 1024 * 1024;

export function pipelineMappingBlueprintDraft(
  sourceJson: string,
  preview: PipelineMappingBlueprintPreview,
  importedAt = new Date().toISOString()
): PipelineMappingBlueprintDraft {
  return {
    id: `mapping-blueprint:${preview.pipelineId}:${preview.name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "import"}`,
    name: preview.name,
    importedAt,
    sourceJson,
    inputSourceIds: preview.inputs.map((input) => input.sourceId),
    outputNames: preview.outputs.map((output) => output.outputName),
    targetObjectTypeId: preview.targetObjectTypeId,
    maxObservationAgeMinutes: preview.maxObservationAgeMinutes,
    status: "prepared"
  };
}

export function PipelineMappingBlueprintImportDialog({
  existingDraftIds,
  existingSourceIds,
  i18n,
  isOpen,
  pipelineId,
  projectId,
  onClose,
  onImport
}: {
  existingDraftIds: string[];
  existingSourceIds: string[];
  i18n: I18nApi;
  isOpen: boolean;
  pipelineId: string;
  projectId: string;
  onClose: () => void;
  onImport: (draft: PipelineMappingBlueprintDraft) => void;
}) {
  const [fileName, setFileName] = useState("");
  const [sourceJson, setSourceJson] = useState("");
  const [preview, setPreview] = useState<PipelineMappingBlueprintPreview | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) return;
    setFileName("");
    setSourceJson("");
    setPreview(null);
    setError(null);
  }, [isOpen]);

  const draft = preview ? pipelineMappingBlueprintDraft(sourceJson, preview) : null;
  const duplicate = Boolean(draft && existingDraftIds.includes(draft.id));
  const canImport = Boolean(draft && preview?.canCreateDraft);

  function previewSourceJson(text: string) {
    setPreview(null);
    setError(null);
    if (!text.trim()) return;
    if (new Blob([text]).size > MAX_BLUEPRINT_BYTES) {
      setError(i18n.t("pipeline.mappingImport.tooLarge"));
      return;
    }
    try {
      setPreview(parsePipelineMappingBlueprintImport(text, { projectId, pipelineId, existingSourceIds }));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : i18n.t("pipeline.mappingImport.invalid"));
    }
  }

  async function handleFile(file: File | null) {
    setPreview(null);
    setSourceJson("");
    setError(null);
    setFileName(file?.name ?? "");
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".json")) {
      setError(i18n.t("pipeline.mappingImport.jsonOnly"));
      return;
    }
    if (file.size > MAX_BLUEPRINT_BYTES) {
      setError(i18n.t("pipeline.mappingImport.tooLarge"));
      return;
    }
    try {
      const text = await file.text();
      setSourceJson(text);
      previewSourceJson(text);
    } catch {
      setError(i18n.t("pipeline.mappingImport.invalid"));
    }
  }

  return (
    <Dialog isOpen={isOpen} onClose={onClose} title={i18n.t("pipeline.mappingImport.title")}>
      <DialogBody>
        <FileInput
          fill
          inputProps={{ accept: ".json,application/json" }}
          onInputChange={(event) => void handleFile(event.currentTarget.files?.[0] ?? null)}
          text={fileName || i18n.t("pipeline.mappingImport.choose")}
        />
        <TextArea
          aria-label={i18n.t("pipeline.mappingImport.paste")}
          fill
          onChange={(event) => {
            setFileName("");
            setSourceJson(event.currentTarget.value);
            setPreview(null);
            setError(null);
          }}
          placeholder={i18n.t("pipeline.mappingImport.pastePlaceholder")}
          rows={8}
          value={sourceJson}
        />
        <Button
          disabled={!sourceJson.trim()}
          icon="search-template"
          onClick={() => previewSourceJson(sourceJson)}
        >
          {i18n.t("pipeline.mappingImport.previewJson")}
        </Button>
        {error ? <Callout intent="danger" title={i18n.t("pipeline.mappingImport.invalid")}>{error}</Callout> : null}
        {preview ? (
          <div className="pipeline-mapping-import-preview">
            <div className="pipeline-mapping-import-preview__tags">
              <Tag>{i18n.t("pipeline.mappingImport.inputs", { count: i18n.number(preview.summary.inputs) })}</Tag>
              <Tag>{i18n.t("pipeline.mappingImport.outputs", { count: i18n.number(preview.summary.outputs) })}</Tag>
              <Tag>{preview.targetObjectTypeId}</Tag>
              <Tag intent={preview.canCreateDraft ? "success" : "warning"}>{i18n.t("pipeline.mappingImport.freshness", { count: i18n.number(preview.maxObservationAgeMinutes) })}</Tag>
            </div>
            <p>{preview.name}</p>
            {preview.warnings.map((warning) => <Callout key={warning} intent={preview.canCreateDraft ? "primary" : "warning"}>{warning}</Callout>)}
            {duplicate ? <Callout intent="warning">{i18n.t("pipeline.mappingImport.duplicate")}</Callout> : null}
          </div>
        ) : null}
      </DialogBody>
      <DialogFooter
        actions={<>
          <Button onClick={onClose}>{i18n.t("common.cancel")}</Button>
          <Button
            disabled={!canImport}
            intent="primary"
            onClick={() => {
              if (!draft || !canImport) return;
              onImport(draft);
              onClose();
            }}
          >
            {i18n.t(duplicate ? "pipeline.mappingImport.updateDraft" : "pipeline.mappingImport.createDraft")}
          </Button>
        </>}
      />
    </Dialog>
  );
}
