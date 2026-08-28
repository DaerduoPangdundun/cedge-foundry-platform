import type { DeveloperApplicationRecord } from "#shared/developer-applications";
import {
  AnchorButton,
  Button,
  Callout,
  Card,
  FileInput,
  FormGroup,
  HTMLSelect,
  HTMLTable,
  Icon,
  InputGroup,
  NonIdealState,
  Tab,
  Tabs,
  Tag,
  TextArea,
} from "@blueprintjs/core";
import { useEffect, useState } from "react";
import { useI18n } from "../../../../i18n/context";
import "../../../../styles/vendor/blueprint-file-input.scss";
import {
  approveDeveloperApplicationHostingDomain,
  createDeveloperApplicationBinding,
  deployDeveloperApplicationHostingAsset,
  developerApplicationHostingPreviewUrl,
  removeDeveloperApplicationBinding,
  updateDeveloperApplication,
  uploadDeveloperApplicationHostingAsset,
  type DeveloperApplicationOperations,
} from "../../developerConsoleClient";
import { isWebsiteSubdomainValid } from "../DeveloperApplicationDeployment";

export interface DeveloperApplicationHostingPanelProps {
  application: DeveloperApplicationRecord;
  operations: DeveloperApplicationOperations;
  onApplicationChanged: (application: DeveloperApplicationRecord) => void;
  onRefresh: () => void;
}

type HostingTab = "general" | "advanced";

export function DeveloperApplicationWebsiteHosting(
  props: DeveloperApplicationHostingPanelProps,
) {
  const i18n = useI18n();
  const [tab, setTab] = useState<HostingTab>("general");

  if (props.application.applicationType === "backend_service") {
    return (
      <section
        className="developer-console-hosting"
        aria-labelledby="developer-console-hosting-title"
      >
        <h1 id="developer-console-hosting-title">
          {i18n.t("developerConsole.hosting.title")}
        </h1>
        <Callout
          icon="info-sign"
          intent="primary"
          title={i18n.t("developerConsole.hosting.clientOnlyTitle")}
        >
          {i18n.t("developerConsole.hosting.clientOnlyDescription")}
        </Callout>
      </section>
    );
  }

  return (
    <section
      className="developer-console-hosting"
      aria-labelledby="developer-console-hosting-title"
    >
      <header className="developer-console-hosting__header">
        <div>
          <h1 id="developer-console-hosting-title">
            {i18n.t("developerConsole.hosting.title")}
          </h1>
          <p>{i18n.t("developerConsole.hosting.staticDescription")}</p>
        </div>
      </header>
      <Tabs
        id={`developer-application-hosting-${props.application.applicationId}`}
        onChange={(next) => setTab(next as HostingTab)}
        selectedTabId={tab}
      >
        <Tab
          id="general"
          title={i18n.t("developerConsole.hosting.generalTab")}
        />
        <Tab
          id="advanced"
          title={i18n.t("developerConsole.hosting.advancedTab")}
        />
      </Tabs>
      <div className="developer-console-hosting__panel">
        {tab === "general" ? (
          <>
            <DeveloperApplicationHostingDomainPanel {...props} />
            <DeveloperApplicationHostingAssetsPanel {...props} />
          </>
        ) : null}
        {tab === "advanced" ? (
          <DeveloperApplicationHostingAdvancedPanel {...props} />
        ) : null}
      </div>
    </section>
  );
}

type DomainType = "enrollment_subdomain" | "custom_domain";

