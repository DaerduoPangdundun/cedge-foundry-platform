// @ts-nocheck -- restored legacy Workshop UI baseline; migrate to canonical contracts before activation.
import { Button, Icon, Tag } from "@blueprintjs/core";
import { useMemo, useRef } from "react";
import type { PlatformApplicationSummary } from "#shared/applications";
import {
  useProductContextActions,
  useProductContextCrumb,
  useProductContextMenu
} from "../../../components/layout/ProductContextActions";
import { useI18n } from "../../../i18n/context";
import type { MessageKey } from "../../../i18n";
import { statusIntent } from "../../../shared/utils";
import type { WorkshopDraftRecord, WorkshopTemplateId } from "../workshopTypes";

type HomeView = "recents" | "favorites" | "all";

type HomeTemplate = {
  id: "blank" | "inbox" | "map" | "metrics" | "documentSearch";
  labelKey: MessageKey;
  templateId?: WorkshopTemplateId;
  variant: string;
};

const homeTemplates: HomeTemplate[] = [
  { id: "blank", labelKey: "workshop.home.template.blank", variant: "blank" },
  { id: "inbox", labelKey: "workshop.home.template.inbox", templateId: "inbox", variant: "inbox" },
  { id: "documentSearch", labelKey: "workshop.home.template.documentSearch", templateId: "documentSearch", variant: "document-search" },
  { id: "map", labelKey: "workshop.home.template.map", templateId: "map", variant: "map" },
  { id: "metrics", labelKey: "workshop.home.template.metrics", templateId: "metrics", variant: "metrics" }
];

type HomeRow =
  | {
      kind: "draft";
      id: string;
      title: string;
      projectLabel: string;
      updatedAt: string;
      owner: string;
      record: WorkshopDraftRecord;
    }
  | {
      kind: "published";
      id: string;
      title: string;
      projectLabel: string;
      updatedAt: string;
      owner: string;
      app: PlatformApplicationSummary;
    };

