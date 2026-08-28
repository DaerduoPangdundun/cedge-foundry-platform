import { Button, Callout, Checkbox, Dialog, HTMLSelect, Icon, Spinner, Tag } from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import type { PipelineDatasetOutputSettings } from "#shared/pipeline";
import type { PlatformProjectResourceRecord } from "#shared/projects";
import type { I18nApi } from "../../../i18n";
import { loadPipelineOverwriteDatasetCandidates } from "../clients/pipelineDatasetTargetClient";

export function PipelineDatasetOverwritePanel({
  i18n,
  onChange,
  projectId,
  settings
}: {
  i18n: I18nApi;
  onChange: (settings: PipelineDatasetOutputSettings) => void;
  projectId?: string;
  settings: PipelineDatasetOutputSettings;
}) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [resources, setResources] = useState<PlatformProjectResourceRecord[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const selected = useMemo(
    () => resources.find((resource) => resource.resourceId === selectedId),
    [resources, selectedId]
  );
  useEffect(() => {
    if (!open || !projectId) return;
    const controller = new AbortController();
    let active = true;
    setLoading(true);
    setError(null);
    void loadPipelineOverwriteDatasetCandidates(projectId, controller.signal)
      .then((candidates) => {
        if (!active) return;
        setResources(candidates);
        setSelectedId(candidates[0]?.resourceId ?? "");
      })
      .catch((reason) => {
        if (active) setError(reason instanceof Error ? reason.message : String(reason));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [open, projectId]);
  const target = settings.overwriteDataset;
  return (
    <details className="pipeline-dataset-overwrite">
      <summary>
        <Icon icon="exchange" />
        <span>{i18n.t("pipeline.outputConfig.overwriteDataset")}</span>
        {target ? <Tag intent={target.status === "claimed" ? "success" : "warning"} minimal>{target.status}</Tag> : null}
      </summary>
      <div className="pipeline-dataset-output-settings__body">
        <small>{i18n.t("pipeline.outputConfig.overwriteDatasetHelp")}</small>
        {target ? <code>{target.resourceId}</code> : null}
        <Button disabled={!projectId} icon="exchange" onClick={() => {
          setConfirmed(false);
          setOpen(true);
        }}>
          {i18n.t(target ? "pipeline.outputConfig.changeOverwriteDataset" : "pipeline.outputConfig.chooseOverwriteDataset")}
        </Button>
      </div>
      <Dialog isOpen={open} onClose={() => setOpen(false)} title={i18n.t("pipeline.outputConfig.overwriteDialogTitle")}>
        <div className="bp6-dialog-body pipeline-overwrite-dialog-body">
          <Callout intent="danger" title={i18n.t("pipeline.outputConfig.overwriteWarningTitle")}>
            {i18n.t("pipeline.outputConfig.overwriteWarning")}
          </Callout>
          {loading ? <Spinner size={22} /> : null}
          {error ? <Callout intent="danger">{error}</Callout> : null}
          {!loading && !error ? (
            <HTMLSelect
              fill
              onChange={(event) => {
                setSelectedId(event.currentTarget.value);
                setConfirmed(false);
              }}
              options={resources.length
                ? resources.map((resource) => ({ value: resource.resourceId, label: `${resource.name} · ${resource.resourceId}` }))
                : [{ value: "", label: i18n.t("pipeline.outputConfig.noOverwriteDatasets") }]}
              value={selectedId}
            />
          ) : null}
          <Checkbox
            checked={confirmed}
            disabled={!selected}
            label={i18n.t("pipeline.outputConfig.confirmOverwrite")}
            onChange={(event) => setConfirmed(event.currentTarget.checked)}
          />
        </div>
        <div className="bp6-dialog-footer">
          <div className="bp6-dialog-footer-actions">
            <Button onClick={() => setOpen(false)}>{i18n.t("common.cancel")}</Button>
            <Button
              disabled={!selected || !confirmed}
              intent="danger"
              onClick={() => {
                if (!selected) return;
                onChange({
                  ...settings,
                  overwriteDataset: {
                    resourceId: selected.resourceId,
                    claimId: crypto.randomUUID(),
                    status: "requested",
                    requestedAt: new Date().toISOString(),
                    expectedUpdatedAt: selected.updatedAt
                  }
                });
                setOpen(false);
              }}
            >
              {i18n.t("pipeline.outputConfig.confirmOverwriteAction")}
            </Button>
          </div>
        </div>
      </Dialog>
    </details>
  );
}
