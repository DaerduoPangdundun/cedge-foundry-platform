import { Button, Icon } from "@blueprintjs/core";
import { useMemo, useRef, useState } from "react";
import {
  useProductContextActions,
  useProductContextCrumb,
  useProductContextMenu
} from "../../../components/layout/ProductContextActions";
import { useI18n } from "../../../i18n/context";
import type { FileExplorerRecord } from "../../../shared/types";
import { RobotAvatar } from "../components/RobotAvatar";
import { displayActor } from "../lib/utils";
import { referenceExamples } from "../model/constants";
import { studioCopy } from "../model/copy";
import type { AgentHomeRow } from "../model/types";

export function AgentStudioHome({
  agentNotice,
  agentRowsForView,
  hasMoreAgents,
  loadingAgents,
  loadingMoreAgents,
  actorDisplayNames,
  onBackHome,
  onOpenExistingAgent,
  onLoadMoreAgents,
  onStartNewAgent,
  projectContext
}: {
  agentNotice: string | null;
  agentRowsForView: AgentHomeRow[];
  hasMoreAgents: boolean;
  loadingAgents: boolean;
  loadingMoreAgents: boolean;
  actorDisplayNames: ReadonlyMap<string, string>;
  onBackHome: () => void;
  onOpenExistingAgent: (row: AgentHomeRow) => void;
  onLoadMoreAgents: () => void;
  onStartNewAgent: () => void;
  projectContext: FileExplorerRecord | null;
}) {
  const i18n = useI18n();
  const copy = studioCopy(i18n);
  const [searchQuery, setSearchQuery] = useState("");
  const visibleRows = filterAgentHomeRows(agentRowsForView, searchQuery);
  const currentProjectDisplayName = projectDisplayName(projectContext, i18n.t("agentStudio.noProjectSelected"));
  const handlersRef = useRef({ onBackHome, onStartNewAgent });
  handlersRef.current = { onBackHome, onStartNewAgent };
  const contextActions = useMemo(() => (
    <div className="agent-studio-home__context-actions">
      <label className="agent-studio-home__search">
        <Icon icon="search" />
        <input
          aria-label={copy.searchPlaceholder}
          onChange={(event) => setSearchQuery(event.currentTarget.value)}
          placeholder={copy.searchPlaceholder}
          value={searchQuery}
        />
      </label>
      <Button minimal icon="home" aria-label={copy.platformHome} onClick={() => handlersRef.current.onBackHome()} />
      <Button icon={<RobotAvatar className="compact" />} rightIcon="caret-down" />
      <Button intent="success" icon="plus" text={copy.newAgent} onClick={() => handlersRef.current.onStartNewAgent()} />
      <Button text={copy.helpLabel} rightIcon="help" />
    </div>
  ), [copy.helpLabel, copy.newAgent, copy.platformHome, copy.searchPlaceholder]);

  useProductContextCrumb(null);
  useProductContextMenu(false);
  useProductContextActions(contextActions);

  return (
    <section className="agent-studio agent-studio--home" aria-label={copy.homeTitle}>
      <main className="agent-studio-home__main">
        <section className="agent-studio-home__hero" aria-labelledby="agent-studio-home-title">
          <div className="agent-studio-home__hero-inner">
            <div className="agent-studio-home__hero-copy">
              <h1 id="agent-studio-home-title">{copy.homeTitle}</h1>
              <p>{copy.homeSubtitle}</p>
            </div>
            <div className="agent-studio-home__hero-art" aria-hidden="true">
              <svg className="agent-studio-home__hero-svg" viewBox="0 0 320 118" role="presentation">
                <g className="hero-grid">
                  <path d="M32 16H304" />
                  <path d="M32 58H304" />
                  <path d="M32 100H304" />
                  <path d="M70 8V108" />
                  <path d="M154 8V108" />
                  <path d="M238 8V108" />
                </g>
                <path className="hero-plane plane-blue" d="M78 68h82l28 24-28 24H78z" />
                <path className="hero-plane plane-green" d="M174 22h80l32 28-32 28h-80z" />
                <path className="hero-plane plane-neutral" d="M212 66h76l26 22-26 22h-76z" />
                <path className="hero-flow flow-muted" d="M18 38c42 20 82 22 122 18 46-4 72-28 118-28" />
                <path className="hero-flow flow-blue" d="M22 88c42-58 86-52 122-12 32 36 70 24 106-20 20-25 41-36 66-35" />
                <path className="hero-flow flow-blue flow-secondary" d="M34 102c28-34 58-42 88-30 33 14 58 42 96 18 31-20 48-54 90-62" />
                <g className="hero-nodes">
                  <circle className="node-blue" cx="54" cy="72" r="8" />
                  <circle className="node-blue" cx="120" cy="56" r="8" />
                  <circle className="node-blue" cx="190" cy="52" r="8" />
                  <circle className="node-blue" cx="266" cy="38" r="8" />
                  <circle className="node-green" cx="218" cy="78" r="7" />
                  <circle className="node-neutral" cx="286" cy="84" r="5" />
                </g>
              </svg>
            </div>
          </div>
        </section>
        <div className="agent-studio-home__content">
          {agentNotice ? (
            <div className="agent-studio-home__notice-row">
              <Icon icon="info-sign" size={12} />
              <span>{agentNotice}</span>
            </div>
          ) : null}

          <section className="agent-studio-home__browser" aria-label={copy.resource}>
            <div className="agent-studio-home__project-tracking">
              <strong>{i18n.t("agentStudio.projectTracking")}</strong>
              <div className="agent-studio-home__project-tabs" role="tablist" aria-label={i18n.t("agentStudio.projectTracking")}>
                <button aria-selected className="is-active" role="tab" type="button">
                  {copy.all}
                </button>
              </div>
              <div className="agent-studio-home__tracking-project-context">
                <span>{i18n.t("agentStudio.currentProject")}</span>
                <strong>{currentProjectDisplayName}</strong>
                <small>{i18n.t("agentStudio.loadedAgentCount", { count: agentRowsForView.length })}</small>
              </div>
            </div>

            <div className="agent-studio-home__table" role="table">
              <div className="agent-studio-home__thead" role="row">
                <span role="columnheader">{copy.resource}</span>
                <span role="columnheader">{copy.createdBy}</span>
                <span role="columnheader">{copy.lastModified}</span>
              </div>
              {visibleRows.map((row) => (
                <button
                  className="agent-studio-home__row"
                  key={row.id}
                  type="button"
                  onClick={() => onOpenExistingAgent(row)}
                  role="row"
                >
                  <span className="agent-studio-home__resource" role="cell">
                    <span className="agent-studio-home__row-icon">
                      <RobotAvatar className="compact" />
                    </span>
                    <span>
                      <strong>{row.title}</strong>
                      <small>{row.status ? `${i18n.status(row.status)} - ${row.subtitle}` : row.subtitle}</small>
                    </span>
                  </span>
                  <span role="cell">{displayActor(row.createdBy, actorDisplayNames, i18n.t("agentStudio.platformActor"))}</span>
                  <span role="cell">{row.lastModified}</span>
                </button>
              ))}
              {loadingAgents && !agentRowsForView.length ? (
                <div className="agent-studio-home__row is-empty" role="row">
                  <span className="agent-studio-home__resource" role="cell">
                    <span className="agent-studio-home__row-icon">
                      <Icon icon="refresh" />
                    </span>
                    <span>
                      <strong>{i18n.t("agentStudio.loadingAgents")}</strong>
                    </span>
                  </span>
                  <span role="cell">-</span>
                  <span role="cell">-</span>
                </div>
              ) : null}
              {!loadingAgents && !visibleRows.length ? (
                <div className="agent-studio-home__row is-empty" role="row">
                  <span className="agent-studio-home__resource" role="cell">
                    <span className="agent-studio-home__row-icon">
                      <RobotAvatar className="compact" />
                    </span>
                    <span>
                      <strong>{searchQuery.trim() ? i18n.t("agentStudio.noAgentMatches") : i18n.t("agentStudio.noAgents")}</strong>
                      {!searchQuery.trim() ? <small>{i18n.t("agentStudio.noAgentsDescription")}</small> : null}
                    </span>
                  </span>
                  <span role="cell">-</span>
                  <span role="cell">-</span>
                </div>
              ) : null}
            </div>
            {hasMoreAgents ? (
              <div className="agent-studio-home__load-more">
                <Button
                  loading={loadingMoreAgents}
                  onClick={onLoadMoreAgents}
                  text={i18n.t("agentStudio.loadMoreAgents")}
                />
              </div>
            ) : null}
          </section>

          <section className="agent-studio-home__examples" aria-labelledby="agent-studio-examples-title">
            <h2 id="agent-studio-examples-title">{copy.exploreTitle}</h2>
            <p>{copy.exploreSubtitle}</p>
            <div className="agent-studio-home__example-grid">
              {referenceExamples.map((example) => (
                <button className="agent-studio-home__example-card" key={example.id} type="button" onClick={onStartNewAgent}>
                  <span className="agent-studio-home__example-thumb" aria-hidden="true" />
                  <span className="agent-studio-home__example-body">
                    <strong>{i18n.t(example.titleKey)}</strong>
                    <small>{i18n.t(example.descriptionKey)}</small>
                  </span>
                </button>
              ))}
            </div>
          </section>
        </div>
      </main>
    </section>
  );
}

export function projectDisplayName(project: Pick<FileExplorerRecord, "name"> | null, fallback: string): string {
  return project?.name.trim() || fallback;
}

export function filterAgentHomeRows(rows: AgentHomeRow[], query: string): AgentHomeRow[] {
  const normalized = query.trim().toLocaleLowerCase();
  if (!normalized) return rows;
  return rows.filter((row) => [row.title, row.subtitle, row.createdBy, row.status]
    .filter(Boolean)
    .some((value) => String(value).toLocaleLowerCase().includes(normalized)));
}
