import type {
  DeveloperApplicationLongLivedTokenCredentialResponse,
  DeveloperApplicationLongLivedTokenSummary,
  DeveloperApplicationRecord,
  DeveloperApplicationSharingRole,
} from "#shared/developer-applications";
import {
  Button,
  Callout,
  Card,
  Dialog,
  DialogBody,
  DialogFooter,
  Divider,
  FormGroup,
  HTMLSelect,
  Icon,
  InputGroup,
  NonIdealState,
  Tag,
} from "@blueprintjs/core";
import { useEffect, useState } from "react";
import { useI18n } from "../../../../i18n/context";
import { copyToClipboard } from "../../DeveloperConsoleModel";
import {
  createDeveloperApplicationLongLivedToken,
  revokeDeveloperApplicationLongLivedToken,
  updateDeveloperApplication,
  type DeveloperApplicationOperations,
} from "../../developerConsoleClient";

type SharingSection = "application" | "hosting" | "oauth" | "tokens";

export function DeveloperApplicationSharingTokens({
  application,
  operations,
  projectName,
  onApplicationChanged,
  onRefresh,
}: {
  application: DeveloperApplicationRecord;
  operations: DeveloperApplicationOperations;
  projectName: string;
  onApplicationChanged: (application: DeveloperApplicationRecord) => void;
  onRefresh: () => void;
}) {
  const i18n = useI18n();
  const [section, setSection] = useState<SharingSection>("application");
  const isHosting = section === "hosting";

  return (
    <section
      className="developer-console-sharing"
      aria-labelledby="developer-console-sharing-title"
    >
      <aside>
        <h1 id="developer-console-sharing-title">
          {i18n.t("developerConsole.sharing.title")}
        </h1>
        <strong>{i18n.t("developerConsole.sharing.options")}</strong>
        <Button
          active={section === "application"}
          alignText="left"
          fill
          icon="edit"
          minimal
          onClick={() => setSection("application")}
          text={i18n.t("developerConsole.sharing.viewEdit")}
        />
        <Button
          active={isHosting}
          alignText="left"
          fill
          icon="log-in"
          minimal
          onClick={() => setSection("hosting")}
          text={i18n.t("developerConsole.sharing.loginHosted")}
        />
        <Button
          active={section === "oauth"}
          alignText="left"
          fill
          icon="shield"
          minimal
          onClick={() => setSection("oauth")}
          text={i18n.t("developerConsole.sharing.manageOauth")}
        />
        <Divider />
        <strong>{i18n.t("developerConsole.sharing.tokens")}</strong>
        <Button
          active={section === "tokens"}
          alignText="left"
          fill
          icon="key"
          minimal
          onClick={() => setSection("tokens")}
          text={i18n.t("developerConsole.sharing.manageTokens")}
        />
      </aside>
      {section === "tokens" ? (
        <LongLivedTokensPanel
          application={application}
          operations={operations}
          onRefresh={onRefresh}
        />
      ) : null}
      {section === "application" ? (
        <SharingAccessPanel
          application={application}
          onApplicationChanged={onApplicationChanged}
          onRefresh={onRefresh}
        />
      ) : null}
      {section === "oauth" ? (
        <SharingAccessPanel
          application={application}
          mode="oauth"
          onApplicationChanged={onApplicationChanged}
          onRefresh={onRefresh}
        />
      ) : null}
      {section === "hosting" ? (
        <div className="developer-console-sharing__content">
          <h2>
            <Icon icon="log-in" />
            {i18n.t("developerConsole.sharing.loginHosted")}
          </h2>
          <NonIdealState
            icon="folder-close"
            description={i18n.t(
              "developerConsole.sharing.hostedProjectManagedDescription",
              { project: projectName },
            )}
          />
        </div>
      ) : null}
    </section>
  );
}

