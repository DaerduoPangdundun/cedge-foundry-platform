import { projectDisplayName } from "../../../shared/project-records";
export { projectDisplayName } from "../../../shared/project-records";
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
import { AgentHomeActions } from "./AgentHomeActions";

export function AgentStudioHome({
  agentNotice,
  agentRowsForView,
  hasMoreAgents,
  loadingAgents,
  loadingMoreAgents,
  actorDisplayNames,
  onBackHome,
  onOpenExistingAgent,
  onAgentChanged,
  onLoadMoreAgents,
  onOpenReferenceProduct,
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
  onAgentChanged?: () => void;
  onLoadMoreAgents: () => void;
  onOpenReferenceProduct: (productId: string) => void;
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
              <svg className="agent-studio-home__hero-svg" viewBox="0 0 520 260" role="presentation">
                <path className="hero-geometry-grid" d="M48 210h420M48 150h420M48 90h420M110 36v190M230 36v190M350 36v190M468 36v190" />
                <g className="hero-geometry-tile hero-geometry-tile--blue">
                  <rect className="hero-geometry-shape" x="78" y="118" width="96" height="96" />
                </g>
                <g className="hero-geometry-tile hero-geometry-tile--teal">
                  <rect className="hero-geometry-shape" x="246" y="62" width="154" height="94" />
                </g>
                <g className="hero-geometry-tile hero-geometry-tile--gray">
                  <circle className="hero-geometry-shape" cx="404" cy="190" r="48" />
                </g>
                <path className="hero-geometry-flow" d="M62 178c54-82 107-98 160-48c62 60 122 51 182-27c25-32 53-48 86-50" />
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
                <span role="columnheader">{i18n.t("resourceManagement.actionsAria")}</span>
              </div>
              {visibleRows.map((row) => (
                <div
                  className="agent-studio-home__row"
                  key={row.id}
                  role="row"
                >
                  <span className="agent-studio-home__resource" role="cell">
                    <button className="agent-studio-home__open-resource" type="button" onClick={() => onOpenExistingAgent(row)}>
                    <span className="agent-studio-home__row-icon">
                      <RobotAvatar className="compact" />
                    </span>
                    <span>
                      <strong>{row.title}</strong>
                      <small>{row.status ? `${i18n.status(row.status)} - ${row.subtitle}` : row.subtitle}</small>
                    </span>
                    </button>
                  </span>
                  <span role="cell">{displayActor(row.createdBy, actorDisplayNames, i18n.t("agentStudio.platformActor"))}</span>
                  <span role="cell">{row.lastModified}</span>
                  <span role="cell" className="agent-studio-home__row-actions"><AgentHomeActions row={row} onChanged={onAgentChanged} onOpen={() => onOpenExistingAgent(row)} /></span>
                </div>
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
                <button
                  className={`agent-studio-home__example-card tone-${example.tone}`}
                  key={example.id}
                  type="button"
                  onClick={() => onOpenReferenceProduct(example.marketplaceProductId)}
                >
                  <span className="agent-studio-home__example-thumb" aria-hidden="true">
                    <span className="agent-studio-home__example-symbol">
                      <Icon icon={example.icon} size={32} />
                    </span>
                    <span className="agent-studio-home__example-orbit agent-studio-home__example-orbit--one" />
                    <span className="agent-studio-home__example-orbit agent-studio-home__example-orbit--two" />
                  </span>
                  <span className="agent-studio-home__example-body">
                    <strong>{i18n.t(example.titleKey)}</strong>
                    <small>{i18n.t(example.descriptionKey)}</small>
                    <span className="agent-studio-home__example-link" aria-hidden="true">
                      Marketplace <Icon icon="arrow-right" size={12} />
                    </span>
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



export function filterAgentHomeRows(rows: AgentHomeRow[], query: string): AgentHomeRow[] {
  const normalized = query.trim().toLocaleLowerCase();
  if (!normalized) return rows;
  return rows.filter((row) => [row.title, row.subtitle, row.createdBy, row.status]
    .filter(Boolean)
    .some((value) => String(value).toLocaleLowerCase().includes(normalized)));
}
