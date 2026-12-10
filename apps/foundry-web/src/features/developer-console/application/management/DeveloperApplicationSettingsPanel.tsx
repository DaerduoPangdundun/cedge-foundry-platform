import type { DeveloperApplicationRecord } from "#shared/developer-applications";
import { Alert, Button, Callout, Card, FormGroup, HTMLSelect, Icon, type IconName, InputGroup, Tag, TextArea } from "@blueprintjs/core";
import { useEffect, useState, type CSSProperties } from "react";
import { useI18n } from "../../../../i18n/context";
import { archiveDeveloperApplication, updateDeveloperApplication } from "../../developerConsoleClient";
import { splitAllowlist, stringArraysEqual } from "./model";
import { applicationIconColors, applicationIconOptions } from "../../wizard/DeveloperConsoleWizardBasicStep";

export function DeveloperApplicationSettingsPanel({ application, onApplicationChanged }: {
  application: DeveloperApplicationRecord;
  onApplicationChanged: (application: DeveloperApplicationRecord) => void;
}) {
  const i18n = useI18n();
  const [displayName, setDisplayName] = useState(application.displayName);
  const [description, setDescription] = useState(application.description);
  const [icon, setIcon] = useState<IconName>((application.icon ?? "media") as IconName);
  const [iconColor, setIconColor] = useState(application.iconColor ?? applicationIconColors[0]);
  const [redirectUris, setRedirectUris] = useState(application.authorizationProfile.redirectUris.join("\n"));
  const [corsOrigins, setCorsOrigins] = useState(application.authorizationProfile.corsOrigins.join("\n"));
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [archiveConfirmationOpen, setArchiveConfirmationOpen] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const readOnly = application.status === "archived";
  const changed = displayName.trim() !== application.displayName
    || description.trim() !== application.description
    || icon !== (application.icon ?? "media")
    || iconColor !== (application.iconColor ?? applicationIconColors[0])
    || !stringArraysEqual(splitAllowlist(redirectUris), application.authorizationProfile.redirectUris)
    || !stringArraysEqual(splitAllowlist(corsOrigins), application.authorizationProfile.corsOrigins);

  useEffect(() => {
    setDisplayName(application.displayName);
    setDescription(application.description);
    setIcon((application.icon ?? "media") as IconName);
    setIconColor(application.iconColor ?? applicationIconColors[0]);
    setRedirectUris(application.authorizationProfile.redirectUris.join("\n"));
    setCorsOrigins(application.authorizationProfile.corsOrigins.join("\n"));
  }, [application.applicationId, application.revision, application.authorizationProfile.corsOrigins, application.authorizationProfile.redirectUris, application.description, application.displayName, application.icon, application.iconColor]);

  async function saveSettings() {
    setSaving(true);
    setSaved(false);
    setError(null);
    try {
      const updated = await updateDeveloperApplication(application, {
        displayName: displayName.trim(),
        description: description.trim(),
        icon,
        iconColor,
        authorizationProfile: {
          redirectUris: splitAllowlist(redirectUris),
          corsOrigins: splitAllowlist(corsOrigins)
        }
      });
      onApplicationChanged(updated);
      setSaved(true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setSaving(false);
    }
  }

  async function archiveApplication() {
    setArchiving(true);
    setError(null);
    try {
      onApplicationChanged(await archiveDeveloperApplication(application));
      setArchiveConfirmationOpen(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setArchiving(false);
    }
  }

  return (
    <section className="developer-console-settings">
      {readOnly ? <Callout icon="lock" intent="warning" title={i18n.t("developerConsole.readOnlyArchived")}>{i18n.t("developerConsole.readOnlyArchivedDescription")}</Callout> : null}
      {saved ? <Callout icon="tick-circle" intent="success" title={i18n.t("developerConsole.settings.saved")}>{i18n.t("developerConsole.settings.savedDescription")}</Callout> : null}
      {error ? <Callout icon="error" intent="danger" title={i18n.t("developerConsole.settings.saveFailed")}>{error}</Callout> : null}
      <Card className="developer-console-settings__card">
        <header>
          <div><span className="developer-console__eyebrow">{i18n.t("developerConsole.eyebrow.applicationConfiguration")}</span><h2>{i18n.t("developerConsole.settings.general")}</h2><p>{i18n.t("developerConsole.settings.generalDescription")}</p></div>
          <Button disabled={readOnly || !changed || !displayName.trim()} icon="floppy-disk" intent="primary" loading={saving} onClick={() => void saveSettings()} text={i18n.t("developerConsole.settings.save")} />
        </header>
        <div className="developer-console-settings__form">
          <FormGroup label={i18n.t("developerConsole.applicationName")} labelFor="developer-console-settings-name"><InputGroup id="developer-console-settings-name" disabled={readOnly} value={displayName} onChange={(event) => { setDisplayName(event.currentTarget.value); setSaved(false); }} /></FormGroup>
          <FormGroup label={i18n.t("developerConsole.logoOptional")} labelFor="developer-console-settings-icon">
            <div className="developer-console-settings__icon-picker">
              <span style={{ "--developer-console-icon-color": iconColor } as CSSProperties}><Icon icon={icon} /></span>
              <HTMLSelect id="developer-console-settings-icon" disabled={readOnly} fill options={applicationIconOptions} value={icon} onChange={(event) => { setIcon(event.currentTarget.value as IconName); setSaved(false); }} />
              <div aria-label={i18n.t("developerConsole.settings.iconColor")} className="developer-console-settings__icon-colors">
                {applicationIconColors.map((color) => <Button active={color === iconColor} aria-label={color} className="developer-console-settings__icon-color" disabled={readOnly} key={color} minimal onClick={() => { setIconColor(color); setSaved(false); }} style={{ "--developer-console-swatch": color } as CSSProperties} />)}
              </div>
            </div>
          </FormGroup>
          <FormGroup label={i18n.t("developerConsole.descriptionOptional")} labelFor="developer-console-settings-description"><TextArea id="developer-console-settings-description" disabled={readOnly} fill rows={4} value={description} onChange={(event) => { setDescription(event.currentTarget.value); setSaved(false); }} /></FormGroup>
        </div>
      </Card>
      <div className="developer-console-settings__grid">
        <Card className="developer-console-settings__card">
          <header><div><h2>{i18n.t("developerConsole.settings.oauth")}</h2><p>{i18n.t("developerConsole.settings.oauthDescription")}</p></div><Tag icon="shield" minimal>{application.authorizationProfile.mode}</Tag></header>
          <div className="developer-console-settings__form">
            <FormGroup helperText={i18n.t("developerConsole.settings.redirectHelp")} label={i18n.t("developerConsole.client.redirectUris")} labelFor="developer-console-settings-redirects"><TextArea id="developer-console-settings-redirects" disabled={readOnly} fill placeholder="https://app.example/callback" rows={5} value={redirectUris} onChange={(event) => { setRedirectUris(event.currentTarget.value); setSaved(false); }} /></FormGroup>
            <FormGroup helperText={i18n.t("developerConsole.settings.corsHelp")} label={i18n.t("developerConsole.client.corsOrigins")} labelFor="developer-console-settings-cors"><TextArea id="developer-console-settings-cors" disabled={readOnly} fill placeholder="https://app.example" rows={5} value={corsOrigins} onChange={(event) => { setCorsOrigins(event.currentTarget.value); setSaved(false); }} /></FormGroup>
          </div>
        </Card>
        <Card className="developer-console-settings__card developer-console-settings__identity">
          <header><div><h2>{i18n.t("developerConsole.settings.identity")}</h2><p>{i18n.t("developerConsole.settings.identityDescription")}</p></div></header>
          <dl>
            <div><dt>{i18n.t("developerConsole.applicationId")}</dt><dd><code>{application.applicationId}</code></dd></div>
            <div><dt>{i18n.t("developerConsole.project")}</dt><dd><code>{application.projectId}</code></dd></div>
            <div><dt>{i18n.t("developerConsole.settings.slug")}</dt><dd><code>{application.slug}</code></dd></div>
            <div><dt>{i18n.t("developerConsole.applicationType")}</dt><dd>{application.applicationType}</dd></div>
            <div><dt>{i18n.t("developerConsole.settings.revision")}</dt><dd>{application.revision}</dd></div>
          </dl>
        </Card>
      </div>
      <Card className="developer-console-settings__card developer-console-settings__danger" elevation={0}>
        <div><h2>{i18n.t("developerConsole.settings.dangerZone")}</h2><p>{i18n.t("developerConsole.settings.archiveDescription")}</p></div>
        <Button disabled={readOnly} icon="archive" intent="danger" onClick={() => setArchiveConfirmationOpen(true)} text={i18n.t("developerConsole.settings.archive")} />
      </Card>
      <Alert
        cancelButtonText={i18n.t("common.cancel")}
        confirmButtonText={i18n.t("developerConsole.settings.archive")}
        icon="warning-sign"
        intent="danger"
        isOpen={archiveConfirmationOpen}
        loading={archiving}
        onCancel={() => setArchiveConfirmationOpen(false)}
        onConfirm={() => void archiveApplication()}
      >
        <p>{i18n.t("developerConsole.settings.archiveConfirmation", { name: application.displayName })}</p>
      </Alert>
    </section>
  );
}