function SharingAccessPanel({
  application,
  mode = "application",
  onApplicationChanged,
  onRefresh,
}: {
  application: DeveloperApplicationRecord;
  mode?: "application" | "oauth";
  onApplicationChanged: (application: DeveloperApplicationRecord) => void;
  onRefresh: () => void;
}) {
  const i18n = useI18n();
  const [organizationIds, setOrganizationIds] = useState(() => [
    ...(application.authorizationProfile.sharedOrganizationIds ?? []),
  ]);
  const [principalIds, setPrincipalIds] = useState(() => [
    ...(application.authorizationProfile.sharedPrincipalIds ?? []),
  ]);
  const [principalRoles, setPrincipalRoles] = useState(() =>
    effectiveRoles(application),
  );
  const [organizationInput, setOrganizationInput] = useState("");
  const [principalInput, setPrincipalInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const readOnly = application.status === "archived";
  const changed =
    !sameIds(
      organizationIds,
      application.authorizationProfile.sharedOrganizationIds ?? [],
    ) ||
    (mode === "application" &&
      (!sameIds(
        principalIds,
        application.authorizationProfile.sharedPrincipalIds ?? [],
      ) ||
        !sameRoles(
          principalRoles,
          application.authorizationProfile.sharedPrincipalRoles ?? {},
        )));

  useEffect(() => {
    setOrganizationIds([
      ...(application.authorizationProfile.sharedOrganizationIds ?? []),
    ]);
    setPrincipalIds([
      ...(application.authorizationProfile.sharedPrincipalIds ?? []),
    ]);
    setPrincipalRoles(effectiveRoles(application));
    setSaved(false);
  }, [
    application.applicationId,
    application.revision,
    application.authorizationProfile.sharedOrganizationIds,
    application.authorizationProfile.sharedPrincipalIds,
    application.authorizationProfile.sharedPrincipalRoles,
  ]);

  function addPrincipal() {
    const id = principalInput.trim();
    if (!id || principalIds.includes(id)) return;
    setPrincipalIds((current) => [...current, id]);
    setPrincipalRoles((current) => ({ ...current, [id]: "viewer" }));
    setPrincipalInput("");
  }

  function removePrincipal(id: string) {
    setPrincipalIds((current) =>
      current.filter((candidate) => candidate !== id),
    );
    setPrincipalRoles((current) =>
      Object.fromEntries(
        Object.entries(current).filter(([candidate]) => candidate !== id),
      ),
    );
  }

  async function save() {
    setBusy(true);
    setSaved(false);
    setError(null);
    try {
      const updated = await updateDeveloperApplication(application, {
        authorizationProfile: {
          sharedOrganizationIds: organizationIds,
          ...(mode === "application"
            ? {
                sharedPrincipalIds: principalIds,
                sharedPrincipalRoles: principalRoles,
              }
            : {}),
        },
      });
      onApplicationChanged(updated);
      setSaved(true);
      onRefresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="developer-console-sharing__access">
      <h2>
        <Icon icon={mode === "application" ? "edit" : "shield"} />
        {i18n.t(
          mode === "application"
            ? "developerConsole.sharing.viewEdit"
            : "developerConsole.sharing.manageOauth",
        )}
      </h2>
      {saved ? (
        <Callout icon="tick-circle" intent="success">
          {i18n.t("developerConsole.sharing.saved")}
        </Callout>
      ) : null}
      {error ? (
        <Callout
          icon="error"
          intent="danger"
          title={i18n.t("developerConsole.sharing.saveFailed")}
        >
          {error}
        </Callout>
      ) : null}
      {mode === "application" ? (
        <Card elevation={0}>
          <header>
            <div>
              <h3>
                {i18n.t("developerConsole.sharing.shareApplicationUsersGroups")}
              </h3>
              <p>{i18n.t("developerConsole.sharing.usersGroupsDescription")}</p>
            </div>
            <Tag minimal>{principalIds.length}</Tag>
          </header>
          <Divider />
          <AccessEntryList
            ids={principalIds}
            kind="principal"
            readOnly={readOnly}
            roles={principalRoles}
            onRemove={removePrincipal}
            onRoleChange={(id, role) =>
              setPrincipalRoles((current) => ({ ...current, [id]: role }))
            }
          />
          <FormGroup label={i18n.t("developerConsole.sharing.addUsersGroups")}>
            <InputGroup
              disabled={readOnly}
              leftIcon="search"
              onChange={(event) => setPrincipalInput(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  addPrincipal();
                }
              }}
              placeholder={i18n.t("developerConsole.sharing.searchUsersGroups")}
              rightElement={
                <Button
                  disabled={!principalInput.trim()}
                  icon="plus"
                  minimal
                  onClick={addPrincipal}
                />
              }
              value={principalInput}
            />
          </FormGroup>
        </Card>
      ) : null}
      <Card elevation={0}>
        <header>
          <div>
            <h3>
              {i18n.t(
                mode === "application"
                  ? "developerConsole.sharing.shareApplicationOrganizations"
                  : "developerConsole.sharing.shareOrganizations",
              )}
            </h3>
            <p>
              {i18n.t(
                mode === "application"
                  ? "developerConsole.sharing.applicationOrganizationsDescription"
                  : "developerConsole.sharing.shareOrganizationsDescription",
              )}
            </p>
          </div>
          <Tag minimal>{organizationIds.length}</Tag>
        </header>
        <Divider />
        <AccessEntryList
          ids={organizationIds}
          kind="organization"
          readOnly={readOnly}
          roles={{}}
          onRemove={(id) =>
            setOrganizationIds((current) =>
              current.filter((candidate) => candidate !== id),
            )
          }
          onRoleChange={() => undefined}
        />
        <FormGroup label={i18n.t("developerConsole.sharing.addOrganization")}>
          <InputGroup
            disabled={readOnly}
            leftIcon="search"
            onChange={(event) =>
              setOrganizationInput(event.currentTarget.value)
            }
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                setOrganizationIds(addId(organizationIds, organizationInput));
                setOrganizationInput("");
              }
            }}
            placeholder={i18n.t("developerConsole.sharing.searchOrganizations")}
            rightElement={
              <Button
                disabled={!organizationInput.trim()}
                icon="plus"
                minimal
                onClick={() => {
                  setOrganizationIds(addId(organizationIds, organizationInput));
                  setOrganizationInput("");
                }}
              />
            }
            value={organizationInput}
          />
        </FormGroup>
      </Card>
      <div className="developer-console-sharing__save">
        <Button
          disabled={!changed || readOnly}
          intent="primary"
          loading={busy}
          onClick={() => void save()}
          text={i18n.t("common.save")}
        />
      </div>
    </div>
  );
}

