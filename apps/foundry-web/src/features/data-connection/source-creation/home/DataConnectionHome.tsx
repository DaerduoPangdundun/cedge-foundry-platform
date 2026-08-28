import { Button, HTMLTable, Tag } from "@blueprintjs/core";
import { useEffect, useState } from "react";
import type { DataConnectionSourceAccessRecord } from "#shared/data-connection";
import { useI18n } from "../../../../i18n/context";
import type { DataConnectionRegistryResponse, FileExplorerRecord } from "../../../../shared/types";
import {
  formatConnectionDate,
  sourceIcon
} from "../../domain/dataConnectionModel";
import { dataConnectionText } from "../../i18n/dataConnectionI18n";
import {
  homeSetupCardActionModel,
  sourceDisplaySystem,
  type HomeSetupCardId,
  type Source
} from "../domain/sourceCreationModel";


import { ConnectorLogo } from '../catalog/ConnectorLogo';
import {
  type DataConnectionHomeView,
  dataConnectionHomeViews,
  useDataConnectionHomeController
} from "./useDataConnectionHomeController";
const setupCardIllustrations: Record<HomeSetupCardId, string> = {
  external: "/assets/data-connection/home-connect-external.png",
  upload: "/assets/data-connection/home-upload-static.png",
  generate: "/assets/data-connection/home-generate-data.png"
};

function SetupCardIllustration({ variant }: { variant: HomeSetupCardId }) {
  return (
    <img
      alt=""
      aria-hidden="true"
      className={`dc-setup-illustration dc-setup-illustration--${variant}`}
      draggable={false}
      src={setupCardIllustrations[variant]}
    />
  );
}


