import type {
  DeveloperApplicationRecord,
  DeveloperApplicationValidationResult,
  OsdkCompatibilityAuditRecord,
  OsdkGenerationRecord,
  OsdkVersionRecord
} from "#shared/developer-applications";
import {
  AnchorButton,
  Button,
  ButtonGroup,
  Callout,
  Card,
  FormGroup,
  Icon,
  InputGroup,
  NonIdealState,
  Tag
} from "@blueprintjs/core";
import { useEffect, useState } from "react";
import { useI18n } from "../../../../i18n/context";
import {
  developerApplicationArtifactPath,
  auditDeveloperApplicationCompatibility,
  generateDeveloperApplicationSdk,
  validateDeveloperApplication,
  type DeveloperApplicationOperations
} from "../../developerConsoleClient";
import { formatDate } from "./model";
import { ResourceValidationCallout } from "./ResourceValidationCallout";

export function DeveloperApplicationVersionsPanel({ application, operations, onRefresh }: {
  application: DeveloperApplicationRecord;
  operations: DeveloperApplicationOperations;
  onRefresh: () => void;
}) {
  const i18n = useI18n();
  const [semver, setSemver] = useState(() => nextSdkVersion(operations.versions));
  const [generating, setGenerating] = useState(false);
  const [generation, setGeneration] = useState<OsdkGenerationRecord | null>(null);
  const [validation, setValidation] = useState<DeveloperApplicationValidationResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checkingSemver, setCheckingSemver] = useState<string | null>(null);
  const [dependencyAudit, setDependencyAudit] = useState<OsdkCompatibilityAuditRecord | null>(null);
  const readOnly = application.status === "archived";

  useEffect(() => {
    setSemver(nextSdkVersion(operations.versions));
  }, [operations.versions]);

  async function generate() {
    setGenerating(true);
    setGeneration(null);
    setValidation(null);
    setError(null);
    try {
      const validationResult = await validateDeveloperApplication(application);
      setValidation(validationResult);
      if (!validationResult.ok) return;
      const result = await generateDeveloperApplicationSdk(application, semver.trim());
      setGeneration(result);
      if (result.status === "succeeded") onRefresh();
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : String(reason);
      setError(message);
      if (/minor version bump/i.test(message)) setSemver(nextSdkVersionForLevel(operations.versions, "minor"));
      if (/major version bump/i.test(message)) setSemver(nextSdkVersionForLevel(operations.versions, "major"));
    } finally {
      setGenerating(false);
    }
  }

  async function checkDependencies(version: OsdkVersionRecord) {
    setCheckingSemver(version.semver);
    setError(null);
    try {
      const audit = await auditDeveloperApplicationCompatibility(application, version.semver);
      setDependencyAudit(audit);
      if (audit.status !== "compatible") setSemver(nextSdkVersionForLevel(operations.versions, audit.compatibility.requiredBump === "major" ? "major" : "minor"));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setCheckingSemver(null);
    }
  }

  return (
    <section className="developer-console-sdk-manager">
      {readOnly ? <Callout icon="lock" intent="warning" title={i18n.t("developerConsole.readOnlyArchived")}>{i18n.t("developerConsole.readOnlyArchivedDescription")}</Callout> : null}
      {error ? <Callout icon="error" intent="danger" title={i18n.t("developerConsole.sdk.generationFailed")}>{error}</Callout> : null}
      {validation && !validation.ok ? <ResourceValidationCallout validation={validation} /> : null}
      {generation ? <GenerationCallout generation={generation} /> : null}
      {dependencyAudit ? <DependencyAuditCallout audit={dependencyAudit} onGenerate={() => document.getElementById("developer-console-sdk-version")?.focus()} /> : null}

      <Card className="developer-console-sdk-manager__generator">
        <div>
          <span className="developer-console__eyebrow">{i18n.t("developerConsole.eyebrow.immutableOsdkRelease")}</span>
          <h2>{i18n.t("developerConsole.sdk.generate")}</h2>
          <p>{i18n.t("developerConsole.sdk.generateDescription")}</p>
        </div>
        <FormGroup helperText={i18n.t("developerConsole.sdk.semverHelp")} label={i18n.t("developerConsole.sdk.versionNumber")} labelFor="developer-console-sdk-version">
          <InputGroup id="developer-console-sdk-version" leftIcon="git-branch" placeholder="0.1.0" value={semver} onChange={(event) => setSemver(event.currentTarget.value)} />
        </FormGroup>
        <Button disabled={readOnly || !isSemver(semver)} icon="build" intent="primary" loading={generating} onClick={() => void generate()} text={i18n.t("developerConsole.sdk.validateAndGenerate")} />
      </Card>

      {operations.versions.length ? (
        <div className="developer-console-sdk-manager__versions">
          <header><span>{i18n.t("developerConsole.sdkVersion")}</span><span>{i18n.t("developerConsole.status")}</span><span>{i18n.t("developerConsole.sdk.compatibility")}</span><span>{i18n.t("developerConsole.packages")}</span><span>{i18n.t("developerConsole.created")}</span><span>{i18n.t("developerConsole.hosting.actions")}</span></header>
          {operations.versions.map((version) => (
            <article key={version.versionId}>
              <span><strong>{version.semver}</strong><small>{version.packageName}</small></span>
              <Tag intent={version.status === "ready" ? "success" : version.status === "revoked" ? "danger" : "warning"}>{version.status}</Tag>
              <span><Tag minimal icon={version.compatibility.changes.some((change) => change.breaking) ? "warning-sign" : "tick-circle"}>{version.compatibility.requiredBump}</Tag><small>{i18n.t("developerConsole.sdk.changeCount", { count: version.compatibility.changes.length })}</small></span>
              <span className="developer-console-detail__artifact-actions">
                <ButtonGroup minimal>
                  <AnchorButton disabled={version.status === "revoked"} href={developerApplicationArtifactPath(application, version.semver, "typescript")} icon="download" small text="TS" />
                  <AnchorButton disabled={version.status === "revoked"} href={developerApplicationArtifactPath(application, version.semver, "python")} icon="download" small text="PY" />
                  <AnchorButton disabled={version.status === "revoked"} href={developerApplicationArtifactPath(application, version.semver, "java")} icon="download" small text="JAVA" />
                </ButtonGroup>
                <small>{formatArtifactSize(version)}</small>
              </span>
              <span><strong>{formatDate(version.createdAt, i18n.locale)}</strong><small>{version.createdBy}</small></span>
              <Button icon="updated" loading={checkingSemver === version.semver} minimal onClick={() => void checkDependencies(version)} text={i18n.t("developerConsole.sdk.checkDependencies")} />
            </article>
          ))}
        </div>
      ) : <NonIdealState icon="cube" title={i18n.t("developerConsole.noSdkVersions")} description={i18n.t("developerConsole.noSdkVersionsDescription")} />}
    </section>
  );
}

