import { Button, HTMLTable, Icon, Tag } from "@blueprintjs/core";
import type {
  DataConnectionWriteBackProposalQueueSummary,
  DataConnectionWriteBackProposalRecord
} from "#shared/data-connection";
import type { I18nApi } from "../../../../i18n";
import type { PreviewPanelModel } from "../../domain/dataConnectionPreviewModel";
import {
  OperationFeed,
  type OperationRecord,
  type Source
} from "../../domain/dataConnectionModel";
import { dataConnectionText } from "../../i18n/dataConnectionI18n";
import {
  DataConnectionWriteBackProposalQueue,
  type WriteBackProposalReconcileInput
} from "../writeback/DataConnectionWriteBackProposalQueue";

export function DataConnectionPreviewPanel({
  activeSource,
  i18n,
  operationLog,
  previewPanel,
  showOperationLog,
  writeBackProposalLoading = false,
  writeBackProposalPendingIds = new Set(),
  writeBackProposalSummary,
  writeBackProposals = [],
  onClearOperationLog,
  onApproveWriteBackProposal,
  onDrainWriteBackProjectionWorker,
  onDrainWriteBackProposals,
  onExecuteWriteBackProposal,
  onReconcileWriteBackProposal,
  onRefreshWriteBackProposals,
  onRejectWriteBackProposal,
  onToggleOperationLog
}: {
  activeSource: Source | null;
  i18n: I18nApi;
  operationLog: OperationRecord[];
  previewPanel: PreviewPanelModel;
  showOperationLog: boolean;
  writeBackProposalLoading?: boolean;
  writeBackProposalPendingIds?: Set<string>;
  writeBackProposalSummary?: DataConnectionWriteBackProposalQueueSummary;
  writeBackProposals?: DataConnectionWriteBackProposalRecord[];
  onClearOperationLog: () => void;
  onApproveWriteBackProposal?: (proposalId: string, input?: { changeTicket?: string; reason?: string }) => void;
  onDrainWriteBackProjectionWorker?: () => void;
  onDrainWriteBackProposals?: () => void;
  onExecuteWriteBackProposal?: (proposalId: string) => void;
  onReconcileWriteBackProposal?: (proposalId: string, input?: WriteBackProposalReconcileInput) => void;
  onRefreshWriteBackProposals?: () => void;
  onRejectWriteBackProposal?: (proposalId: string, input?: { changeTicket?: string; reason?: string }) => void;
  onToggleOperationLog: () => void;
}) {
  const title = activeSource
    ? i18n.t("dataConnection.sourcePreview", { name: dataConnectionText(i18n, activeSource.name) })
    : i18n.t("dataConnection.sourcePreview", { name: i18n.t("dataConnection.metricSources") });
  const writeBackProposalHandlers = onApproveWriteBackProposal
    && onDrainWriteBackProposals
    && onExecuteWriteBackProposal
    && onReconcileWriteBackProposal
    && onRefreshWriteBackProposals
    && onRejectWriteBackProposal
    ? {
        approve: onApproveWriteBackProposal,
        drain: onDrainWriteBackProposals,
        drainWorker: onDrainWriteBackProjectionWorker,
        execute: onExecuteWriteBackProposal,
        reconcile: onReconcileWriteBackProposal,
        refresh: onRefreshWriteBackProposals,
        reject: onRejectWriteBackProposal
      }
    : null;

  return (
    <section className="dc-preview">
      <div className="dc-preview-heading">
        <Icon icon="th" />
        <div>
          <strong>{title}</strong>
          <span>{previewPanel.summary}</span>
        </div>
        {previewPanel.rowCount === null ? null : (
          <Tag minimal>{i18n.t("dataConnection.rowsCount", { count: previewPanel.rowCount })}</Tag>
        )}
        <Button
          icon="history"
          minimal
          onClick={onToggleOperationLog}
          small
          text={operationLog.length ? i18n.t("dataConnection.operationLogCount", { count: operationLog.length }) : i18n.t("dataConnection.operationLog")}
        />
      </div>
      <div className="dc-preview-body">
        {previewPanel.status === "ready" ? (
          <div className="dc-preview-table">
            <HTMLTable compact striped>
              <thead>
                <tr>
                  {previewPanel.fields.map((field) => <th key={field.name}>{field.name}</th>)}
                </tr>
              </thead>
              <tbody>
                {previewPanel.rows.map((row, index) => (
                  <tr key={index}>
                    {row.map((value, column) => <td key={`${index}-${column}`}>{value}</td>)}
                  </tr>
                ))}
              </tbody>
            </HTMLTable>
          </div>
        ) : (
          <div className={`dc-explore-object-preview-status ${previewPanel.status}`} role="status">
            <Icon icon={previewPanel.status === "error" ? "warning-sign" : previewPanel.status === "loading" ? "time" : "th"} />
            <strong>{previewPanel.summary}</strong>
          </div>
        )}
      </div>
      {showOperationLog ? (
        <div className="dc-operation-popover">
          <OperationFeed operations={operationLog} onClear={onClearOperationLog} />
          {writeBackProposalHandlers ? (
            <DataConnectionWriteBackProposalQueue
              i18n={i18n}
              loading={writeBackProposalLoading}
              pendingIds={writeBackProposalPendingIds}
              proposals={writeBackProposals}
              summary={writeBackProposalSummary}
              onApprove={writeBackProposalHandlers.approve}
              onDrain={writeBackProposalHandlers.drain}
              onDrainWorker={writeBackProposalHandlers.drainWorker}
              onExecute={writeBackProposalHandlers.execute}
              onReconcile={writeBackProposalHandlers.reconcile}
              onRefresh={writeBackProposalHandlers.refresh}
              onReject={writeBackProposalHandlers.reject}
            />
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
