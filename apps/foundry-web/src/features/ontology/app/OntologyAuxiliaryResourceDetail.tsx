import {
  Alert,
  Alignment,
  Button,
  ButtonGroup,
  Card,
  Callout,
  Icon,
  Intent,
  Navbar,
  NavbarDivider,
  NavbarGroup,
  Tag
} from "@blueprintjs/core";
import { useState } from "react";
import { useI18n } from "../../../i18n/context";
import type {
  OntologyAuxiliaryUsageModel,
  OntologyAuxiliaryUsageRow
} from "../../../shared/ontology-usage-model";
import { statusIntent } from "../../../shared/utils";
import { categoryTitle, type OntologyCatalogEntry } from "./OntologyCatalogModel";
import "../overview/OntologyOverview.css";

export function OntologyAuxiliaryResourceDetail({
  entry,
  saving,
  usage,
  onBack,
  onDelete,
  onEdit,
  onOpenOwner,
  onOpenUsageTarget
}: {
  entry: OntologyCatalogEntry;
  saving: boolean;
  usage?: OntologyAuxiliaryUsageModel;
  onBack: () => void;
  onDelete?: () => Promise<void>;
  onEdit?: () => void;
  onOpenOwner?: () => void;
  onOpenUsageTarget?: (row: OntologyAuxiliaryUsageRow) => void;
}) {
  const i18n = useI18n();
  const [deleteDraftOpen, setDeleteDraftOpen] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  async function createDeleteDraft() {
    if (!onDelete) return;
    try {
      await onDelete();
      setDeleteDraftOpen(false);
      setDeleteError(null);
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : String(error));
    }
  }

  return (
    <section className="ontology-object-catalog ontology-aux-resource-detail">
      <Navbar className="ontology-aux-resource-navbar">
        <NavbarGroup align={Alignment.LEFT}>
          <Button minimal icon="arrow-left" aria-label={i18n.t("objectWizard.back")} onClick={onBack} />
          <NavbarDivider />
          <span className="ontology-aux-resource-navbar__identity">
            <span>
              <strong>{entry.title}</strong>
              <Tag minimal intent={statusIntent(entry.status)}>{i18n.status(entry.status)}</Tag>
            </span>
            <small>{entry.description}</small>
          </span>
        </NavbarGroup>
        {onOpenOwner || onEdit || onDelete ? (
          <NavbarGroup align={Alignment.RIGHT}>
            <ButtonGroup>
              {onOpenOwner ? (
                <Button
                  disabled={saving}
                  icon="cube"
                  minimal
                  small
                  text={i18n.t("ontology.catalog.openOwningObjectType")}
                  onClick={onOpenOwner}
                />
              ) : null}
              {onEdit ? (
                <Button
                  disabled={saving}
                  icon="edit"
                  minimal
                  small
                  text={i18n.t("ontology.auxEditor.editDraft")}
                  onClick={onEdit}
                />
              ) : null}
              {onDelete ? (
                <Button
                  disabled={saving}
                  icon="trash"
                  intent="danger"
                  minimal
                  small
                  text={i18n.t("ontology.auxEditor.deleteDraft")}
                  onClick={() => {
                    setDeleteError(null);
                    setDeleteDraftOpen(true);
                  }}
                />
              ) : null}
            </ButtonGroup>
          </NavbarGroup>
        ) : null}
      </Navbar>
      <Card compact className="ontology-aux-resource-summary">
        <div className="ontology-aux-resource-summary__header">
          <span className="ontology-aux-resource-summary__icon">
            <Icon icon={entry.icon as never} />
          </span>
          <span>
            <strong>{i18n.t("detail.overview")}</strong>
            <small>{entry.description}</small>
          </span>
          <span className="ontology-aux-resource-summary__badges">
            {entry.stats.map((stat) => <Tag minimal round key={stat}>{stat}</Tag>)}
          </span>
        </div>
        <div className="ontology-aux-resource-summary__fields">
          <div className="ontology-aux-resource-summary__field ontology-aux-resource-summary__field--wide">
            <span>{i18n.t("detail.identifier")}</span>
            <code>{entry.id}</code>
          </div>
          <div className="ontology-aux-resource-summary__field">
            <span>{i18n.t("detail.registry")}</span>
            <strong>{categoryTitle(entry.category, i18n)}</strong>
          </div>
          {(entry.detailRows ?? []).map((row) => (
            <div
              className={`ontology-aux-resource-summary__field${row.value.length > 48 ? " ontology-aux-resource-summary__field--long" : ""}`}
              key={`${row.label}:${row.value}`}
            >
              <span>{row.label}</span>
              <strong>{row.value}</strong>
            </div>
          ))}
        </div>
      </Card>
      {usage ? (
        <div className="ontology-object-catalog__grid" aria-label={i18n.t("ontology.usage.title")}>
          <div className="ontology-object-row ontology-resource-detail-row">
            <Icon icon="graph" />
            <span>
              <strong>{i18n.t("ontology.usage.title")}</strong>
              <small>{usage.summary}</small>
            </span>
            <Tag minimal>{i18n.number(usage.rows.length)}</Tag>
            <span className="ontology-object-row__stats">
              {usage.stats.map((stat) => <small key={stat.id}>{stat.label}: {stat.value}</small>)}
            </span>
          </div>
          {usage.rows.length ? usage.rows.map((row) => {
            const opensResource = row.target && onOpenUsageTarget;
            const Row = row.href ? "a" : opensResource ? "button" : "div";
            return (
            <Row
              className={`ontology-object-row ontology-resource-detail-row${row.href || opensResource ? " ontology-resource-detail-row--interactive" : ""}`}
              key={row.id}
              {...(row.href ? { href: row.href } : opensResource
                ? {
                    type: "button" as const,
                    onClick: () => opensResource(row)
                  }
                : {})}
            >
              <Icon icon={row.icon as never} />
              <span>
                <strong>{row.label}</strong>
                <small>{row.detail}</small>
              </span>
              <Tag minimal>{row.kind}</Tag>
              <span className="ontology-object-row__stats">
                {row.references.map((reference) => <small key={reference}>{reference}</small>)}
              </span>
            </Row>
            );
          }) : (
            <div className="ontology-object-row ontology-resource-detail-row">
              <Icon icon="clean" />
              <span>
                <strong>{i18n.t("ontology.usage.empty")}</strong>
                <small>{i18n.t("ontology.usage.emptyDescription")}</small>
              </span>
            </div>
          )}
        </div>
      ) : null}
      <Alert
        cancelButtonText={i18n.t("common.cancel")}
        confirmButtonText={i18n.t("ontology.auxEditor.deleteDraft")}
        canEscapeKeyCancel={!saving}
        canOutsideClickCancel={!saving}
        icon="trash"
        intent={Intent.DANGER}
        isOpen={deleteDraftOpen}
        loading={saving}
        onCancel={() => {
          if (!saving) {
            setDeleteDraftOpen(false);
            setDeleteError(null);
          }
        }}
        onConfirm={() => void createDeleteDraft()}
      >
        {deleteError ? <Callout intent="danger" icon="error">{deleteError}</Callout> : null}
        <strong>{i18n.t("ontology.auxEditor.deleteDraftConfirmTitle", { name: entry.title })}</strong>
        <p>{i18n.t("ontology.auxEditor.deleteDraftConfirmDescription", { name: entry.title })}</p>
      </Alert>
    </section>
  );
}
