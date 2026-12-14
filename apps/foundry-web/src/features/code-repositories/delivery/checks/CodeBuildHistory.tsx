import { Button, Tag } from "@blueprintjs/core";
import { useI18n } from "../../../../i18n/context";
import type { CodeChecksPageProps } from "./CodeChecksPage";

export default function CodeBuildHistory({ builds, onSelect }: Pick<CodeChecksPageProps, "builds" | "onSelect">) {
  const i18n = useI18n();
  return (
    <div className="code-task-runner-history" role="table" aria-label={i18n.t("code.builds")}>
      <div role="row">
        <strong role="columnheader">{i18n.t("code.checksRunner.executionBuild", { build: "" }).replace(": ", "")}</strong>
        <strong role="columnheader">{i18n.t("code.branch")}</strong>
        <strong role="columnheader">{i18n.t("code.checksRunner.status")}</strong>
        <strong role="columnheader">{i18n.t("code.more.history")}</strong>
      </div>
      {builds.slice(0, 10).map((build) => (
        <Button
          alignText="left"
          className="code-task-runner-history-row"
          fill
          key={build.buildId}
          minimal
          onClick={() => onSelect({ type: "foundryCodeBuild", id: build.buildId, payload: build })}
          role="row"
        >
          <code role="cell">{build.buildId.slice(0, 12)}</code>
          <span role="cell">{build.branch}</span>
          <Tag minimal intent={build.status === "succeeded" ? "success" : build.status === "failed" ? "danger" : "primary"} role="cell">
            {i18n.status(build.status)}
          </Tag>
          <time dateTime={build.requestedAt} role="cell">{i18n.dateTime(build.requestedAt)}</time>
        </Button>
      ))}
      {!builds.length ? <p>{i18n.t("code.noBuilds")}</p> : null}
    </div>
  );
}
