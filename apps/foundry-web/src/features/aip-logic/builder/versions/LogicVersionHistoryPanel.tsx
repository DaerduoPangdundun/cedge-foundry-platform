import { Button, Callout, Icon, Intent, Spinner, Tag } from "@blueprintjs/core";
import { useI18n } from "../../../../i18n/context";
import type { LogicFunctionDefinition, LogicFunctionVersionRecord } from "../../../../shared/types";
import { formatDate, logicDisplayText } from "../../shared/logic-format";
import { LogicVersionComparisonPanel } from "./LogicVersionComparisonPanel";
import { useLogicVersionHistory } from "./useLogicVersionHistory";

export function LogicVersionHistoryPanel({
  definition,
  projectId
}: {
  definition: LogicFunctionDefinition;
  projectId: string | null;
}) {
  const i18n = useI18n();
  const { error, loading, reload, versions } = useLogicVersionHistory({ enabled: true, functionId: definition.id, projectId });

  return (
    <>
      <header className="logic-builder-panel-heading logic-version-heading">
        <div>
          <h2>{i18n.t("logic.versionHistoryTitle")}</h2>
          <p>{i18n.t("logic.versionHistoryDescription")}</p>
        </div>
      </header>
      {loading ? (
        <div className="logic-version-state" role="status"><Spinner size={18} />{i18n.t("logic.versionHistoryLoading")}</div>
      ) : error ? (
        <Callout className="logic-version-state" intent={Intent.DANGER} title={i18n.t("logic.versionHistoryError")}>
          <p>{error}</p>
          <Button icon="refresh" onClick={reload}>{i18n.t("logic.versionRetry")}</Button>
        </Callout>
      ) : versions.length === 0 ? (
        <div className="logic-version-state"><Icon icon="info-sign" /><span>{i18n.t("logic.versionHistoryEmpty")}</span></div>
      ) : (
        <>
          <div className="logic-version-list">
            {versions.map((version) => <LogicVersionCard currentVersion={definition.version} key={`${version.functionId}:${version.version}`} version={version} />)}
          </div>
          <LogicVersionComparisonPanel versions={versions} />
        </>
      )}
    </>
  );
}

function LogicVersionCard({ currentVersion, version }: { currentVersion: string; version: LogicFunctionVersionRecord }) {
  const i18n = useI18n();
  const title = logicDisplayText(version.definition.title, i18n, version.definition.id);
  const compatible = version.compatibility?.compatible;
  const releaseKind = version.release?.kind === "rollback"
    ? i18n.t("logic.versionReleaseRollback")
    : i18n.t("logic.versionReleasePublish");
  return (
    <article className={`logic-version-card${version.version === currentVersion ? " is-current" : ""}`}>
      <header>
        <div className="logic-version-card-title"><Icon icon="git-branch" /><strong>{title}</strong></div>
        <div className="logic-version-card-tags">
          <Tag minimal intent={version.version === currentVersion ? Intent.PRIMARY : Intent.NONE}>v{version.version}</Tag>
          {version.version === currentVersion ? <Tag minimal intent={Intent.SUCCESS}>{i18n.t("logic.versionCurrent")}</Tag> : null}
          {version.compatibility ? <Tag minimal intent={compatible ? Intent.SUCCESS : Intent.WARNING}>{compatible ? i18n.t("logic.versionCompatible") : i18n.t("logic.versionIncompatible")}</Tag> : null}
        </div>
      </header>
      <p className="logic-version-card-description">{logicDisplayText(version.definition.description, i18n, "")}</p>
      <div className="logic-version-card-meta">
        <span>{i18n.t("logic.versionPublishedBy", { date: formatDate(version.publishedAt), actor: version.publishedBy })}</span>
        <span>{i18n.t("logic.versionContract", { inputs: String(version.definition.inputs.length), outputs: String(version.definition.outputs.length), blocks: String(version.definition.blocks.length) })}</span>
      </div>
      <div className="logic-version-card-meta">
        <span><Icon icon="upload" /> {releaseKind}</span>
        {version.release?.sourceVersion ? <span>{i18n.t("logic.versionSource", { version: version.release.sourceVersion })}</span> : null}
        {version.branch ? <span>{i18n.t("logic.versionBranch", { branch: version.branch.branchName })}</span> : null}
      </div>
      {version.compatibility && !compatible && version.compatibility.problems.length ? (
        <p className="logic-version-card-problems">{i18n.t("logic.versionProblems", { problems: version.compatibility.problems.join("; ") })}</p>
      ) : null}
      {version.release?.reason ? <p className="logic-version-card-reason">{version.release.reason}</p> : null}
      <small className="logic-version-immutable"><Icon icon="lock" /> {i18n.t("logic.versionImmutable")}</small>
    </article>
  );
}
