import type {
  DeveloperApplicationAuthorizationClientCredentialResponse,
  DeveloperApplicationAuthorizationClientRecord,
  DeveloperApplicationRecord,
} from "#shared/developer-applications";
import {
  Button,
  ButtonGroup,
  Callout,
  Card,
  Dialog,
  DialogBody,
  DialogFooter,
  FormGroup,
  HTMLSelect,
  Icon,
  InputGroup,
  NonIdealState,
  Tag,
  TextArea,
} from "@blueprintjs/core";
import { useState } from "react";
import { useI18n } from "../../../../i18n/context";
import {
  createDeveloperApplicationAuthorizationClient,
  revokeDeveloperApplicationAuthorizationClient,
  rotateDeveloperApplicationAuthorizationClient,
  type DeveloperApplicationOperations,
} from "../../developerConsoleClient";
import { formatDate, splitAllowlist } from "./model";

export function DeveloperApplicationClientsPanel({
  application,
  operations,
  onRefresh,
}: {
  application: DeveloperApplicationRecord;
  operations: DeveloperApplicationOperations;
  onRefresh: () => void;
}) {
  const i18n = useI18n();
  const [createOpen, setCreateOpen] = useState(false);
  const [displayName, setDisplayName] = useState("");
  const [principalId, setPrincipalId] = useState("");
  const [authorizationMode, setAuthorizationMode] = useState(
    application.authorizationProfile.mode,
  );
  const [redirectUris, setRedirectUris] = useState(() =>
    application.authorizationProfile.redirectUris.join("\n"),
  );
  const [corsOrigins, setCorsOrigins] = useState(() =>
    application.authorizationProfile.corsOrigins.join("\n"),
  );
  const [credential, setCredential] =
    useState<DeveloperApplicationAuthorizationClientCredentialResponse | null>(
      null,
    );
  const [revokeCandidate, setRevokeCandidate] =
    useState<DeveloperApplicationAuthorizationClientRecord | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [busyClientId, setBusyClientId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const readOnly = application.status === "archived";
  const availableModes = application.authorizationProfile.modes ?? [
    application.authorizationProfile.mode,
  ];
  const confidential = authorizationMode === "service_principal";

  function openCreateDialog() {
    setDisplayName("");
    setPrincipalId("");
    setAuthorizationMode(availableModes[0]!);
    setRedirectUris(application.authorizationProfile.redirectUris.join("\n"));
    setCorsOrigins(application.authorizationProfile.corsOrigins.join("\n"));
    setError(null);
    setCreateOpen(true);
  }

  async function createClient() {
    setSubmitting(true);
    setError(null);
    try {
      const result = await createDeveloperApplicationAuthorizationClient(
        application,
        {
          displayName: displayName.trim(),
          authorizationMode,
          ...(confidential ? { principalId: principalId.trim() } : {}),
          redirectUris: splitAllowlist(redirectUris),
          corsOrigins: splitAllowlist(corsOrigins),
        },
      );
      setCredential(result);
      setCreateOpen(false);
      onRefresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setSubmitting(false);
    }
  }

  async function rotateClient(
    client: DeveloperApplicationAuthorizationClientRecord,
  ) {
    setBusyClientId(client.clientId);
    setError(null);
    try {
      setCredential(
        await rotateDeveloperApplicationAuthorizationClient(
          application,
          client.clientId,
        ),
      );
      onRefresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusyClientId(null);
    }
  }

  async function revokeClient() {
    if (!revokeCandidate) return;
    setBusyClientId(revokeCandidate.clientId);
    setError(null);
    try {
      await revokeDeveloperApplicationAuthorizationClient(
        application,
        revokeCandidate.clientId,
      );
      setRevokeCandidate(null);
      onRefresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusyClientId(null);
    }
  }

  async function copyCredential() {
    if (!credential) return;
    const value = credential.clientSecret ?? credential.client.clientId;
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  }

  return (
    <section className="developer-console-client-manager">
      {readOnly ? (
        <Callout
          icon="lock"
          intent="warning"
          title={i18n.t("developerConsole.readOnlyArchived")}
        >
          {i18n.t("developerConsole.readOnlyArchivedDescription")}
        </Callout>
      ) : null}
      {error ? (
        <Callout
          icon="error"
          intent="danger"
          title={i18n.t("developerConsole.client.operationFailed")}
        >
          {error}
        </Callout>
      ) : null}

      <Card className="developer-console-client-manager__toolbar">
        <div>
          <span className="developer-console__eyebrow">
            {i18n.t("developerConsole.eyebrow.authorizationBoundary")}
          </span>
          <h2>{i18n.t("developerConsole.client.manage")}</h2>
          <p>{i18n.t("developerConsole.client.manageDescription")}</p>
        </div>
        <span>
          <Tag icon="key" minimal>
            {i18n.t("developerConsole.client.activeCount", {
              count: operations.clients.filter(
                (client) => client.status === "active",
              ).length,
            })}
          </Tag>
          <Button
            disabled={readOnly}
            icon="plus"
            intent="primary"
            onClick={openCreateDialog}
            text={i18n.t("developerConsole.client.create")}
          />
        </span>
      </Card>

      {operations.clients.length ? (
        <div className="developer-console-client-manager__list">
          <header>
            <span>{i18n.t("developerConsole.client")}</span>
            <span>{i18n.t("developerConsole.clientType")}</span>
            <span>{i18n.t("developerConsole.client.identity")}</span>
            <span>{i18n.t("developerConsole.status")}</span>
            <span>{i18n.t("developerConsole.client.actions")}</span>
          </header>
          {operations.clients.map((client) => (
            <article key={client.clientId}>
              <span>
                <strong>{client.displayName}</strong>
                <code>{client.clientId}</code>
              </span>
              <span>
                <Tag
                  minimal
                  icon={
                    client.clientType === "confidential" ? "lock" : "people"
                  }
                >
                  {client.clientType}
                </Tag>
                <small>{client.authorizationMode}</small>
              </span>
              <span>
                <strong>
                  {client.principalId ||
                    i18n.t("developerConsole.client.currentUser")}
                </strong>
                <small>
                  {i18n.t("developerConsole.client.credentialVersion", {
                    version: client.credentialVersion,
                  })}
                </small>
              </span>
              <span>
                <Tag intent={client.status === "active" ? "success" : "danger"}>
                  {client.status}
                </Tag>
                <small>{formatDate(client.updatedAt, i18n.locale)}</small>
              </span>
              <ButtonGroup minimal>
                {client.clientType === "confidential" ? (
                  <Button
                    disabled={readOnly || client.status !== "active"}
                    icon="refresh"
                    loading={busyClientId === client.clientId}
                    onClick={() => void rotateClient(client)}
                    small
                    text={i18n.t("developerConsole.client.rotate")}
                  />
                ) : null}
                <Button
                  disabled={readOnly || client.status !== "active"}
                  icon="disable"
                  intent="danger"
                  onClick={() => setRevokeCandidate(client)}
                  small
                  text={i18n.t("developerConsole.client.revoke")}
                />
              </ButtonGroup>
            </article>
          ))}
        </div>
      ) : (
        <NonIdealState
          action={
            !readOnly ? (
              <Button
                icon="plus"
                intent="primary"
                onClick={openCreateDialog}
                text={i18n.t("developerConsole.client.create")}
              />
            ) : undefined
          }
          icon="key"
          title={i18n.t("developerConsole.noOauthClients")}
          description={i18n.t("developerConsole.noClientsDescription")}
        />
      )}

      <Dialog
        className="developer-console-client-dialog"
        isOpen={createOpen}
        onClose={() => !submitting && setCreateOpen(false)}
        title={i18n.t("developerConsole.client.create")}
      >
        <DialogBody>
          {error ? (
            <Callout icon="error" intent="danger">
              {error}
            </Callout>
          ) : null}
          <FormGroup
            label={i18n.t("developerConsole.client.name")}
            labelFor="developer-console-client-name"
          >
            <InputGroup
              id="developer-console-client-name"
              autoFocus
              placeholder={i18n.t("developerConsole.client.namePlaceholder")}
              value={displayName}
              onChange={(event) => setDisplayName(event.currentTarget.value)}
            />
          </FormGroup>
          {availableModes.length > 1 ? (
            <FormGroup
              label={i18n.t("developerConsole.authorizationGrantTypes")}
            >
              <HTMLSelect
                fill
                onChange={(event) =>
                  setAuthorizationMode(
                    event.currentTarget.value as typeof authorizationMode,
                  )
                }
                value={authorizationMode}
              >
                <option value="user_delegated">
                  {i18n.t("developerConsole.authorizationCodeGrant")}
                </option>
                <option value="service_principal">
                  {i18n.t("developerConsole.permission.service")}
                </option>
              </HTMLSelect>
            </FormGroup>
          ) : null}
          {confidential ? (
            <FormGroup
              helperText={i18n.t("developerConsole.client.principalHelp")}
              label={i18n.t("developerConsole.client.principalId")}
              labelFor="developer-console-client-principal"
            >
              <InputGroup
                id="developer-console-client-principal"
                leftIcon="id-number"
                placeholder="service-account-user-id"
                value={principalId}
                onChange={(event) => setPrincipalId(event.currentTarget.value)}
              />
            </FormGroup>
          ) : (
            <Callout
              icon="people"
              intent="primary"
              title={i18n.t("developerConsole.client.publicClient")}
            >
              {i18n.t("developerConsole.client.publicClientDescription")}
            </Callout>
          )}
          <FormGroup
            helperText={i18n.t("developerConsole.client.allowlistHelp")}
            label={i18n.t("developerConsole.client.redirectUris")}
            labelFor="developer-console-client-redirects"
          >
            <TextArea
              id="developer-console-client-redirects"
              fill
              rows={3}
              value={redirectUris}
              onChange={(event) => setRedirectUris(event.currentTarget.value)}
            />
          </FormGroup>
          <FormGroup
            helperText={i18n.t("developerConsole.client.allowlistHelp")}
            label={i18n.t("developerConsole.client.corsOrigins")}
            labelFor="developer-console-client-cors"
          >
            <TextArea
              id="developer-console-client-cors"
              fill
              rows={3}
              value={corsOrigins}
              onChange={(event) => setCorsOrigins(event.currentTarget.value)}
            />
          </FormGroup>
        </DialogBody>
        <DialogFooter
          actions={
            <>
              <Button
                disabled={submitting}
                onClick={() => setCreateOpen(false)}
                text={i18n.t("common.cancel")}
              />
              <Button
                disabled={
                  !displayName.trim() || (confidential && !principalId.trim())
                }
                intent="primary"
                loading={submitting}
                onClick={() => void createClient()}
                text={i18n.t("developerConsole.client.create")}
              />
            </>
          }
        />
      </Dialog>

      <Dialog
        className="developer-console-client-dialog"
        isOpen={Boolean(credential)}
        onClose={() => {
          setCredential(null);
          setCopied(false);
        }}
        title={i18n.t("developerConsole.client.credentialReady")}
      >
        <DialogBody>
          <Callout
            icon={credential?.clientSecret ? "warning-sign" : "tick-circle"}
            intent={credential?.clientSecret ? "warning" : "success"}
            title={
              credential?.clientSecret
                ? i18n.t("developerConsole.client.secretOnce")
                : i18n.t("developerConsole.client.publicReady")
            }
          >
            {credential?.clientSecret
              ? i18n.t("developerConsole.client.secretOnceDescription")
              : i18n.t("developerConsole.client.publicReadyDescription")}
          </Callout>
          <FormGroup label={i18n.t("developerConsole.client.clientId")}>
            <InputGroup readOnly value={credential?.client.clientId ?? ""} />
          </FormGroup>
          {credential?.clientSecret ? (
            <FormGroup label={i18n.t("developerConsole.client.clientSecret")}>
              <InputGroup
                readOnly
                type="password"
                value={credential.clientSecret}
              />
            </FormGroup>
          ) : null}
        </DialogBody>
        <DialogFooter
          actions={
            <>
              <Button
                icon="clipboard"
                intent="primary"
                onClick={() => void copyCredential()}
                text={
                  copied
                    ? i18n.t("developerConsole.client.copied")
                    : i18n.t("developerConsole.client.copyCredential")
                }
              />
              <Button
                onClick={() => {
                  setCredential(null);
                  setCopied(false);
                }}
                text={i18n.t("common.close")}
              />
            </>
          }
        />
      </Dialog>

      <Dialog
        className="developer-console-client-dialog"
        isOpen={Boolean(revokeCandidate)}
        onClose={() => !busyClientId && setRevokeCandidate(null)}
        title={i18n.t("developerConsole.client.revokeTitle")}
      >
        <DialogBody>
          <Callout
            icon="warning-sign"
            intent="danger"
            title={revokeCandidate?.displayName}
          >
            {i18n.t("developerConsole.client.revokeDescription")}
          </Callout>
        </DialogBody>
        <DialogFooter
          actions={
            <>
              <Button
                disabled={Boolean(busyClientId)}
                onClick={() => setRevokeCandidate(null)}
                text={i18n.t("common.cancel")}
              />
              <Button
                icon="disable"
                intent="danger"
                loading={Boolean(busyClientId)}
                onClick={() => void revokeClient()}
                text={i18n.t("developerConsole.client.revoke")}
              />
            </>
          }
        />
      </Dialog>
    </section>
  );
}
