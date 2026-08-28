import { Button, Icon, Tag } from "@blueprintjs/core";
import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { WorkshopPublishValidationIssue } from "#shared/workshop";
import { useI18n } from "../../../i18n/context";
import { widgetCatalogCategories, widgetPalette } from "../workshopConfig";
import type {
  LayoutDirection,
  WorkshopWidgetCategoryId,
  WidgetKind,
  WorkshopWidgetDefinition
} from "../workshopTypes";

export function WorkshopValidationIssue({ issue }: { issue: WorkshopPublishValidationIssue }) {
  return (
    <p className={`workshop-validation-issue ${issue.severity}`}>
      <Icon icon={issue.severity === "error" ? "error" : "warning-sign"} />
      <span>{issue.message}</span>
      {issue.id ? <code>{issue.id}</code> : null}
    </p>
  );
}

export function WidgetDropZone({
  onAddWidget,
  onLayoutChange
}: {
  onAddWidget: () => void;
  onLayoutChange: (layout: LayoutDirection) => void;
}) {
  const i18n = useI18n();
  return (
    <div className="workshop-widget-dropzone">
      <Button small icon="add" onClick={onAddWidget}>
        {i18n.t("workshop.addWidget")}
      </Button>
      <Button small outlined icon="layout-auto" onClick={() => onLayoutChange("rows")}>
        {i18n.t("workshop.setLayout")}
      </Button>
    </div>
  );
}

export function WorkshopWidgetCatalogDialog({
  onClose,
  onSelect
}: {
  onClose: () => void;
  onSelect: (kind: WidgetKind) => void | Promise<void>;
}) {
  const i18n = useI18n();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<WorkshopWidgetCategoryId>("all");
  const categoryTabRefs = useRef(new Map<WorkshopWidgetCategoryId, HTMLButtonElement>());
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const matchesWidgetQuery = (widget: WorkshopWidgetDefinition) => {
    if (category !== "all" && widget.category !== category) return false;
    if (!normalizedQuery) return true;
    return [
      i18n.t(widget.labelKey),
      i18n.t(widget.descriptionKey),
      widget.id,
      ...(widget.searchAliases ?? [])
    ].some((value) => value.toLocaleLowerCase().includes(normalizedQuery));
  };
  const filteredWidgets = useMemo(
    () => widgetPalette.filter(matchesWidgetQuery),
    [category, i18n, normalizedQuery]
  );
  const categoryCounts = useMemo(() => new Map<WorkshopWidgetCategoryId, number>(
    widgetCatalogCategories.map((item) => {
      const candidates = item.id === "all"
        ? widgetPalette
        : widgetPalette.filter((widget) => widget.category === item.id);
      const count = normalizedQuery
        ? candidates.filter((widget) => [
          i18n.t(widget.labelKey),
          i18n.t(widget.descriptionKey),
          widget.id,
          ...(widget.searchAliases ?? [])
        ].some((value) => value.toLocaleLowerCase().includes(normalizedQuery))).length
        : candidates.length;
      return [item.id, count];
    })
  ), [i18n, normalizedQuery]);
  const suggestedWidgets = filteredWidgets.filter((widget) => widget.suggested);
  const otherWidgets = filteredWidgets.filter((widget) => !widget.suggested);

  function focusCategory(nextCategory: WorkshopWidgetCategoryId): void {
    setCategory(nextCategory);
    window.requestAnimationFrame(() => categoryTabRefs.current.get(nextCategory)?.focus());
  }

  function handleCategoryKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    currentCategory: WorkshopWidgetCategoryId,
  ): void {
    const currentIndex = widgetCatalogCategories.findIndex((item) => item.id === currentCategory);
    if (currentIndex < 0 || widgetCatalogCategories.length < 2) return;
    const nextIndex = event.key === "ArrowRight" || event.key === "ArrowDown"
      ? (currentIndex + 1) % widgetCatalogCategories.length
      : event.key === "ArrowLeft" || event.key === "ArrowUp"
        ? (currentIndex - 1 + widgetCatalogCategories.length) % widgetCatalogCategories.length
        : event.key === "Home"
          ? 0
          : event.key === "End"
            ? widgetCatalogCategories.length - 1
            : -1;
    if (nextIndex < 0) return;
    event.preventDefault();
    focusCategory(widgetCatalogCategories[nextIndex].id);
  }

  return (
    <div className="workshop-widget-catalog-backdrop" role="presentation" onMouseDown={onClose}>
      <section
        aria-label={i18n.t("workshop.selectWidget")}
        aria-modal="true"
        className="workshop-widget-catalog"
        id="workshop-widget-catalog-dialog"
        role="dialog"
        onKeyDown={(event) => {
          if (event.key === "Escape") onClose();
        }}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="workshop-widget-catalog-search">
          <Icon icon="search" />
          <input
            autoFocus
            aria-label={i18n.t("workshop.widgetSearchPlaceholder")}
            placeholder={i18n.t("workshop.widgetSearchPlaceholder")}
            value={query}
            onChange={(event) => setQuery(event.currentTarget.value)}
          />
          {query ? (
            <Button minimal small onClick={() => setQuery("")}>{i18n.t("logic.clear")}</Button>
          ) : null}
          <Button minimal small icon="cross" aria-label={i18n.t("common.close")} onClick={onClose} />
        </header>
        <nav
          className="workshop-widget-catalog-tabs"
          aria-label={i18n.t("workshop.selectWidget")}
          aria-orientation="horizontal"
          role="tablist"
        >
          {widgetCatalogCategories.map((item) => {
            const count = categoryCounts.get(item.id) ?? 0;
            return (
              <button
                aria-controls="workshop-widget-catalog-panel"
                aria-selected={category === item.id}
                className={category === item.id ? "active" : ""}
                id={`workshop-widget-catalog-tab-${item.id}`}
                key={item.id}
                onClick={() => focusCategory(item.id)}
                onKeyDown={(event) => handleCategoryKeyDown(event, item.id)}
                ref={(element) => {
                  if (element) categoryTabRefs.current.set(item.id, element);
                  else categoryTabRefs.current.delete(item.id);
                }}
                role="tab"
                tabIndex={category === item.id ? 0 : -1}
                type="button"
              >
                <Icon icon={item.icon as never} />
                <span>{i18n.t(item.labelKey)}</span>
                <Tag minimal>{i18n.number(count)}</Tag>
              </button>
            );
          })}
        </nav>
        <div
          aria-labelledby={`workshop-widget-catalog-tab-${category}`}
          className="workshop-widget-catalog-body"
          id="workshop-widget-catalog-panel"
          role="tabpanel"
        >
          {suggestedWidgets.length ? (
            <WidgetCatalogSection
              title={i18n.t("workshop.widgetCatalogSuggested")}
              widgets={suggestedWidgets}
              onSelect={onSelect}
            />
          ) : null}
          <WidgetCatalogSection
            title={i18n.t("workshop.widgetCatalogOthers")}
            widgets={otherWidgets}
            onSelect={onSelect}
          />
        </div>
      </section>
    </div>
  );
}

