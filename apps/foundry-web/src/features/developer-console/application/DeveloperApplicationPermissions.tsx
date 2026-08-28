import type { DeveloperApplicationRecord } from "#shared/developer-applications";
import {
  Button,
  Callout,
  Card,
  Dialog,
  DialogBody,
  DialogFooter,
  FormGroup,
  HTMLSelect,
  Icon,
  InputGroup,
  Radio,
  Tab,
  Tabs,
  Tag,
} from "@blueprintjs/core";
import { useEffect, useState } from "react";
import { useI18n } from "../../../i18n/context";
import {
  updateDeveloperApplication,
  type DeveloperApplicationOperations,
} from "../developerConsoleClient";
import { copyToClipboard, hasValidRedirectUri } from "../DeveloperConsoleModel";

type OAuthTab = "credentials" | "restrictions";

export function DeveloperApplicationOauthScopes({
  application,
  operations,
  onApplicationChanged,
}: {
  application: DeveloperApplicationRecord;
  operations: DeveloperApplicationOperations;
  onApplicationChanged: (application: DeveloperApplicationRecord) => void;
}) {
  const i18n = useI18n();
  const [tab, setTab] = useState<OAuthTab>("credentials");
  return (
    <section
      className="developer-console-oauth"
      aria-labelledby="developer-console-oauth-title"
    >
      <h1 id="developer-console-oauth-title">
        {i18n.t("developerConsole.oauth.title")}
      </h1>
      <Tabs
        id={`developer-application-oauth-${application.applicationId}`}
        onChange={(next) => setTab(next as OAuthTab)}
        selectedTabId={tab}
      >
        <Tab
          id="credentials"
          title={i18n.t("developerConsole.oauth.credentialsAndGrants")}
        />
        <Tab
          id="restrictions"
          title={i18n.t("developerConsole.oauth.restrictionsAndAccess")}
        />
      </Tabs>
      <div className="developer-console-oauth__tab-panel">
        {tab === "credentials" ? (
          <OAuthCredentialsAndGrants
            application={application}
            operations={operations}
            onApplicationChanged={onApplicationChanged}
          />
        ) : (
          <OAuthRestrictionsAndAccess
            application={application}
            onApplicationChanged={onApplicationChanged}
          />
        )}
      </div>
    </section>
  );
}