function DependencyAuditCallout({ audit, onGenerate }: { audit: OsdkCompatibilityAuditRecord; onGenerate: () => void }) {
  const i18n = useI18n();
  const compatible = audit.status === "compatible";
  return (
    <Callout icon={compatible ? "tick-circle" : "warning-sign"} intent={compatible ? "success" : "warning"} title={i18n.t(compatible ? "developerConsole.sdk.dependenciesCurrent" : "developerConsole.sdk.dependenciesOutdated")}>
      <p>{i18n.t(compatible ? "developerConsole.sdk.dependenciesCurrentDescription" : "developerConsole.sdk.dependenciesOutdatedDescription", { count: audit.compatibility.changes.length })}</p>
      {!compatible ? <Button icon="build" intent="primary" onClick={onGenerate} text={i18n.t("developerConsole.sdk.prepareUpdate")} /> : null}
    </Callout>
  );
}


function GenerationCallout({ generation }: { generation: OsdkGenerationRecord }) {
  const i18n = useI18n();
  const succeeded = generation.status === "succeeded";
  return (
    <Callout icon={succeeded ? "tick-circle" : "error"} intent={succeeded ? "success" : "danger"} title={succeeded ? i18n.t("developerConsole.sdk.generationSucceeded", { version: generation.requestedSemver }) : i18n.t("developerConsole.sdk.generationFailed")}>
      {succeeded ? i18n.t("developerConsole.sdk.generationSucceededDescription") : generation.diagnostics.join(" · ")}
    </Callout>
  );
}


export function nextSdkVersion(versions: OsdkVersionRecord[]): string {
  const parsed = versions
    .map((version) => version.semver.match(/^(\d+)\.(\d+)\.(\d+)$/)?.slice(1).map(Number))
    .filter((version): version is number[] => Boolean(version))
    .sort((left, right) => right[0] - left[0] || right[1] - left[1] || right[2] - left[2]);
  if (!parsed.length) return "0.1.0";
  return `${parsed[0][0]}.${parsed[0][1]}.${parsed[0][2] + 1}`;
}

function nextSdkVersionForLevel(versions: OsdkVersionRecord[], level: "minor" | "major"): string {
  const latest = versions
    .map((version) => version.semver.match(/^(\d+)\.(\d+)\.(\d+)$/)?.slice(1).map(Number))
    .filter((version): version is number[] => Boolean(version))
    .sort((left, right) => right[0] - left[0] || right[1] - left[1] || right[2] - left[2])[0];
  if (!latest) return level === "major" ? "1.0.0" : "0.1.0";
  return level === "major" ? `${latest[0] + 1}.0.0` : `${latest[0]}.${latest[1] + 1}.0`;
}


function isSemver(value: string): boolean {
  return /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(value.trim());
}

function formatArtifactSize(version: OsdkVersionRecord): string {
  const bytes = version.artifacts?.reduce((total, artifact) => total + artifact.artifact.bytes, 0) ?? version.artifact.bytes;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