function DeveloperApplicationHostingDomainPanel({
  application,
  operations,
  onApplicationChanged,
  onRefresh,
}: DeveloperApplicationHostingPanelProps) {
  const i18n = useI18n();
  const [domainType, setDomainType] = useState<DomainType>(
    application.hosting?.domainType ?? "enrollment_subdomain",
  );
  const [domain, setDomain] = useState(
    application.hosting?.customDomain ?? application.hosting?.subdomain ?? "",
  );
  const [bindingId, setBindingId] = useState(
    application.hosting?.bindingId ?? "",
  );
  const [resourceId, setResourceId] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hostedBindings = operations.bindings.filter(
    (binding) =>
      binding.kind === "hosted_application" && binding.status === "active",
  );
  const validDomain =
    domainType === "custom_domain"
      ? isCustomDomainValid(domain)
      : isWebsiteSubdomainValid(domain);

  useEffect(() => {
    setDomainType(application.hosting?.domainType ?? "enrollment_subdomain");
    setDomain(
      application.hosting?.customDomain ?? application.hosting?.subdomain ?? "",
    );
    setBindingId(application.hosting?.bindingId ?? "");
  }, [application.hosting, operations.bindings]);

  async function run(action: () => Promise<void>) {
    setSaving(true);
    setError(null);
    try {
      await action();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setSaving(false);
    }
  }

  function requestDomain() {
    void run(async () => {
      const normalized = domain.trim().toLowerCase();
      const updated = await updateDeveloperApplication(application, {
        hosting:
          domainType === "custom_domain"
            ? { customDomain: normalized, ...(bindingId ? { bindingId } : {}) }
            : { subdomain: normalized, ...(bindingId ? { bindingId } : {}) },
      });
      onApplicationChanged(updated);
      onRefresh();
    });
  }

  function approveDomain() {
    void run(async () => {
      const updated =
        await approveDeveloperApplicationHostingDomain(application);
      onApplicationChanged(updated);
      onRefresh();
    });
  }

  function unpublishDomain() {
    void run(async () => {
      const updated = await updateDeveloperApplication(application, {
        hosting: null,
      });
      onApplicationChanged(updated);
      onRefresh();
    });
  }

  function bindHostedApplication() {
    void run(async () => {
      const binding = await createDeveloperApplicationBinding(application, {
        kind: "hosted_application",
        targetResourceId: resourceId.trim(),
      });
      setBindingId(binding.bindingId);
      setResourceId("");
      onRefresh();
    });
  }

  function removeBinding(candidateBindingId: string) {
    void run(async () => {
      await removeDeveloperApplicationBinding(application, candidateBindingId);
      if (bindingId === candidateBindingId) setBindingId("");
      onRefresh();
    });
  }

  return (
    <div className="developer-console-hosting__domain-layout">
      <Card className="developer-console-hosting__section" elevation={0}>
        <header>
          <div>
            <h2>{i18n.t("developerConsole.hosting.domainTitle")}</h2>
            <p>{i18n.t("developerConsole.hosting.domainDescription")}</p>
          </div>
          {application.hosting ? (
            <HostingStatus status={application.hosting.status} />
          ) : null}
        </header>
        {error ? (
          <Callout icon="error" intent="danger">
            {error}
          </Callout>
        ) : null}
        <label className="developer-console-hosting__field">
          <span>{i18n.t("developerConsole.hosting.domainType")}</span>
          <HTMLSelect
            fill
            onChange={(event) =>
              setDomainType(event.currentTarget.value as DomainType)
            }
            options={[
              {
                label: i18n.t("developerConsole.hosting.enrollmentDomain"),
                value: "enrollment_subdomain",
              },
              {
                label: i18n.t("developerConsole.hosting.customDomain"),
                value: "custom_domain",
              },
            ]}
            value={domainType}
          />
        </label>
        <label className="developer-console-hosting__field">
          <span>
            {domainType === "custom_domain"
              ? i18n.t("developerConsole.hosting.customDomain")
              : i18n.t("developerConsole.hosting.domainLabel")}
          </span>
          <div className="developer-console-hosting__domain-input">
            <InputGroup
              onChange={(event) =>
                setDomain(event.currentTarget.value.toLowerCase())
              }
              placeholder={
                domainType === "custom_domain" ? "app.example.com" : "example"
              }
              value={domain}
            />
            {domainType === "enrollment_subdomain" ? (
              <code>.foundry.local</code>
            ) : null}
          </div>
        </label>
        <label className="developer-console-hosting__field">
          <span>{i18n.t("developerConsole.hosting.hostedBinding")}</span>
          <HTMLSelect
            fill
            onChange={(event) => setBindingId(event.currentTarget.value)}
            options={[
              {
                label: i18n.t("developerConsole.hosting.selectBinding"),
                value: "",
              },
              ...hostedBindings.map((binding) => ({
                label: binding.targetResourceName,
                value: binding.bindingId,
              })),
            ]}
            value={bindingId}
          />
        </label>
        <div className="developer-console-hosting__actions">
          <Button
            disabled={!validDomain}
            intent="primary"
            loading={saving}
            onClick={requestDomain}
            text={i18n.t("developerConsole.hosting.requestDomain")}
          />
          {application.hosting?.status === "pending_approval" ? (
            <Button
              icon="endorsed"
              loading={saving}
              onClick={approveDomain}
              text={i18n.t("developerConsole.hosting.approveDomain")}
            />
          ) : null}
          {application.hosting ? (
            <Button
              icon="offline"
              minimal
              onClick={unpublishDomain}
              text={i18n.t("developerConsole.hosting.unpublish")}
            />
          ) : null}
        </div>
        {application.hosting ? (
          <Callout
            icon={
              application.hosting.status === "ready" ? "tick-circle" : "time"
            }
            intent={
              application.hosting.status === "ready" ? "success" : "warning"
            }
            title={application.hosting.hostname}
          >
            {application.hosting.status === "ready" ? (
              <a href={application.hosting.url}>{application.hosting.url}</a>
            ) : (
              i18n.t("developerConsole.hosting.awaitingApproval")
            )}
          </Callout>
        ) : null}
      </Card>
      <Card
        className="developer-console-hosting__section developer-console-hosting__bindings"
        elevation={0}
      >
        <header>
          <div>
            <h2>{i18n.t("developerConsole.hosting.bindingsTitle")}</h2>
            <p>{i18n.t("developerConsole.hosting.bindingsDescription")}</p>
          </div>
          <Tag minimal>{hostedBindings.length}</Tag>
        </header>
        <div className="developer-console-hosting__binding-form">
          <InputGroup
            leftIcon="application"
            onChange={(event) => setResourceId(event.currentTarget.value)}
            placeholder={i18n.t(
              "developerConsole.hosting.resourceIdPlaceholder",
            )}
            value={resourceId}
          />
          <Button
            disabled={!resourceId.trim()}
            intent="primary"
            loading={saving}
            onClick={bindHostedApplication}
            text={i18n.t("developerConsole.hosting.bindApplication")}
          />
        </div>
        {hostedBindings.map((binding) => (
          <article key={binding.bindingId}>
            <Icon icon="application" />
            <span>
              <strong>{binding.targetResourceName}</strong>
              <small>{binding.targetResourceId}</small>
            </span>
            <Tag intent="success">
              {i18n.t("developerConsole.hosting.bound")}
            </Tag>
            <Button
              disabled={
                saving || application.hosting?.bindingId === binding.bindingId
              }
              icon="unlink"
              minimal
              onClick={() => removeBinding(binding.bindingId)}
              text={i18n.t("developerConsole.hosting.unbind")}
            />
          </article>
        ))}
      </Card>
    </div>
  );
}

