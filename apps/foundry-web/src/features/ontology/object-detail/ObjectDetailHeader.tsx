import { Button, Icon } from "@blueprintjs/core";
import type { CSSProperties } from "react";
import type { I18nApi } from "../../../i18n";
import { statusIntent } from "../../../shared/utils";
import type { ObjectValidationStatus } from "./ObjectTypeDetailModel";

export function ObjectDetailHeader({
  changed,
  displayName,
  icon,
  iconColor,
  apiName,
  i18n,
  objectCountLabel,
  saving,
  deleteDisabled,
  deleteLabel,
  favorite,
  favoriteDisabled,
  favoriteError,
  favoriteSaving,
  managerPermalink,
  objectExplorerDisabled,
  saveDisabled,
  saveDisabledReason,
  validationStatus,
  onDelete,
  onEditIcon,
  onOpenObjectExplorer,
  onReset,
  onSave,
  onShowValidation,
  onToggleFavorite
}: {
  changed: boolean;
  displayName: string;
  icon?: string;
  iconColor?: string;
  apiName: string;
  i18n: I18nApi;
  objectCountLabel: string;
  saving: boolean;
  deleteDisabled?: boolean;
  deleteLabel: string;
  favorite: boolean;
  favoriteDisabled?: boolean;
  favoriteError?: string | null;
  favoriteSaving: boolean;
  managerPermalink: string;
  objectExplorerDisabled?: boolean;
  saveDisabled?: boolean;
  saveDisabledReason?: string;
  validationStatus: ObjectValidationStatus;
  onDelete: () => void;
  onEditIcon?: () => void;
  onOpenObjectExplorer: () => void;
  onReset: () => void;
  onSave: () => void;
  onShowValidation: () => void;
  onToggleFavorite: () => void;
}) {
  const iconStyle = iconColor?.trim()
    ? { "--object-detail-icon-color": iconColor.trim() } as CSSProperties
    : undefined;

  return (
    <header className="object-detail-main__header">
      <div className="object-detail-title">
        <Button
          aria-label={i18n.t("objectWizard.icon")}
          className="object-detail-title__icon"
          disabled={!onEditIcon}
          icon={(icon?.trim() || "cube") as never}
          minimal
          onClick={onEditIcon}
          style={iconStyle}
          title={onEditIcon ? i18n.t("objectWizard.icon") : saveDisabledReason}
        />
        <div>
          <div className="object-detail-title__heading">
            <h2>{displayName}</h2>
            <Button
              active={favorite}
              aria-label={favorite ? i18n.t("detail.unfavorite") : i18n.t("detail.favorite")}
              disabled={favoriteDisabled || favoriteSaving}
              icon={favorite ? "star" : "star-empty"}
              loading={favoriteSaving}
              minimal
              onClick={onToggleFavorite}
              small
              title={favoriteError ?? undefined}
            />
          </div>
          <p>{objectCountLabel}</p>
          <div className="object-detail-title__context">
            <Icon icon="applications" />
            <code>{apiName}</code>
          </div>
        </div>
      </div>
      <div className="object-detail-main__actions">
        <Button
          className={`object-detail-validation-badge intent-${statusIntent(validationStatus)}`}
          onClick={onShowValidation}
          type="button"
        >
          {i18n.t("table.validation")}: {i18n.status(validationStatus)}
          <Icon icon="chevron-right" />
        </Button>
        <details className="object-detail-actions-popover">
          <summary className="object-detail-menu-button">
            <span>{i18n.t("detail.actionsMenu")}</span>
            <Icon icon="caret-down" />
          </summary>
          <div className="object-detail-actions-menu" role="menu">
            <Button
              className="object-detail-actions-menu__item"
              disabled={!changed || saving}
              icon="reset"
              onClick={(event) => {
                event.currentTarget.closest("details")?.removeAttribute("open");
                onReset();
              }}
              role="menuitem"
              text={i18n.t("detail.resetConfig")}
              type="button"
            />
            <Button
              className="object-detail-actions-menu__item intent-success"
              disabled={!changed || saving || saveDisabled}
              icon="floppy-disk"
              onClick={(event) => {
                event.currentTarget.closest("details")?.removeAttribute("open");
                onSave();
              }}
              role="menuitem"
              text={saving ? i18n.t("status.loading") : i18n.t("detail.saveConfigDraft")}
              title={saveDisabledReason}
              type="button"
            />
            <span className="object-detail-actions-menu__divider" />
            <Button
              className="object-detail-actions-menu__item intent-danger"
              disabled={saving || deleteDisabled}
              icon="trash"
              onClick={(event) => {
                event.currentTarget.closest("details")?.removeAttribute("open");
                onDelete();
              }}
              role="menuitem"
              text={deleteLabel}
              type="button"
            />
          </div>
        </details>
        <details className="object-detail-actions-popover">
          <summary className="object-detail-menu-button">
            <span>{i18n.t("detail.openIn")}</span>
            <Icon icon="caret-down" />
          </summary>
          <div className="object-detail-actions-menu" role="menu">
            <Button
              className="object-detail-actions-menu__item"
              disabled={objectExplorerDisabled}
              icon="search"
              onClick={(event) => {
                event.currentTarget.closest("details")?.removeAttribute("open");
                onOpenObjectExplorer();
              }}
              role="menuitem"
              text={i18n.t("section.objectExplorer.label")}
              title={objectExplorerDisabled ? i18n.t("detail.objectExplorerPublishedOnly") : undefined}
              type="button"
            />
            <a
              className="object-detail-actions-menu__item"
              href={managerPermalink}
              rel="noreferrer"
              role="menuitem"
              target="_blank"
            >
              <Icon icon="document-open" />
              <span>{i18n.t("detail.openInNewTab")}</span>
            </a>
          </div>
        </details>
      </div>
    </header>
  );
}