function OAuthCredentialsAndGrants({
  application,
  operations,
  onApplicationChanged,
}: {
  application: DeveloperApplicationRecord;
  operations: DeveloperApplicationOperations;
  onApplicationChanged: (application: DeveloperApplicationRecord) => void;
}) {
  const i18n = useI18n();
  const availableClients = operations.clients.filter(
    (client) => client.status === "active",
  );
  const [selectedClientId, setSelectedClientId] = useState(
    availableClients[0]?.clientId ?? operations.clients[0]?.clientId ?? "",
  );
  const activeClient =
    operations.clients.find((client) => client.clientId === selectedClientId) ??
    availableClients[0] ??
    operations.clients[0];
  const [redirectUris, setRedirectUris] = useState(() =>
    application.authorizationProfile.redirectUris.length
      ? application.authorizationProfile.redirectUris
      : [""],
  );
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const normalized = normalizeOauthRedirectUris(redirectUris);
  const changed =
    normalized.join("\n") !==
    normalizeOauthRedirectUris(
      application.authorizationProfile.redirectUris,
    ).join("\n");
  const valid = areValidOauthRedirectUris(redirectUris);

  useEffect(() => {
    setRedirectUris(
      application.authorizationProfile.redirectUris.length
        ? application.authorizationProfile.redirectUris
        : [""],
    );
    setSaved(false);
  }, [
    application.applicationId,
    application.revision,
    application.authorizationProfile.redirectUris,
  ]);

  async function saveOauthSettings() {
    setSaving(true);
    setSaved(false);
    setError(null);
    try {
      const updated = await updateDeveloperApplication(application, {
        authorizationProfile: {
          redirectUris: normalized,
          corsOrigins: application.authorizationProfile.corsOrigins,
        },
      });
      onApplicationChanged(updated);
      setSaved(true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      {saved ? (
        <Callout icon="tick-circle" intent="success">
          {i18n.t("developerConsole.oauth.saved")}
        </Callout>
      ) : null}
      {error ? (
        <Callout
          icon="error"
          intent="danger"
          title={i18n.t("developerConsole.oauth.saveFailed")}
        >
          {error}
        </Callout>
      ) : null}
      <Card className="developer-console-oauth__card" elevation={0}>
        <header>
          <h2>{i18n.t("developerConsole.oauth.credentials")}</h2>
          {operations.clients.length > 1 ? (
            <HTMLSelect
              onChange={(event) =>
                setSelectedClientId(event.currentTarget.value)
              }
              value={activeClient?.clientId}
            >
              {operations.clients.map((client) => (
                <option key={client.clientId} value={client.clientId}>
                  {client.displayName} · {client.clientType}
                </option>
              ))}
            </HTMLSelect>
          ) : (
            <Tag minimal>
              {activeClient?.clientType === "confidential"
                ? i18n.t("developerConsole.confidentialClient")
                : i18n.t("developerConsole.publicClientShort")}
            </Tag>
          )}
        </header>
        <FormGroup label={i18n.t("developerConsole.clientId")}>
          <InputGroup
            readOnly
            rightElement={
              <Button
                aria-label={i18n.t("developerConsole.copyClientId")}
                disabled={!activeClient}
                icon="clipboard"
                minimal
                onClick={() =>
                  activeClient && copyToClipboard(activeClient.clientId)
                }
              />
            }
            value={
              activeClient?.clientId ?? i18n.t("developerConsole.notAvailable")
            }
          />
        </FormGroup>
      </Card>
      {activeClient?.clientType !== "confidential" ? (
        <Card
          className="developer-console-oauth__card developer-console-oauth__grant"
          elevation={0}
        >
          <header>
            <div>
              <h2>{i18n.t("developerConsole.oauth.authorizationGrant")}</h2>
              <p>
                {i18n.t("developerConsole.oauth.authorizationGrantDescription")}
              </p>
            </div>
            <Tag intent="success">{i18n.t("developerConsole.enabled")}</Tag>
          </header>
          <p>{i18n.t("developerConsole.oauth.redirectDescription")}</p>
          <FormGroup label={i18n.t("developerConsole.oauth.redirectUrls")}>
            <div className="developer-console-oauth__redirects">
              {redirectUris.map((uri, index) => (
                <InputGroup
                  aria-label={i18n.t(
                    "developerConsole.oauth.redirectUrlNumber",
                    {
                      number: index + 1,
                    },
                  )}
                  key={index}
                  onChange={(event) =>
                    setRedirectUris((current) =>
                      current.map((value, candidate) =>
                        candidate === index ? event.currentTarget.value : value,
                      ),
                    )
                  }
                  placeholder="https://app.example.com/auth/callback"
                  rightElement={
                    <Button
                      aria-label={i18n.t(
                        "developerConsole.oauth.removeRedirect",
                      )}
                      disabled={redirectUris.length === 1 && !uri}
                      icon="cross"
                      minimal
                      onClick={() =>
                        setRedirectUris((current) =>
                          current.length === 1
                            ? [""]
                            : current.filter(
                                (_, candidate) => candidate !== index,
                              ),
                        )
                      }
                    />
                  }
                  value={uri}
                />
              ))}
              <Button
                icon="plus"
                minimal
                onClick={() => setRedirectUris((current) => [...current, ""])}
                text={i18n.t("developerConsole.oauth.addAnother")}
              />
            </div>
          </FormGroup>
          <footer>
            <Button
              disabled={!changed || saving}
              onClick={() =>
                setRedirectUris(
                  application.authorizationProfile.redirectUris.length
                    ? application.authorizationProfile.redirectUris
                    : [""],
                )
              }
              text={i18n.t("developerConsole.oauth.discardChanges")}
            />
            <Button
              disabled={!changed || !valid}
              intent="primary"
              loading={saving}
              onClick={() => void saveOauthSettings()}
              text={i18n.t("common.save")}
            />
          </footer>
        </Card>
      ) : (
        <Card
          className="developer-console-oauth__card developer-console-oauth__grant"
          elevation={0}
        >
          <header>
            <div>
              <h2>{i18n.t("developerConsole.permission.service")}</h2>
              <p>
                {i18n.t("developerConsole.permission.applicationDescription")}
              </p>
            </div>
            <Tag intent="success">{i18n.t("developerConsole.enabled")}</Tag>
          </header>
          <Callout icon="lock" intent="primary">
            {i18n.t("developerConsole.client.principalHelp")}
          </Callout>
        </Card>
      )}
    </>
  );
}

function OAuthRestrictionsAndAccess({
  application,
  onApplicationChanged,
}: {
  application: DeveloperApplicationRecord;
  onApplicationChanged: (application: DeveloperApplicationRecord) => void;
}) {
  const i18n = useI18n();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const restrictionMode = application.authorizationProfile.restrictionMode;
  const resourceCount =
    application.resourceSelection.objectTypeIds.length +
    application.resourceSelection.interfaceTypeIds.length +
    application.resourceSelection.linkTypeIds.length +
    application.resourceSelection.actionTypeIds.length +
    application.resourceSelection.logicFunctionIds.length;

  async function saveRestrictionMode(nextMode: "restricted" | "unrestricted") {
    setSaving(true);
    setSaved(false);
    setError(null);
    try {
      const updated = await updateDeveloperApplication(application, {
        authorizationProfile: { restrictionMode: nextMode },
      });
      onApplicationChanged(updated);
      setSaved(true);
      setDialogOpen(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      {saved ? (
        <Callout icon="tick-circle" intent="success">
          {i18n.t("developerConsole.oauth.saved")}
        </Callout>
      ) : null}
      {error ? (
        <Callout
          icon="error"
          intent="danger"
          title={i18n.t("developerConsole.oauth.saveFailed")}
        >
          {error}
        </Callout>
      ) : null}
      <Card className="developer-console-oauth__card" elevation={0}>
        <header>
          <h2>{i18n.t("developerConsole.oauth.applicationScope")}</h2>
        </header>
        <div className="developer-console-oauth__scope-options">
          <label
            className={
              restrictionMode === "restricted" ? "is-selected" : undefined
            }
          >
            <Radio
              checked={restrictionMode === "restricted"}
              disabled={saving || application.status === "archived"}
              label={i18n.t("developerConsole.scoped")}
              onChange={() => void saveRestrictionMode("restricted")}
            />
            <small>{i18n.t("developerConsole.oauth.scopedDescription")}</small>
          </label>
          <label
            className={
              restrictionMode === "unrestricted" ? "is-selected" : undefined
            }
          >
            <Radio
              checked={restrictionMode === "unrestricted"}
              disabled={saving || application.status === "archived"}
              label={i18n.t("developerConsole.oauth.unscoped")}
              onChange={() => setDialogOpen(true)}
            />
            <small>
              {i18n.t("developerConsole.oauth.unscopedDescription")}
            </small>
          </label>
        </div>
      </Card>
      <Card className="developer-console-oauth__card" elevation={0}>
        <header>
          <h2>{i18n.t("developerConsole.oauth.resourceAccessScope")}</h2>
          <Tag
            intent={restrictionMode === "unrestricted" ? "warning" : "none"}
            minimal
          >
            {restrictionMode === "unrestricted"
              ? i18n.t("developerConsole.oauth.noMaximum")
              : i18n.t("developerConsole.oauth.totalResources", {
                  count: resourceCount,
                })}
          </Tag>
        </header>
        <p>
          {i18n.t(
            restrictionMode === "unrestricted"
              ? "developerConsole.oauth.unrestrictedResourceAccessDescription"
              : "developerConsole.oauth.resourceAccessDescription",
          )}
        </p>
        {restrictionMode === "restricted" ? (
          <div className="developer-console-oauth__project-scope">
            <Icon icon="folder-close" />
            <strong>{i18n.t("developerConsole.project")}</strong>
            <Tag minimal>{resourceCount}</Tag>
          </div>
        ) : null}
      </Card>
      <Dialog
        icon="warning-sign"
        isOpen={dialogOpen}
        onClose={() => {
          if (!saving) setDialogOpen(false);
        }}
        title={i18n.t("developerConsole.oauth.enableUnrestrictedTitle")}
      >
        <DialogBody>
          <Callout
            intent="warning"
            title={i18n.t("developerConsole.oauth.trustedCodeOnly")}
          >
            {i18n.t("developerConsole.oauth.enableUnrestrictedDescription")}
          </Callout>
        </DialogBody>
        <DialogFooter
          actions={
            <>
              <Button
                disabled={saving}
                onClick={() => setDialogOpen(false)}
                text={i18n.t("common.cancel")}
              />
              <Button
                intent="warning"
                loading={saving}
                onClick={() => void saveRestrictionMode("unrestricted")}
                text={i18n.t("developerConsole.oauth.enableUnrestricted")}
              />
            </>
          }
        />
      </Dialog>
    </>
  );
}

export function normalizeOauthRedirectUris(values: string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}
export function areValidOauthRedirectUris(values: string[]): boolean {
  const normalized = normalizeOauthRedirectUris(values);
  return (
    normalized.length > 0 &&
    normalized.every((value) => hasValidRedirectUri([value]))
  );
}