function DeveloperApplicationHostingAssetsPanel({
  application,
  operations,
  onApplicationChanged,
  onRefresh,
}: DeveloperApplicationHostingPanelProps) {
  const i18n = useI18n();
  const [file, setFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = application.hosting?.status === "ready";

  async function run(action: () => Promise<void>) {
    setSaving(true);
    setError(null);
    try {
      await action();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setSaving(false);
    }
  }
  function upload() {
    if (!file) return;
    void run(async () => {
      await uploadDeveloperApplicationHostingAsset(application, file);
      setFile(null);
      onRefresh();
    });
  }
  function deploy(assetId: string) {
    void run(async () => {
      await deployDeveloperApplicationHostingAsset(application, assetId);
      onApplicationChanged({
        ...application,
        hosting: application.hosting
          ? { ...application.hosting, productionAssetId: assetId }
          : undefined,
      });
      onRefresh();
    });
  }
  return (
    <Card className="developer-console-hosting__section" elevation={0}>
      <header>
        <div>
          <h2>{i18n.t("developerConsole.hosting.assetVersions")}</h2>
          <p>{i18n.t("developerConsole.hosting.assetDescription")}</p>
        </div>
        {application.hosting?.productionAssetId ? (
          <Tag icon="cloud" intent="success">
            {i18n.t("developerConsole.hosting.productionConfigured")}
          </Tag>
        ) : null}
      </header>
      {!ready ? (
        <Callout icon="warning-sign" intent="warning">
          {i18n.t("developerConsole.hosting.readyRequired")}
        </Callout>
      ) : null}
      {error ? (
        <Callout icon="error" intent="danger">
          {error}
        </Callout>
      ) : null}
      <div className="developer-console-hosting__upload">
        <FileInput
          buttonText={i18n.t("developerConsole.hosting.chooseZip")}
          disabled={!ready || saving}
          fill
          inputProps={{ accept: ".zip,application/zip" }}
          onInputChange={(event) =>
            setFile(event.currentTarget.files?.[0] ?? null)
          }
          text={file?.name ?? i18n.t("developerConsole.hosting.noFileSelected")}
        />
        <Button
          disabled={!file || !ready}
          icon="upload"
          intent="primary"
          loading={saving}
          onClick={upload}
          text={i18n.t("developerConsole.hosting.uploadVersion")}
        />
      </div>
      <Callout icon="info-sign">
        {i18n.t("developerConsole.hosting.staticOnlyHint")}
      </Callout>
      {operations.hostingAssets.length ? (
        <div className="developer-console-hosting__table-wrap">
          <HTMLTable
            className="developer-console-hosting__table"
            interactive
            striped
          >
            <thead>
              <tr>
                <th>{i18n.t("developerConsole.hosting.version")}</th>
                <th>{i18n.t("developerConsole.hosting.file")}</th>
                <th>{i18n.t("developerConsole.hosting.size")}</th>
                <th>{i18n.t("developerConsole.hosting.uploaded")}</th>
                <th>{i18n.t("developerConsole.hosting.status")}</th>
                <th>{i18n.t("developerConsole.hosting.actions")}</th>
              </tr>
            </thead>
            <tbody>
              {operations.hostingAssets.map((asset) => {
                const production =
                  application.hosting?.productionAssetId === asset.assetId;
                return (
                  <tr key={asset.assetId}>
                    <td>
                      <strong>v{asset.version}</strong>
                    </td>
                    <td>
                      <span className="developer-console-hosting__file">
                        <Icon icon="compressed" />
                        <span>
                          <strong>{asset.fileName}</strong>
                          <small>
                            {asset.entryCount} entries ·{" "}
                            {asset.sha256.slice(0, 12)}
                          </small>
                        </span>
                      </span>
                    </td>
                    <td>{formatBytes(asset.bytes)}</td>
                    <td>{new Date(asset.uploadedAt).toLocaleString()}</td>
                    <td>
                      <Tag intent={production ? "success" : "none"}>
                        {i18n.t(
                          production
                            ? "developerConsole.hosting.production"
                            : "developerConsole.hosting.preview",
                        )}
                      </Tag>
                    </td>
                    <td>
                      <div className="developer-console-hosting__row-actions">
                        <AnchorButton
                          href={developerApplicationHostingPreviewUrl(
                            application,
                            asset.assetId,
                          )}
                          icon="eye-open"
                          minimal
                          target="_blank"
                          text={i18n.t("developerConsole.hosting.preview")}
                        />
                        <Button
                          disabled={production}
                          icon="cloud-upload"
                          intent={production ? "none" : "primary"}
                          loading={saving}
                          minimal
                          onClick={() => deploy(asset.assetId)}
                          text={i18n.t(
                            production
                              ? "developerConsole.hosting.deployed"
                              : "developerConsole.hosting.deployProduction",
                          )}
                        />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </HTMLTable>
        </div>
      ) : (
        <NonIdealState
          icon="cloud-upload"
          title={i18n.t("developerConsole.hosting.noVersions")}
          description={i18n.t("developerConsole.hosting.noVersionsDescription")}
        />
      )}
    </Card>
  );
}

function DeveloperApplicationHostingAdvancedPanel({
  application,
  onApplicationChanged,
  onRefresh,
}: DeveloperApplicationHostingPanelProps) {
  const i18n = useI18n();
  const [policy, setPolicy] = useState(
    application.hosting?.contentSecurityPolicy ?? "",
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(
    () => setPolicy(application.hosting?.contentSecurityPolicy ?? ""),
    [application.hosting?.contentSecurityPolicy],
  );
  async function save() {
    if (!application.hosting) return;
    setSaving(true);
    setError(null);
    try {
      const updated = await updateDeveloperApplication(application, {
        hosting:
          application.hosting.domainType === "custom_domain"
            ? {
                customDomain: application.hosting.customDomain,
                bindingId: application.hosting.bindingId,
                contentSecurityPolicy: policy,
              }
            : {
                subdomain: application.hosting.subdomain,
                bindingId: application.hosting.bindingId,
                contentSecurityPolicy: policy,
              },
      });
      onApplicationChanged(updated);
      onRefresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setSaving(false);
    }
  }
  return (
    <Card
      className="developer-console-hosting__section developer-console-hosting__advanced"
      elevation={0}
    >
      <header>
        <div>
          <h2>{i18n.t("developerConsole.hosting.cspTitle")}</h2>
          <p>{i18n.t("developerConsole.hosting.cspDescription")}</p>
        </div>
      </header>
      {!application.hosting ? (
        <Callout icon="warning-sign" intent="warning">
          {i18n.t("developerConsole.hosting.domainRequiredForCsp")}
        </Callout>
      ) : null}
      {error ? (
        <Callout icon="error" intent="danger">
          {error}
        </Callout>
      ) : null}
      <FormGroup
        helperText={i18n.t("developerConsole.hosting.cspHelp")}
        label={i18n.t("developerConsole.hosting.cspLabel")}
      >
        <TextArea
          disabled={!application.hosting}
          fill
          onChange={(event) => setPolicy(event.currentTarget.value)}
          placeholder="default-src 'self'; img-src 'self' data:; connect-src 'self'"
          rows={7}
          value={policy}
        />
      </FormGroup>
      <div className="developer-console-hosting__actions">
        <Button
          disabled={!application.hosting}
          intent="primary"
          loading={saving}
          onClick={() => void save()}
          text={i18n.t("common.save")}
        />
      </div>
    </Card>
  );
}

function HostingStatus({ status }: { status: "pending_approval" | "ready" }) {
  const i18n = useI18n();
  return (
    <Tag
      icon={status === "ready" ? "tick" : "time"}
      intent={status === "ready" ? "success" : "warning"}
    >
      {i18n.t(
        status === "ready"
          ? "developerConsole.hosting.ready"
          : "developerConsole.hosting.pending",
      )}
    </Tag>
  );
}

function isCustomDomainValid(value: string): boolean {
  return /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(
    value.trim().toLowerCase(),
  );
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