function AccessEntryList({
  ids,
  kind,
  readOnly,
  roles,
  onRemove,
  onRoleChange,
}: {
  ids: string[];
  kind: "organization" | "principal";
  readOnly: boolean;
  roles: Record<string, DeveloperApplicationSharingRole>;
  onRemove: (id: string) => void;
  onRoleChange: (id: string, role: DeveloperApplicationSharingRole) => void;
}) {
  const i18n = useI18n();
  if (!ids.length)
    return (
      <p className="developer-console-sharing__empty">
        {i18n.t(
          kind === "organization"
            ? "developerConsole.sharing.noOrganizations"
            : "developerConsole.sharing.noUsersGroups",
        )}
      </p>
    );
  return (
    <div className="developer-console-sharing__entries">
      {ids.map((id) => (
        <div key={id}>
          <span className="developer-console-sharing__identity-icon">
            <Icon icon={kind === "organization" ? "office" : "people"} />
          </span>
          <span>
            <strong>{id}</strong>
            <small>
              {i18n.t(
                kind === "organization"
                  ? "developerConsole.sharing.organization"
                  : "developerConsole.sharing.userOrGroup",
              )}
            </small>
          </span>
          {kind === "principal" ? (
            <HTMLSelect
              disabled={readOnly}
              value={roles[id] ?? "editor"}
              onChange={(event) =>
                onRoleChange(
                  id,
                  event.currentTarget.value as DeveloperApplicationSharingRole,
                )
              }
            >
              <option value="owner">
                {i18n.t("developerConsole.sharing.owner")}
              </option>
              <option value="editor">
                {i18n.t("developerConsole.sharing.editor")}
              </option>
              <option value="viewer">
                {i18n.t("developerConsole.sharing.viewer")}
              </option>
            </HTMLSelect>
          ) : null}
          <Button
            aria-label={i18n.t("developerConsole.sharing.removeAccess", { id })}
            disabled={readOnly}
            icon="cross"
            minimal
            onClick={() => onRemove(id)}
          />
        </div>
      ))}
    </div>
  );
}

