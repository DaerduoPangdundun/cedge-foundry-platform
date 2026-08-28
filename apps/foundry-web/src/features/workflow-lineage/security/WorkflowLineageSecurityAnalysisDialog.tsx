import {
  Button,
  Callout,
  Dialog,
  DialogBody,
  DialogFooter,
  InputGroup,
  Spinner,
  Tag
} from "@blueprintjs/core";
import type { PlatformProjectPrincipalRecord } from "#shared/projects";
import type { I18nApi } from "../../../i18n";

export function WorkflowLineageSecurityAnalysisDialog({
  busy,
  directoryBusy,
  error,
  i18n,
  mode,
  open,
  principals,
  query,
  onAnalyze,
  onClose,
  onQueryChange
}: {
  busy: boolean;
  directoryBusy: boolean;
  error: string | null;
  i18n: I18nApi;
  mode: "ontologyPermission" | "resourcePermission";
  open: boolean;
  principals: PlatformProjectPrincipalRecord[];
  query: string;
  onAnalyze: (principal: PlatformProjectPrincipalRecord) => void;
  onClose: () => void;
  onQueryChange: (query: string) => void;
}) {
  return (
    <Dialog
      className="workflow-lineage-security-dialog"
      icon={mode === "resourcePermission" ? "lock" : "shield"}
      isCloseButtonShown={!busy}
      isOpen={open}
      onClose={busy ? undefined : onClose}
      title={i18n.t("workflowLineage.security.viewAsUser")}
    >
      <DialogBody>
        <p>{i18n.t(
          mode === "resourcePermission"
            ? "workflowLineage.security.viewAsResourceDescription"
            : "workflowLineage.security.viewAsDescription"
        )}</p>
        <InputGroup
          autoFocus
          disabled={busy}
          leftIcon="search"
          onChange={(event) => onQueryChange(event.currentTarget.value)}
          placeholder={i18n.t("workflowLineage.security.searchUsers")}
          value={query}
        />
        {error ? <Callout intent="danger">{error}</Callout> : null}
        <div className="workflow-lineage-security-principals">
          {directoryBusy ? <Spinner size={24} /> : principals.map((principal) => (
            <Button
              alignText="left"
              disabled={busy}
              fill
              icon="user"
              key={principal.principalId}
              onClick={() => onAnalyze(principal)}
              rightIcon="chevron-right"
            >
              <span>
                <strong>{principal.displayName}</strong>
                <small>{principal.principalId}</small>
              </span>
              <Tag minimal>{i18n.t("workflowLineage.security.activeUser")}</Tag>
            </Button>
          ))}
          {!directoryBusy && !principals.length && !error ? (
            <Callout icon="search">{i18n.t("workflowLineage.security.noUsers")}</Callout>
          ) : null}
        </div>
      </DialogBody>
      <DialogFooter actions={(
        <Button disabled={busy} onClick={onClose}>
          {i18n.t("common.cancel")}
        </Button>
      )} />
    </Dialog>
  );
}
