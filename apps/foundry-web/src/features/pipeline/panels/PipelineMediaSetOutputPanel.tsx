import { Button, Callout, FormGroup, HTMLSelect, InputGroup, Tag } from "@blueprintjs/core";
import type { PipelineLocalOutputRecord, PipelineMediaSetMediaType, PipelineMediaSetOutputDefinition } from "#shared/pipeline";
import type { I18nApi } from "../../../i18n";

const FORMATS: Record<PipelineMediaSetMediaType, readonly string[]> = {
  document: ["application/pdf", "text/plain"],
  image: ["image/png", "image/jpeg", "image/webp"],
  audio: ["audio/mpeg", "audio/wav", "audio/ogg"],
  video: ["video/mp4", "video/webm"],
  multimodal: ["application/octet-stream"]
};

export function PipelineMediaSetOutputPanel({
  i18n,
  output,
  onBack,
  onChange,
  onCollapsedChange
}: {
  i18n: I18nApi;
  output: PipelineLocalOutputRecord;
  onBack: () => void;
  onChange: (outputId: string, definition: PipelineMediaSetOutputDefinition) => void;
  onCollapsedChange: (collapsed: boolean) => void;
}) {
  const definition = output.mediaSetOutput;
  if (!definition) return null;
  const update = (patch: Partial<PipelineMediaSetOutputDefinition>) => onChange(output.id, { ...definition, ...patch });
  const sourceMimeType = output.preview.mimeType?.split(";", 1)[0]?.trim().toLowerCase();
  const ready = Boolean(definition.mediaSetId.trim() && definition.title.trim() && definition.format.trim() && sourceMimeType === definition.format);
  return (
    <section className="pipeline-output-config-panel">
      <header className="pipeline-output-config-header">
        <Button icon="arrow-left" minimal onClick={onBack}>{i18n.t("common.back")}</Button>
        <strong>{i18n.t("pipeline.mediaSet.title")}</strong>
        <Button icon="chevron-right" minimal onClick={() => onCollapsedChange(true)} />
      </header>
      <div className="pipeline-output-config-body">
        <Callout icon="history" intent="primary">{i18n.t("pipeline.mediaSet.transactionalOnly")}</Callout>
        <FormGroup label={i18n.t("pipeline.mediaSet.name")}><InputGroup value={definition.title} onChange={(event) => update({ title: event.currentTarget.value })} /></FormGroup>
        <FormGroup label={i18n.t("pipeline.mediaSet.id")}><InputGroup value={definition.mediaSetId} onChange={(event) => update({ mediaSetId: event.currentTarget.value })} /></FormGroup>
        <FormGroup label={i18n.t("pipeline.mediaSet.mediaType")}>
          <HTMLSelect fill value={definition.mediaType} onChange={(event) => {
            const mediaType = event.currentTarget.value as PipelineMediaSetMediaType;
            update({ mediaType, format: FORMATS[mediaType][0] ?? "" });
          }}>{Object.keys(FORMATS).map((type) => <option key={type} value={type}>{type}</option>)}</HTMLSelect>
        </FormGroup>
        <FormGroup label={i18n.t("pipeline.mediaSet.format")} helperText={i18n.t("pipeline.mediaSet.sourceFormat", { format: sourceMimeType ?? "—" })}>
          <HTMLSelect fill value={definition.format} onChange={(event) => update({ format: event.currentTarget.value })}>{FORMATS[definition.mediaType].map((format) => <option key={format} value={format}>{format}</option>)}</HTMLSelect>
        </FormGroup>
        <div className="pipeline-output-config-summary"><span>{output.preview.fileName}</span><Tag intent={ready ? "success" : "warning"}>{i18n.t(ready ? "pipeline.mediaSet.ready" : "pipeline.mediaSet.incomplete")}</Tag></div>
      </div>
    </section>
  );
}
