import {
  Button,
  Dialog,
  DialogBody,
  DialogFooter,
  FormGroup,
  HTMLSelect,
  Switch
} from "@blueprintjs/core";
import { useEffect, useState } from "react";
import type { PipelineBuildSettings } from "#shared/pipeline";
import type { I18nApi } from "../../../i18n";
import { pipelineBatchComputeProfiles } from "../workspace/pipelineBuildSettingsModel";
import "./PipelineBuildSettingsDialog.css";

export function PipelineBuildSettingsDialog({
  i18n,
  isOpen,
  mutating,
  settings,
  onClose,
  onSave
}: {
  i18n: I18nApi;
  isOpen: boolean;
  mutating: boolean;
  settings: PipelineBuildSettings;
  onClose: () => void;
  onSave: (settings: PipelineBuildSettings) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState(settings);

  useEffect(() => {
    if (isOpen) setDraft(settings);
  }, [isOpen, settings]);

  const save = async () => {
    if (await onSave(draft)) onClose();
  };

  return (
    <Dialog
      className="pipeline-build-settings-dialog"
      icon="cog"
      isOpen={isOpen}
      title={i18n.t("pipeline.buildSettings.title")}
      onClose={onClose}
    >
      <DialogBody>
        <p>{i18n.t("pipeline.buildSettings.description")}</p>
        <FormGroup
          helperText={i18n.t("pipeline.buildSettings.computeProfileHint")}
          label={i18n.t("pipeline.buildSettings.computeProfile")}
        >
          <HTMLSelect
            fill
            value={draft.computeProfile}
            onChange={(event) => setDraft((current) => ({
              ...current,
              computeProfile: event.currentTarget.value as PipelineBuildSettings["computeProfile"]
            }))}
          >
            {pipelineBatchComputeProfiles.map((profile) => (
              <option key={profile} value={profile}>
                {i18n.t(`pipeline.buildSettings.profile.${profile}`)}
              </option>
            ))}
          </HTMLSelect>
        </FormGroup>
        <FormGroup
          helperText={i18n.t("pipeline.buildSettings.managementHint")}
          label={i18n.t("pipeline.buildSettings.profileManagement")}
        >
          <HTMLSelect
            fill
            value={draft.profileManagement}
            onChange={(event) => setDraft((current) => ({
              ...current,
              profileManagement: event.currentTarget.value as PipelineBuildSettings["profileManagement"]
            }))}
          >
            <option value="fixed">{i18n.t("pipeline.buildSettings.fixed")}</option>
            <option value="managed">{i18n.t("pipeline.buildSettings.managed")}</option>
          </HTMLSelect>
        </FormGroup>
        <Switch
          checked={draft.nativeAcceleration}
          label={i18n.t("pipeline.buildSettings.nativeAcceleration")}
          onChange={(event) => setDraft((current) => ({
            ...current,
            nativeAcceleration: event.currentTarget.checked
          }))}
        />
        <p className="pipeline-build-settings-dialog__hint">
          {i18n.t("pipeline.buildSettings.nativeAccelerationHint")}
        </p>
      </DialogBody>
      <DialogFooter
        actions={(
          <>
            <Button disabled={mutating} onClick={onClose}>{i18n.t("common.cancel")}</Button>
            <Button intent="primary" loading={mutating} onClick={() => void save()}>
              {i18n.t("common.save")}
            </Button>
          </>
        )}
      />
    </Dialog>
  );
}