export function DataConnectionHome({
  registry,
  projectContext,
  sourceAccesses,
  sourceAccessesLoading,
  onOpenSource,
  onNewSource
}: {
  registry: DataConnectionRegistryResponse;
  projectContext: FileExplorerRecord | null;
  sourceAccesses: DataConnectionSourceAccessRecord[];
  sourceAccessesLoading: boolean;
  onOpenSource: (source: Source, tab?: "exploreSource") => void;
  onNewSource: () => void;
}) {
  const i18n = useI18n();
  const {
    allSources,
    defaultView,
    recentSources
  } = useDataConnectionHomeController({ projectId: projectContext?.id ?? null, sourceAccesses, registry });
  const [homeView, setHomeView] = useState<DataConnectionHomeView>(defaultView);
  const [homeViewTouched, setHomeViewTouched] = useState(false);
  useEffect(() => {
    if (!homeViewTouched) setHomeView(defaultView);
  }, [defaultView, homeViewTouched]);
  const selectHomeView = (view: DataConnectionHomeView) => {
    setHomeView(view);
    setHomeViewTouched(true);
  };
  const visibleRows = homeView === "recent" ? recentSources : allSources;
  const currentProjectDisplayPath = projectDisplayPath(projectContext, i18n.t("dataConnection.noProjectSelected"));
  const setupCards: Array<{ id: HomeSetupCardId; title: string; description: string }> = [
    {
      id: "external",
      title: i18n.t("dataConnection.homeConnectExternalTitle"),
      description: i18n.t("dataConnection.homeConnectExternalDescription")
    },
    {
      id: "upload",
      title: i18n.t("dataConnection.homeUploadStaticTitle"),
      description: i18n.t("dataConnection.homeUploadStaticDescription")
    },
    {
      id: "generate",
      title: i18n.t("dataConnection.homeGenerateDataTitle"),
      description: i18n.t("dataConnection.homeGenerateDataDescription")
    }
  ];
  return (
    <main className="dc-home-surface">
      <section className="dc-home-hero" aria-labelledby="dc-home-title">
        <div className="dc-home-hero__inner">
          <div className="dc-home-hero__copy">
            <h1 id="dc-home-title">{i18n.t("dataConnection.title")}</h1>
            <p>{i18n.t("dataConnection.subtitle")}</p>
          </div>
          <div className="dc-home-hero__art" aria-hidden="true">
            <svg className="dc-home-hero__svg" viewBox="0 0 320 118" role="presentation">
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

      <section className="dc-home-tracking-section" aria-label={i18n.t("dataConnection.connectionResources")}>
        <div className="dc-home-section-heading">
          <div className="dc-home-view-title">
            <strong>{i18n.t("dataConnection.connectionResources")}</strong>
            <div className="dc-home-view-tabs" role="tablist" aria-label={i18n.t("dataConnection.connectionResources")}>
              {dataConnectionHomeViews.map((view) => (
                <button
                  aria-selected={homeView === view}
                  className={homeView === view ? "is-active" : undefined}
                  key={view}
                  onClick={() => selectHomeView(view)}
                  role="tab"
                  type="button"
                >
                  {i18n.t(view === "recent" ? "dataConnection.recents" : "dataConnection.all")}
                </button>
              ))}
            </div>
            <div className="dc-home-list-project-context">
              <span>{i18n.t("dataConnection.currentProject")}</span>
              <strong>{currentProjectDisplayPath}</strong>
            </div>
          </div>
          <Tag minimal>{i18n.t("dataConnection.connectionItemCount", { count: i18n.number(visibleRows.length) })}</Tag>
        </div>
      </section>

      <section className="dc-home-setup" aria-label={i18n.t("dataConnection.setupConnections")}>
        <h2>{i18n.t("dataConnection.setupConnections")}</h2>
        <div className="dc-home-card-grid">
          {setupCards.map((card) => (
            <article className="dc-setup-card" key={card.id}>
              <div className={`dc-setup-visual dc-setup-visual--${card.id}`}>
                <SetupCardIllustration variant={card.id} />
              </div>
              <div className="dc-setup-copy">
                <strong>{card.title}</strong>
                <p>{card.description}</p>
              </div>
              <div className="dc-setup-footer">
                {(() => {
                  const action = homeSetupCardActionModel(card.id, registry.sources);
                  return (
                    <>
                      <Tag minimal intent={action.statusIntent}>{dataConnectionText(i18n, action.statusKey)}</Tag>
                      <Button
                        icon={action.icon as never}
                        onClick={() => action.source ? onOpenSource(action.source, action.sourceTab) : onNewSource()}
                        small
                        text={dataConnectionText(i18n, action.actionKey)}
                      />
                    </>
                  );
                })()}
              </div>
            </article>
          ))}
        </div>
      </section>

      <section className="dc-home-recents">
        <div className="dc-home-table">
          <HTMLTable compact striped>
            <thead>
              <tr>
                <th>{i18n.t("dataConnection.filesColumn")}</th>
                <th>{i18n.t("dataConnection.creator")}</th>
                <th>{i18n.t("dataConnection.lastEditedBy")}</th>
                <th>{i18n.t("dataConnection.lastViewed")}</th>
              </tr>
            </thead>
            <tbody>
              {visibleRows.map(({ source, lastViewedAt }) => (
                <tr key={source.id}>
                  <td>
                    <button className="dc-home-file-link" onClick={() => onOpenSource(source)} type="button">
                      <ConnectorLogo className="dc-inline-source-logo" icon={sourceIcon(source.kind)} iconUrl={source.iconUrl} />
                      <span>
                        <strong>{dataConnectionText(i18n, source.name)}</strong>
                        <small>{dataConnectionText(i18n, source.description)}</small>
                      </span>
                    </button>
                  </td>
                  <td>{dataConnectionText(i18n, source.owner)}</td>
                  <td>{dataConnectionText(i18n, sourceDisplaySystem(source))}</td>
                  <td>{lastViewedAt ? formatConnectionDate(lastViewedAt, i18n.locale) : i18n.t("common.notAvailable")}</td>
                </tr>
              ))}
            </tbody>
          </HTMLTable>
          {homeView === "recent" && sourceAccessesLoading
            ? <div className="dc-browser-empty">{i18n.status("loading")}</div>
            : null}
          {!visibleRows.length && !(homeView === "recent" && sourceAccessesLoading)
            ? <div className="dc-browser-empty">{i18n.t("dataConnection.noRecentConnections")}</div>
            : null}
        </div>
      </section>
    </main>
  );
}

function projectDisplayPath(project: FileExplorerRecord | null, fallback: string): string {
  const segments = [project?.portfolio, project?.name]
    .map((segment) => segment?.trim())
    .filter((segment): segment is string => Boolean(segment));
  return segments.length ? segments.join(" / ") : fallback;
}

