import type { BusinessCapabilityValidationResult } from "#shared/business-capability";
import { Icon, Intent, Tag } from "@blueprintjs/core";
import { useMemo } from "react";
import { useI18n } from "../../i18n/context";
import type { RuntimeBusinessCapability, Selection } from "../../shared/types";
import { matchesQuery } from "../../shared/utils";
import { buildCapabilityAlignmentRows, buildCapabilityRegistryRows } from "./capability-registry";
import "./CapabilityAlignmentPanel.css";

export function CapabilityAlignmentPanel({
  capabilities,
  validation,
  query,
  onSelect
}: {
  capabilities: RuntimeBusinessCapability[];
  validation?: BusinessCapabilityValidationResult;
  query: string;
  onSelect: (selection: Selection) => void;
}) {
  const i18n = useI18n();
  const issues = validation?.issues ?? [];
  const alignmentRows = useMemo(
    () => buildCapabilityAlignmentRows(capabilities, issues, i18n),
    [capabilities, i18n, issues]
  );
  const registryRows = useMemo(
    () => buildCapabilityRegistryRows(capabilities, issues, i18n)
      .filter((row) => matchesQuery(query, row.value, row.capabilityTitle, i18n.t(row.kindKey)))
      .slice(0, 80),
    [capabilities, i18n, issues, query]
  );
  const validationSummary = validation?.summary;

  if (!capabilities.length) return null;

  return (
    <section className="capability-alignment" aria-label={i18n.t("businessCapabilities.alignmentTitle")}>
      <header>
        <span>
          <Icon icon="data-lineage" />
          <strong>{i18n.t("businessCapabilities.alignmentTitle")}</strong>
        </span>
        {validationSummary ? (
          <Tag
            minimal
            intent={validationSummary.errors ? Intent.DANGER : validationSummary.warnings ? Intent.WARNING : Intent.SUCCESS}
          >
            {validationSummary.errors || validationSummary.warnings
              ? i18n.t("businessCapabilities.validationIssues", { count: validationSummary.errors + validationSummary.warnings })
              : i18n.t("businessCapabilities.validationReady", { count: validationSummary.capabilities })}
          </Tag>
        ) : null}
      </header>
      <div className="capability-alignment-grid">
        {alignmentRows.map((row) => (
          <button
            className={row.issueCount ? "capability-alignment-card has-issues" : "capability-alignment-card"}
            key={row.capability.id}
            onClick={() => onSelect({ type: "businessCapability", id: row.capability.id, payload: row.capability })}
            type="button"
          >
            <span className="capability-alignment-card__head">
              <strong>{row.title}</strong>
              <Tag minimal intent={row.issueCount ? row.errorCount ? Intent.DANGER : Intent.WARNING : Intent.SUCCESS}>
                {row.issueCount ? i18n.t("businessCapabilities.issueCount", { count: row.issueCount }) : i18n.t("businessCapabilities.aligned")}
              </Tag>
            </span>
            <small>{row.summary}</small>
            <span className="capability-alignment-card__coverage">
              {row.coverage.map((item) => (
                <span key={item.key}>
                  {i18n.t(item.key)}
                  <b>{i18n.number(item.count)}</b>
                </span>
              ))}
            </span>
          </button>
        ))}
      </div>
      <div className="capability-alignment-registry">
        <div className="capability-alignment-registry__header">
          <span>
            <strong>{i18n.t("businessCapabilities.registryTitle")}</strong>
            <small>{i18n.t("businessCapabilities.registryDescription")}</small>
          </span>
          <Tag minimal>{i18n.t("common.covered", { count: i18n.number(registryRows.length) })}</Tag>
        </div>
        {registryRows.length ? (
          <div className="capability-alignment-registry__table" role="region" aria-label={i18n.t("businessCapabilities.registryTitle")}>
            <table>
              <thead>
                <tr>
                  <th>{i18n.t("table.kind")}</th>
                  <th>{i18n.t("table.name")}</th>
                  <th>{i18n.t("businessCapabilities.title")}</th>
                  <th>{i18n.t("table.validation")}</th>
                </tr>
              </thead>
              <tbody>
                {registryRows.map((row) => (
                  <tr
                    key={row.id}
                    onClick={() => onSelect({ type: "businessCapability", id: row.capability.id, payload: row.capability })}
                  >
                    <td>
                      <Tag minimal>{i18n.t(row.kindKey)}</Tag>
                    </td>
                    <td>
                      <strong>{row.value}</strong>
                    </td>
                    <td>{row.capabilityTitle}</td>
                    <td>
                      <Tag minimal intent={row.issueCount ? row.errorCount ? Intent.DANGER : Intent.WARNING : Intent.SUCCESS}>
                        {row.issueCount
                          ? i18n.t("businessCapabilities.issueCount", { count: row.issueCount })
                          : i18n.t("businessCapabilities.referenceOk")}
                      </Tag>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="capability-alignment-empty">
            <Icon icon="search" />
            <span>{i18n.t("businessCapabilities.registryEmpty")}</span>
          </div>
        )}
      </div>
    </section>
  );
}


