import { Icon } from "@blueprintjs/core";
import type { OntologyOperationalStatus } from "#shared/ontology";

export function CapabilityCard({
  icon,
  title,
  description,
  aside,
  learnMoreHref
}: {
  icon: string;
  title: string;
  description: string;
  aside: string;
  learnMoreHref: string;
}) {
  return (
    <section className="capability-card">
      <header>
        <span className="capability-card__icon"><Icon icon={icon as never} /></span>
        <span>
          <strong>{title}</strong>
          <small>{description}</small>
        </span>
        <a className="capability-card__aside" href={learnMoreHref} rel="noreferrer" target="_blank">{aside}</a>
      </header>
    </section>
  );
}

export function PipelineNode({
  icon,
  label,
  progress,
  status
}: {
  icon: string;
  label: string;
  progress?: string;
  status?: OntologyOperationalStatus;
}) {
  const statusIcon = status === "ready"
    ? "tick-circle"
    : status === "running"
      ? "refresh"
      : status === "failed" || status === "blocked"
        ? "error"
        : status
          ? "warning-sign"
          : undefined;
  return (
    <span className="ontology-pipeline-node">
      <Icon icon={icon as never} />
      <strong>{label}</strong>
      {statusIcon ? <Icon className="ontology-pipeline-node__status" icon={statusIcon} title={status} /> : null}
      {progress ? <small>{progress}</small> : null}
    </span>
  );
}
