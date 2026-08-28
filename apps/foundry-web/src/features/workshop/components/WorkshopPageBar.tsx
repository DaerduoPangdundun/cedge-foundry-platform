// @ts-nocheck -- restored legacy Workshop UI baseline; migrate to canonical contracts before activation.
import { Alert, Button, InputGroup, Intent } from "@blueprintjs/core";
import { useState } from "react";
import { useI18n } from "../../../i18n/context";
import type { Page } from "../workshopTypes";
import "./WorkshopPageBar.css";

export function WorkshopPageBar({
  activePageId,
  pages,
  onAddPage,
  onPageChange,
  onRemovePage,
  onRenamePage
}: {
  activePageId: string;
  pages: Page[];
  onAddPage: () => void;
  onPageChange: (pageId: string) => void;
  onRemovePage: (pageId: string) => void;
  onRenamePage: (pageId: string, title: string) => void;
}) {
  const i18n = useI18n();
  const activePage = pages.find((page) => page.id === activePageId) ?? pages[0];
  const [pendingRemovalPageId, setPendingRemovalPageId] = useState<string | null>(null);

  return (
    <>
      <nav className="workshop-page-panel" aria-label={i18n.t("workshop.pages.label")}>
        <div className="workshop-page-list">
          {pages.map((page) => (
            <Button
              active={page.id === activePage?.id}
              alignText="left"
              fill
              icon="document"
              key={page.id}
              minimal
              onClick={() => onPageChange(page.id)}
              text={page.title}
            />
          ))}
        </div>
        {activePage ? (
          <div className="workshop-page-tools">
            <InputGroup
              aria-label={i18n.t("workshop.pages.name")}
              fill
              small
              value={activePage.title}
              onChange={(event) => onRenamePage(activePage.id, event.currentTarget.value)}
            />
            <Button
              aria-label={i18n.t("workshop.pages.add")}
              icon="plus"
              minimal
              small
              onClick={onAddPage}
            />
            <Button
              aria-label={i18n.t("workshop.pages.remove")}
              disabled={pages.length <= 1}
              icon="trash"
              intent={Intent.DANGER}
              minimal
              small
              onClick={() => setPendingRemovalPageId(activePage.id)}
            />
          </div>
        ) : null}
      </nav>
      <Alert
        cancelButtonText={i18n.t("common.cancel")}
        confirmButtonText={i18n.t("workshop.pages.remove")}
        icon="trash"
        intent={Intent.DANGER}
        isOpen={Boolean(pendingRemovalPageId)}
        onCancel={() => setPendingRemovalPageId(null)}
        onConfirm={() => {
          if (pendingRemovalPageId) onRemovePage(pendingRemovalPageId);
          setPendingRemovalPageId(null);
        }}
      >
        {i18n.t("workshop.pages.removeConfirm")}
      </Alert>
    </>
  );
}