export function WorkshopHome({
  activeProjectId,
  activeProjectDisplayPath,
  draftRecords,
  homeView,
  publishedApps,
  formatDate,
  onCreateNewDraft,
  onImportDraft,
  onHomeViewChange,
  onPublishedAppSelect,
  onSelectDraftRecord
}: {
  activeProjectId: string;
  activeProjectDisplayPath: string;
  draftRecords: WorkshopDraftRecord[];
  homeView: HomeView;
  publishedApps: PlatformApplicationSummary[];
  formatDate: (value: string | undefined) => string;
  onCreateNewDraft: (title?: string, templateId?: WorkshopTemplateId) => void;
  onImportDraft: () => void;
  onHomeViewChange: (view: HomeView) => void;
  onPublishedAppSelect: (app: PlatformApplicationSummary) => void;
  onSelectDraftRecord: (record: WorkshopDraftRecord) => void;
}) {
  const i18n = useI18n();
  const handlersRef = useRef({ onCreateNewDraft });
  handlersRef.current = { onCreateNewDraft };

  function projectLabel(projectId: string): string {
    return projectId === activeProjectId ? activeProjectDisplayPath : projectId;
  }

  const allRows: HomeRow[] = [
    ...draftRecords.map((record) => {
      const rowProjectId = record.projectId || activeProjectId;
      return {
        kind: "draft" as const,
        id: record.draftId,
        title: record.title || record.payload.title || i18n.t("workshop.untitledApp"),
        projectLabel: projectLabel(rowProjectId),
        updatedAt: record.updatedAt,
        owner: record.savedBy || i18n.t("workshop.home.localBuilder"),
        record
      };
    }),
    ...publishedApps.map((app) => {
      const rowProjectId = app.projectId || activeProjectId;
      return {
        kind: "published" as const,
        id: app.applicationId,
        title: app.title,
        projectLabel: projectLabel(rowProjectId),
        updatedAt: app.updatedAt ?? app.publishedAt,
        owner: app.updatedBy || app.publishedBy || i18n.t("workshop.home.localBuilder"),
        app
      };
    })
  ].sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  const rows = homeView === "recents" ? allRows.slice(0, 8) : homeView === "all" ? allRows : [];
  const contextActions = useMemo(() => (
    <div className="workshop-home-context-actions">
      <Button
        small
        minimal
        disabled
        icon="cube"
        rightIcon="caret-down"
        aria-label={activeProjectDisplayPath}
        title={activeProjectDisplayPath}
      />
      <Button
        className="workshop-new-app-action"
        small
        intent="success"
        icon="add"
        onClick={() => handlersRef.current.onCreateNewDraft()}
      >
        {i18n.t("workshop.home.newModule")}
      </Button>
      <Button small outlined icon="import" onClick={onImportDraft}>
        {i18n.t("workshop.import.action")}
      </Button>
      <Button small outlined disabled icon="help" title={i18n.t("common.notAvailable")}>
        {i18n.t("workshop.home.help")}
      </Button>
    </div>
  ), [activeProjectDisplayPath, i18n, onImportDraft]);

  useProductContextCrumb(null);
  useProductContextMenu(false);
  useProductContextActions(contextActions);

  return (
    <>
      <main className="workshop-home">
        <section className="workshop-home-hero" aria-labelledby="workshop-home-title">
          <div className="workshop-home-hero__inner">
            <div className="workshop-home-hero__copy">
              <h1 id="workshop-home-title">{i18n.t("workshop.title")}</h1>
              <p>{i18n.t("workshop.home.subtitle")}</p>
            </div>
            <div className="workshop-home-hero__art" aria-hidden="true">
              <svg className="workshop-home-hero__svg" viewBox="0 0 320 118" role="presentation">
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

        <section className="workshop-home-modules workshop-home-modules--tracking" aria-label={i18n.t("workshop.home.projectTracking")}>
          <div className="workshop-home-project-tracking">
            <strong>{i18n.t("workshop.home.projectTracking")}</strong>
            <div className="workshop-home-project-tabs" role="tablist" aria-label={i18n.t("workshop.home.projectTracking")}>
              <button
                aria-selected={homeView === "recents"}
                className={homeView === "recents" ? "is-active" : ""}
                onClick={() => onHomeViewChange("recents")}
                role="tab"
                type="button"
              >
                {i18n.t("workshop.home.recents")}
              </button>
              <button
                aria-selected={homeView === "favorites"}
                className={homeView === "favorites" ? "is-active" : ""}
                onClick={() => onHomeViewChange("favorites")}
                role="tab"
                type="button"
              >
                {i18n.t("workshop.home.favorites")}
              </button>
              <button
                aria-selected={homeView === "all"}
                className={homeView === "all" ? "is-active" : ""}
                onClick={() => onHomeViewChange("all")}
                role="tab"
                type="button"
              >
                {i18n.t("workshop.home.all")}
              </button>
            </div>
            <div className="workshop-home-tracking-project-context">
              <span>{i18n.t("workshop.home.currentProject")}</span>
              <strong>{activeProjectDisplayPath}</strong>
            </div>
          </div>
        </section>

        <section className="workshop-home-create" aria-labelledby="workshop-home-create-title">
          <h2 id="workshop-home-create-title">{i18n.t("workshop.home.createNewModule")}</h2>
          <div className="workshop-home-template-grid">
            {homeTemplates.map((template) => (
              <button
                className="workshop-home-template"
                key={template.id}
                onClick={() => onCreateNewDraft(i18n.t(template.labelKey), template.templateId)}
                type="button"
              >
                <span className={`workshop-home-template__preview ${template.variant}`} aria-hidden="true">
                  <span className="workshop-home-template-window">
                    <span className="workshop-home-template-window__bar" />
                    <span className="workshop-home-template-window__body">
                      {template.id === "blank" ? (
                        <>
                          <span className="workshop-home-template-blank__target"><Icon icon="add" /></span>
                          <span className="workshop-home-template-blank__cursor"><Icon icon="select" /></span>
                        </>
                      ) : null}
                      {template.id === "inbox" ? (
                        <>
                          <span className="workshop-home-template-inbox__list">
                            <i /><i /><i />
                          </span>
                          <span className="workshop-home-template-inbox__detail">
                            <i /><i />
                          </span>
                        </>
                      ) : null}
                      {template.id === "map" ? (
                        <>
                          <span className="workshop-home-template-map__panel">
                            <i /><i /><i />
                          </span>
                          <span className="workshop-home-template-map__canvas">
                            <i /><i /><i />
                          </span>
                        </>
                      ) : null}
                      {template.id === "metrics" ? (
                        <>
                          <span className="workshop-home-template-metrics__filters">
                            <i /><i /><i />
                          </span>
                          <span className="workshop-home-template-metrics__cards">
                            <i /><i /><i />
                          </span>
                        </>
                      ) : null}
                      {template.id === "documentSearch" ? (
                        <>
                          <span className="workshop-home-template-docsearch__query" />
                          <span className="workshop-home-template-docsearch__results">
                            <i /><i /><i />
                          </span>
                          <span className="workshop-home-template-docsearch__source">
                            <i /><i /><i />
                          </span>
                        </>
                      ) : null}
                    </span>
                  </span>
                </span>
                <strong>{i18n.t(template.labelKey)}</strong>
              </button>
            ))}
          </div>
        </section>

        <section className="workshop-home-modules" aria-label={i18n.t("workshop.home.module")}>
          <div className="workshop-home-module-table">
            <div className="workshop-home-module-header" role="row">
              <span>{i18n.t("workshop.home.module")}</span>
              <span>{i18n.t("workshop.home.creator")}</span>
              <span>{i18n.t("workshop.home.lastEditedBy")}</span>
              <span>{i18n.t("workshop.home.lastViewed")}</span>
            </div>
            <div className="workshop-home-module-rows workshop-app-list">
              {rows.map((row) => {
                const rowButton = (
                  <button
                    className="workshop-home-module-row"
                    key={`${row.kind}-${row.id}`}
                    onClick={() => row.kind === "draft" ? onSelectDraftRecord(row.record) : onPublishedAppSelect(row.app)}
                    type="button"
                  >
                    <span className="workshop-home-module-main">
                      <Icon icon={row.kind === "draft" ? "application" : "cloud-upload"} />
                      <span>
                        <strong>{row.title}</strong>
                        <small>{row.projectLabel} / {row.kind === "draft" ? i18n.t("workshop.drafts") : i18n.t("workshop.publishedApps")}</small>
                      </span>
                      <Tag minimal intent={row.kind === "draft" ? statusIntent("draft") : statusIntent(row.app.status)}>
                        {row.kind === "draft" ? i18n.t("status.draft") : i18n.t("status.published")}
                      </Tag>
                    </span>
                    <span>{row.owner}</span>
                    <span>{row.owner}</span>
                    <span>{formatDate(row.updatedAt)}</span>
                  </button>
                );
                return row.kind === "published" ? (
                  <div className="workshop-home-module-row-wrap workshop-published-list" key={`${row.kind}-${row.id}`}>
                    {rowButton}
                  </div>
                ) : rowButton;
              })}
              {!rows.length ? (
                <p className="workshop-home-empty">
                  {homeView === "favorites" ? i18n.t("workshop.home.noFavorites") : i18n.t("workshop.home.noRecents")}
                </p>
              ) : null}
            </div>
          </div>
        </section>

        <section className="workshop-home-reference">
          <strong>{i18n.t("workshop.home.referenceExamples")}</strong>
          <span>{i18n.number(draftRecords.length + publishedApps.length)}</span>
        </section>
      </main>
    </>
  );
}