function LongLivedTokensPanel({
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
  const [expiresInDays, setExpiresInDays] = useState(90);
  const [credential, setCredential] =
    useState<DeveloperApplicationLongLivedTokenCredentialResponse | null>(null);
  const [revokeCandidate, setRevokeCandidate] =
    useState<DeveloperApplicationLongLivedTokenSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const readOnly = application.status !== "active";

  async function createToken() {
    setBusy(true);
    setError(null);
    try {
      const created = await createDeveloperApplicationLongLivedToken(
        application,
        { displayName: displayName.trim(), expiresInDays },
      );
      setCredential(created);
      setCreateOpen(false);
      onRefresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy(false);
    }
  }
  async function revokeToken() {
    if (!revokeCandidate) return;
    setBusy(true);
    setError(null);
    try {
      await revokeDeveloperApplicationLongLivedToken(
        application,
        revokeCandidate.tokenId,
      );
      setRevokeCandidate(null);
      onRefresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="developer-console-sharing__oauth">
      <h2>
        <Icon icon="key" />
        {i18n.t("developerConsole.sharing.manageTokens")}
      </h2>
      {error ? (
        <Callout
          icon="error"
          intent="danger"
          title={i18n.t("developerConsole.sharing.tokenFailed")}
        >
          {error}
        </Callout>
      ) : null}
      <Card elevation={0}>
        <div className="developer-console-sharing__token-header">
          <p>{i18n.t("developerConsole.sharing.longLivedDescription")}</p>
          <Button
            disabled={readOnly || !application.latestReadySdkVersion}
            icon="plus"
            intent="primary"
            onClick={() => {
              setDisplayName("");
              setError(null);
              setCreateOpen(true);
            }}
            text={i18n.t("developerConsole.sharing.generateToken")}
          />
        </div>
        {operations.longLivedTokens.length ? (
          <div className="developer-console-sharing__token-list">
            {operations.longLivedTokens.map((token) => (
              <article key={token.tokenId}>
                <span>
                  <strong>{token.displayName}</strong>
                  <code>{token.tokenId}</code>
                </span>
                <span>
                  <Tag
                    intent={token.status === "active" ? "success" : "danger"}
                  >
                    {token.status}
                  </Tag>
                  <small>{token.semver}</small>
                </span>
                <span>
                  <small>
                    {i18n.t("developerConsole.sharing.tokenExpiry", {
                      expiresAt: new Intl.DateTimeFormat(i18n.locale, {
                        dateStyle: "medium",
                        timeStyle: "short",
                      }).format(new Date(token.expiresAt)),
                    })}
                  </small>
                </span>
                <Button
                  disabled={readOnly || token.status !== "active"}
                  icon="disable"
                  intent="danger"
                  minimal
                  onClick={() => setRevokeCandidate(token)}
                  text={i18n.t("developerConsole.client.revoke")}
                />
              </article>
            ))}
          </div>
        ) : (
          <NonIdealState
            icon="key"
            title={i18n.t("developerConsole.sharing.noTokens")}
            description={i18n.t(
              "developerConsole.sharing.longLivedDescription",
            )}
          />
        )}
      </Card>
      <Dialog
        isOpen={createOpen}
        onClose={() => !busy && setCreateOpen(false)}
        title={i18n.t("developerConsole.sharing.generateToken")}
      >
        <DialogBody>
          <FormGroup label={i18n.t("developerConsole.sharing.tokenName")}>
            <InputGroup
              autoFocus
              value={displayName}
              onChange={(event) => setDisplayName(event.currentTarget.value)}
            />
          </FormGroup>
          <FormGroup label={i18n.t("developerConsole.sharing.tokenLifetime")}>
            <HTMLSelect
              fill
              value={expiresInDays}
              onChange={(event) =>
                setExpiresInDays(Number(event.currentTarget.value))
              }
            >
              <option value={30}>30</option>
              <option value={90}>90</option>
              <option value={180}>180</option>
              <option value={365}>365</option>
            </HTMLSelect>
          </FormGroup>
        </DialogBody>
        <DialogFooter
          actions={
            <>
              <Button
                disabled={busy}
                onClick={() => setCreateOpen(false)}
                text={i18n.t("common.cancel")}
              />
              <Button
                disabled={!displayName.trim()}
                intent="primary"
                loading={busy}
                onClick={() => void createToken()}
                text={i18n.t("developerConsole.sharing.generateToken")}
              />
            </>
          }
        />
      </Dialog>
      <Dialog
        isOpen={Boolean(credential)}
        onClose={() => setCredential(null)}
        title={i18n.t("developerConsole.sharing.tokenReady")}
      >
        <DialogBody>
          <Callout
            icon="warning-sign"
            intent="warning"
            title={i18n.t("developerConsole.sharing.copyTokenNow")}
          >
            {i18n.t("developerConsole.sharing.copyTokenNowDescription")}
          </Callout>
          <FormGroup label={i18n.t("developerConsole.sharing.scopedToken")}>
            <InputGroup
              readOnly
              type="password"
              value={credential?.applicationToken ?? ""}
            />
          </FormGroup>
        </DialogBody>
        <DialogFooter
          actions={
            <>
              <Button
                onClick={() => setCredential(null)}
                text={i18n.t("common.close")}
              />
              <Button
                icon="clipboard"
                intent="primary"
                onClick={() =>
                  credential &&
                  void copyToClipboard(credential.applicationToken)
                }
                text={i18n.t("developerConsole.sharing.copyToken")}
              />
            </>
          }
        />
      </Dialog>
      <Dialog
        isOpen={Boolean(revokeCandidate)}
        onClose={() => !busy && setRevokeCandidate(null)}
        title={i18n.t("developerConsole.sharing.revokeToken")}
      >
        <DialogBody>
          <Callout icon="warning-sign" intent="danger">
            {revokeCandidate?.displayName}
          </Callout>
        </DialogBody>
        <DialogFooter
          actions={
            <>
              <Button
                disabled={busy}
                onClick={() => setRevokeCandidate(null)}
                text={i18n.t("common.cancel")}
              />
              <Button
                intent="danger"
                loading={busy}
                onClick={() => void revokeToken()}
                text={i18n.t("developerConsole.client.revoke")}
              />
            </>
          }
        />
      </Dialog>
    </div>
  );
}

function addId(ids: string[], value: string): string[] {
  const normalized = value.trim();
  return normalized && !ids.includes(normalized) ? [...ids, normalized] : ids;
}
function sameIds(left: string[], right: string[]): boolean {
  return (
    left.length === right.length &&
    [...left].sort().every((id, index) => id === [...right].sort()[index])
  );
}
function sameRoles(
  left: Record<string, DeveloperApplicationSharingRole>,
  right: Record<string, DeveloperApplicationSharingRole>,
): boolean {
  const keys = [...new Set([...Object.keys(left), ...Object.keys(right)])];
  return keys.every((key) => left[key] === right[key]);
}
function effectiveRoles(
  application: DeveloperApplicationRecord,
): Record<string, DeveloperApplicationSharingRole> {
  return Object.fromEntries(
    (application.authorizationProfile.sharedPrincipalIds ?? []).map(
      (principalId) => [
        principalId,
        application.authorizationProfile.sharedPrincipalRoles?.[principalId] ??
          (principalId === application.createdBy ? "owner" : "editor"),
      ],
    ),
  );
}
