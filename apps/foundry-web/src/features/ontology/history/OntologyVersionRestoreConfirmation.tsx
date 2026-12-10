import { Alert, Callout, Intent } from "@blueprintjs/core";
import { useRef } from "react";
import { useI18n } from "../../../i18n/context";
import "./OntologyVersionRestoreConfirmation.css";

export function OntologyVersionRestoreConfirmation({
  target,
  branchId,
  busy,
  error,
  onCancel,
  onConfirm
}: {
  target: { label: string; versionId: string; resourceBinding: { resourceId?: string; resourceType?: string } } | null;
  branchId: string;
  busy: boolean;
  error: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const i18n = useI18n();
  const anchor = useRef<HTMLSpanElement>(null);
  return (
    <>
      <span ref={anchor} hidden />
      <Alert
        className="ontology-version-restore-confirmation"
        portalContainer={anchor.current?.closest<HTMLElement>(".app-shell") ?? undefined}
        cancelButtonText={i18n.t("common.cancel")}
        confirmButtonText={i18n.t("ontology.history.restoreObjectType")}
        canEscapeKeyCancel={!busy}
        canOutsideClickCancel={!busy}
        icon="history"
        intent={Intent.WARNING}
        isOpen={target !== null}
        loading={busy}
        onCancel={() => { if (!busy) onCancel(); }}
        onConfirm={() => { if (!busy) onConfirm(); }}
      >
        <strong>{i18n.t("ontology.history.restoreConfirmTitle")}</strong>
        <p>{i18n.t("ontology.history.restoreDescription", { name: target?.label ?? "" })}</p>
        {target ? <p>{i18n.t("ontology.history.version")} <code>{target.versionId}</code></p> : null}
        {target ? <p>{i18n.t("ontology.auxEditor.branch")} <code>{branchId}</code></p> : null}
        {target?.resourceBinding.resourceId ? (
          <p><code>{[target.resourceBinding.resourceType, target.resourceBinding.resourceId].filter(Boolean).join(" · ")}</code></p>
        ) : null}
        {error ? <Callout intent="warning">{error}</Callout> : null}
      </Alert>
    </>
  );
}
