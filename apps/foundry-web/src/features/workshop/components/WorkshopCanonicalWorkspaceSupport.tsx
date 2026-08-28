import { Button, Icon, Tag } from "@blueprintjs/core";
import {
  WORKSHOP_WIDGET_MANIFESTS,
  type WorkshopPublishValidationResult,
  type WorkshopWidgetManifest,
} from "#shared/workshop";
import { useRef, useState } from "react";
import { useI18n } from "../../../i18n/context";
import { WorkshopWidgetCatalogDialog } from "./WorkshopWidgetCatalog";

export function WorkshopWidgetCatalogButton({ fill = false, onAdd }: {
  fill?: boolean;
  onAdd: (manifest: WorkshopWidgetManifest) => void;
}): JSX.Element {
  const i18n = useI18n();
  const [open, setOpen] = useState(false);
  const catalogTriggerRef = useRef<HTMLButtonElement>(null);

  function focusCatalogTrigger(): void {
    window.requestAnimationFrame(() => catalogTriggerRef.current?.focus());
  }

  function closeCatalog(): void {
    setOpen(false);
    focusCatalogTrigger();
  }

  return (
    <>
      <Button
        aria-controls="workshop-widget-catalog-dialog"
        aria-expanded={open}
        aria-haspopup="dialog"
        fill={fill}
        icon="add"
        intent={fill ? "primary" : "none"}
        ref={catalogTriggerRef}
        small
        text={i18n.t("workshop.addWidget")}
        title={i18n.t("workshop.addWidget")}
        onClick={() => setOpen(true)}
      />
      {open ? (
        <WorkshopWidgetCatalogDialog
          onClose={closeCatalog}
          onSelect={(kind) => {
            const manifest = WORKSHOP_WIDGET_MANIFESTS.find((candidate) => candidate.kind === kind);
            if (!manifest) return;
            onAdd(manifest);
            closeCatalog();
          }}
        />
      ) : null}
    </>
  );
}

export function WorkshopPublishValidationPanel({ validation }: {
  validation: WorkshopPublishValidationResult | null;
}): JSX.Element | null {
  const i18n = useI18n();
  if (!validation) return null;
  return (
    <section className={`workshop-config-section workshop-validation-panel ${validation.ok ? "ready" : "blocked"}`}>
      <h2>{i18n.t("table.validation")}</h2>
      <div className="workshop-validation-summary">
        <Tag intent={validation.ok ? "success" : "danger"} minimal>
          {validation.ok ? i18n.t("status.validated") : i18n.t("status.blocked")}
        </Tag>
        <span>{i18n.t("pipeline.join.preview.errors")}: {i18n.number(validation.summary.errors)}</span>
        <span>{i18n.t("status.warning")}: {i18n.number(validation.summary.warnings)}</span>
      </div>
      <div className="workshop-validation-metrics">
        <span>{i18n.t("common.objectTypes", { count: i18n.number(validation.summary.objectTypes) })}</span>
        <span>{i18n.t("common.actions", { count: i18n.number(validation.summary.actions) })}</span>
        <span>{i18n.t("common.toolboxes", { count: i18n.number(validation.summary.toolboxes) })}</span>
        <span>{i18n.t("common.tools", { count: i18n.number(validation.summary.tools) })}</span>
      </div>
      {validation.issues.length ? (
        <div className="workshop-validation-issues">
          {validation.issues.slice(0, 12).map((issue) => (
            <p className={`workshop-validation-issue ${issue.severity}`} key={`${issue.field}:${issue.id ?? "module"}:${issue.message}`}>
              <Icon icon={issue.severity === "error" ? "error" : "warning-sign"} aria-hidden="true" />
              <span><strong>{issue.field}</strong>{issue.id ? ` (${issue.id})` : ""}: {issue.message}</span>
            </p>
          ))}
        </div>
      ) : null}
    </section>
  );
}