function WidgetCatalogSection({
  title,
  widgets,
  onSelect
}: {
  title: string;
  widgets: WorkshopWidgetDefinition[];
  onSelect: (kind: WidgetKind) => void | Promise<void>;
}) {
  const i18n = useI18n();
  if (!widgets.length) return null;
  return (
    <section className="workshop-widget-catalog-section">
      <h3>{title}</h3>
      <div className="workshop-widget-catalog-grid">
        {widgets.map((widget) => (
          <button key={widget.id} onClick={() => { void onSelect(widget.id); }} type="button">
            <WidgetCatalogThumbnail widget={widget} />
            <span>
              <strong>{i18n.t(widget.labelKey)}</strong>
              <small>{i18n.t(widget.descriptionKey)}</small>
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}

function WidgetCatalogThumbnail({ widget }: { widget: WorkshopWidgetDefinition }) {
  return (
    <div className={`workshop-widget-thumbnail is-${widget.thumbnail}`} aria-hidden="true">
      {widget.thumbnail === "table" ? (
        <>
          <span />
          <span />
          <span />
          <span />
        </>
      ) : widget.thumbnail === "bars" ? (
        <>
          <i />
          <i />
          <i />
          <i />
          <i />
        </>
      ) : widget.thumbnail === "list" ? (
        <div className="workshop-object-list-thumbnail">
          <span><b /><i /><i /></span>
          <span><b /><i /><i /></span>
          <span><b /><i /><i /></span>
        </div>
      ) : widget.thumbnail === "metric" ? (
        <div className="workshop-metric-thumbnail">
          <strong>$ 6,351</strong>
          <span />
        </div>
      ) : widget.thumbnail === "buttonGroup" ? (
        <div className="workshop-button-group-thumbnail">
          <span><b>+</b><i /></span>
          <span><b /><i /></span>
        </div>
      ) : widget.thumbnail === "filterList" ? (
        <div className="workshop-filter-list-thumbnail">
          {[0, 1, 2, 3].map((item) => <span key={item}><b /><i /></span>)}
        </div>
      ) : widget.thumbnail === "timeline" ? (
        <>
          <i />
          <i />
          <i />
          <i />
        </>
      ) : widget.thumbnail === "detail" ? (
        <div className="workshop-property-list-thumbnail">
          {[
            ["Transaction ID", "CH2397485023MB"],
            ["Order amount (kg)", "2000"],
            ["Origin", "USA"],
            ["Fruit type", "Apple"],
            ["Farm", "Sarkila organic inc"]
          ].map(([label, value]) => (
            <span key={label}>
              <b>{label}</b>
              <em>{value}</em>
            </span>
          ))}
        </div>
      ) : widget.thumbnail === "documentSearch" ? (
        <div className="workshop-document-search-thumbnail">
          <span />
          <span><i /><i /><i /></span>
          <span><i /><i /><i /><i /></span>
        </div>
      ) : widget.thumbnail === "textInput" ? (
        <div className="workshop-text-input-thumbnail">
          <span />
          <span />
        </div>
      ) : widget.thumbnail === "vega" ? (
        <div className="workshop-vega-thumbnail">
          <span className="workshop-vega-line" />
          <span className="workshop-vega-dots" />
          <span className="workshop-vega-pie" />
        </div>
      ) : widget.thumbnail === "pdfViewer" ? (
        <div className="workshop-pdf-viewer-thumbnail">
          <span className="workshop-pdf-viewer-thumbnail-icon">PDF</span>
          <span className="workshop-pdf-viewer-thumbnail-page"><i /><i /><i /></span>
        </div>
      ) : (
        <Icon icon={widget.icon as never} />
      )}
    </div>
  );
}
