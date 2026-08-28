import { Callout, Intent, Tag } from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import { useI18n } from "../../../../i18n/context";
import type { LogicFunctionVersionRecord } from "../../../../shared/types";
import { logicDisplayText } from "../../shared/logic-format";
import { compareLogicVersions, type LogicVersionBlockChange } from "./LogicVersionComparisonModel";

export function LogicVersionComparisonPanel({ versions }: { versions: LogicFunctionVersionRecord[] }) {
  const i18n = useI18n();
  const [baselineVersion, setBaselineVersion] = useState("");
  const [targetVersion, setTargetVersion] = useState("");

  useEffect(() => {
    if (versions.length < 2) {
      setBaselineVersion("");
      setTargetVersion("");
      return;
    }
    setBaselineVersion((current) => versions.some((version) => version.version === current) ? current : versions[1].version);
    setTargetVersion((current) => versions.some((version) => version.version === current) ? current : versions[0].version);
  }, [versions]);

  const baseline = versions.find((version) => version.version === baselineVersion);
  const target = versions.find((version) => version.version === targetVersion);
  const comparison = useMemo(
    () => baseline && target && baseline.version !== target.version ? compareLogicVersions(baseline, target) : null,
    [baseline, target]
  );

  return (
    <section className="logic-version-comparison" aria-labelledby="logic-version-comparison-title">
      <header className="logic-version-comparison-heading">
        <div>
          <h3 id="logic-version-comparison-title">{i18n.t("logic.versionComparisonTitle")}</h3>
          <p>{i18n.t("logic.versionComparisonDescription")}</p>
        </div>
      </header>
      {versions.length < 2 ? (
        <div className="logic-version-state">{i18n.t("logic.versionComparisonNeedTwo")}</div>
      ) : (
        <>
          <div className="logic-version-comparison-selectors">
            <label>
              <span>{i18n.t("logic.versionComparisonBaseline")}</span>
              <select value={baselineVersion} onChange={(event) => setBaselineVersion(event.target.value)}>
                {versions.map((version) => <option key={`baseline-${version.version}`} value={version.version}>v{version.version}</option>)}
              </select>
            </label>
            <span className="logic-version-comparison-arrow" aria-hidden="true">→</span>
            <label>
              <span>{i18n.t("logic.versionComparisonTarget")}</span>
              <select value={targetVersion} onChange={(event) => setTargetVersion(event.target.value)}>
                {versions.map((version) => <option key={`target-${version.version}`} value={version.version}>v{version.version}</option>)}
              </select>
            </label>
          </div>
          {!comparison ? (
            <Callout className="logic-version-comparison-state" intent={Intent.WARNING}>
              {i18n.t("logic.versionComparisonDifferent")}
            </Callout>
          ) : (
            <>
              <p className="logic-version-comparison-summary">
                {i18n.t("logic.versionComparisonSummary", {
                  added: String(comparison.added),
                  removed: String(comparison.removed),
                  modified: String(comparison.modified)
                })}
              </p>
              {comparison.changes.length === 0 ? (
                <div className="logic-version-comparison-state">{i18n.t("logic.versionComparisonEmpty")}</div>
              ) : (
                <div className="logic-version-comparison-list">
                  {comparison.changes.map((change) => <LogicVersionChangeRow change={change} key={`${change.kind}:${change.blockId}`} />)}
                </div>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}

function LogicVersionChangeRow({ change }: { change: LogicVersionBlockChange }) {
  const i18n = useI18n();
  const block = change.after ?? change.before;
  const label = logicDisplayText(block?.label, i18n, change.blockId);
  const kindLabel = change.kind === "added"
    ? i18n.t("logic.versionComparisonAdded")
    : change.kind === "removed"
      ? i18n.t("logic.versionComparisonRemoved")
      : i18n.t("logic.versionComparisonModified");
  return (
    <article className={`logic-version-change is-${change.kind}`}>
      <Tag minimal intent={change.kind === "modified" ? Intent.WARNING : change.kind === "added" ? Intent.SUCCESS : Intent.DANGER}>{kindLabel}</Tag>
      <div>
        <strong>{label}</strong>
        <small>{change.blockId}</small>
      </div>
    </article>
  );
}
