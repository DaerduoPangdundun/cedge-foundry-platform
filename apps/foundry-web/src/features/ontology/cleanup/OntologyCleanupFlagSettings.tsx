import {
  Button,
  Callout,
  Card,
  HTMLSelect,
  Icon,
  InputGroup,
  NumericInput,
  Radio,
  RadioGroup,
  Switch,
  Tag
} from "@blueprintjs/core";
import { useEffect, useState } from "react";
import { useI18n } from "../../../i18n/context";
import {
  DEFAULT_CLEANUP_SETTINGS,
  type CleanupFlagId,
  type CleanupPriority,
  type CleanupSettings,
  validateCleanupSettings
} from "./OntologyCleanupModel";
import { cleanupFlagLabel } from "./OntologyCleanupLabels";

export function OntologyCleanupFlagSettings({
  canEdit = true,
  settings,
  busy = false,
  onCancel,
  onSave
}: {
  canEdit?: boolean;
  settings: CleanupSettings;
  busy?: boolean;
  onCancel: () => void;
  onSave: (settings: CleanupSettings) => void;
}) {
  const i18n = useI18n();
  const [draft, setDraft] = useState(settings);
  useEffect(() => setDraft(settings), [settings]);
  const validation = validateCleanupSettings(draft);
  const unchanged = JSON.stringify(draft) === JSON.stringify(settings);
  const updateFlag = (id: CleanupFlagId, patch: Partial<CleanupSettings["flags"][number]>) => {
    setDraft((current) => ({
      ...current,
      mode: "custom",
      flags: current.flags.map((flag) => flag.id === id ? { ...flag, ...patch } : flag)
    }));
  };

  return (
    <Card className="ontology-cleanup-settings" elevation={0}>
      <header><Icon icon="flag" /><h2>{i18n.t("cleanup.flagSettings")}</h2></header>
      <div className="ontology-cleanup-settings__body">
        <h3>{i18n.t("cleanup.settings.chooseConfiguration")}</h3>
        <RadioGroup
          className="ontology-cleanup-mode"
          selectedValue={draft.mode}
          onChange={(event) => {
            const mode = event.currentTarget.value as CleanupSettings["mode"];
            setDraft(mode === "optimized" ? DEFAULT_CLEANUP_SETTINGS : { ...draft, mode });
          }}
        >
          <Radio
            className="ontology-cleanup-mode-card"
            disabled={!canEdit || busy}
            labelElement={(
              <div className="ontology-cleanup-mode-copy">
                <div><strong>{i18n.t("cleanup.settings.optimized")}</strong><Tag minimal>{i18n.t("cleanup.settings.default")}</Tag></div>
                <small>{i18n.t("cleanup.settings.optimizedDescription")}</small>
              </div>
            )}
            value="optimized"
          />
          <Radio
            className="ontology-cleanup-mode-card"
            disabled={!canEdit || busy}
            labelElement={(
              <div className="ontology-cleanup-mode-copy">
                <div><strong>{i18n.t("cleanup.settings.custom")}</strong></div>
                <small>{i18n.t("cleanup.settings.customDescription")}</small>
              </div>
            )}
            value="custom"
          />
        </RadioGroup>
        <h3>{i18n.t("cleanup.settings.chooseFlags")}</h3>
        <div className="ontology-cleanup-settings__flags">
          {draft.flags.map((flag) => (
            <div className="ontology-cleanup-setting-row" key={flag.id}>
              <div className="ontology-cleanup-setting-row__main">
                <Switch
                  checked={flag.enabled}
                  disabled={!canEdit || draft.mode === "optimized" || busy}
                  label={cleanupFlagLabel(i18n, flag.id)}
                  onChange={() => updateFlag(flag.id, { enabled: !flag.enabled })}
                />
                {flag.id === "stale_datasource" ? (
                  <>
                    <NumericInput
                      disabled={!canEdit || draft.mode === "optimized" || !flag.enabled || busy}
                      intent={validation.invalidStaleDays ? "danger" : "none"}
                      min={1}
                      max={3650}
                      value={flag.days ?? 90}
                      onValueChange={(days) => updateFlag(flag.id, { days })}
                    />
                    {validation.invalidStaleDays ? (
                      <small className="ontology-cleanup-setting-row__error">
                        {i18n.t("cleanup.settings.invalidStaleDays")}
                      </small>
                    ) : null}
                  </>
                ) : null}
                {flag.id === "name_regex" ? (
                  <>
                    <InputGroup
                      aria-invalid={validation.invalidNamePattern}
                      disabled={!canEdit || draft.mode === "optimized" || !flag.enabled || busy}
                      intent={validation.invalidNamePattern ? "danger" : "none"}
                      leftIcon="regex"
                      maxLength={200}
                      value={flag.pattern ?? ""}
                      onChange={(event) => updateFlag(flag.id, { pattern: event.target.value })}
                    />
                    {validation.invalidNamePattern ? (
                      <small className="ontology-cleanup-setting-row__error">
                        {i18n.t("cleanup.settings.invalidNamePattern")}
                      </small>
                    ) : null}
                  </>
                ) : null}
              </div>
              <span className="ontology-cleanup-setting-row__priority">{i18n.t("cleanup.column.priority")}</span>
              <HTMLSelect
                disabled={!canEdit || draft.mode === "optimized" || !flag.enabled || busy}
                value={flag.priority}
                onChange={(event) => updateFlag(flag.id, { priority: event.target.value as CleanupPriority })}
              >
                <option value="high">{i18n.t("cleanup.priority.high")}</option>
                <option value="medium">{i18n.t("cleanup.priority.medium")}</option>
                <option value="low">{i18n.t("cleanup.priority.low")}</option>
              </HTMLSelect>
            </div>
          ))}
        </div>
        <Callout icon="info-sign">{i18n.t("cleanup.settings.saveNotice")}</Callout>
        <footer>
          <Button disabled={busy} text={i18n.t("cleanup.settings.cancel")} onClick={onCancel} />
          <Button
            disabled={!canEdit || unchanged || !validation.valid || busy}
            intent="primary"
            loading={busy}
            text={i18n.t("cleanup.settings.saveChanges")}
            onClick={() => onSave(draft)}
          />
        </footer>
      </div>
    </Card>
  );
}
