type ProjectionCommitContract = { decision?: string; blockers?: string[]; transactionId?: string; rowEventCount?: number; activeView?: { transactionId?: string }; };
import { platformDatasetKernelTransactionProjectionPlan, type PlatformDatasetKernelTransactionProjectionReadModel } from "#shared/platform-dataset-kernel";

export function assertPlatformDatasetKernelProjectionPublishable(
  writeProjection: unknown
): asserts writeProjection is PlatformDatasetKernelTransactionProjectionReadModel {
  if (!writeProjection) {
    throw new Error("DatasetKernel projection publish blocked for projection_writer: projection_missing");
  }
  const projection = writeProjection as PlatformDatasetKernelTransactionProjectionReadModel;
  const transaction = projection.transactions[0];
  if (!transaction) {
    throw new Error(`DatasetKernel projection publish blocked for ${projection.projectionPlan.provider}: transaction_missing`);
  }
  const contract = (projection.projectionPlan as { commitContract?: ProjectionCommitContract }).commitContract;
  const contractBlockers = [
    ...(!contract ? ["commit_contract_missing"] : []),
    ...(contract?.decision !== "commit" ? [`commit_contract_decision_${contract?.decision ?? "missing"}`] : []),
    ...(contract?.blockers?.length ? ["commit_contract_blockers_present"] : []),
    ...(contract && contract.transactionId !== transaction.transactionId ? ["commit_contract_transaction_mismatch"] : []),
    ...(contract && contract.rowEventCount !== projection.rowEvents.length ? ["commit_contract_row_event_count_mismatch"] : []),
    ...(contract && contract.activeView?.transactionId !== projection.activeView.transactionId ? ["commit_contract_active_view_transaction_mismatch"] : [])
  ];
  if (contractBlockers.length) {
    const contractBlockerDetails = contract?.blockers?.length
      ? ` (${contract.blockers.join(", ")}; transaction=${transaction.transactionId}; activeView=${projection.activeView.transactionId ?? "missing"})`
      : "";
    throw new Error(
      `DatasetKernel projection publish blocked for ${projection.projectionPlan.provider}: ${contractBlockers.join(", ")}${contractBlockerDetails}`
    );
  }
  const plan = platformDatasetKernelTransactionProjectionPlan({
    provider: projection.projectionPlan.provider,
    generatedAt: projection.generatedAt,
    transaction,
    rowEvents: projection.rowEvents,
    activeView: projection.activeView,
    ...(projection.schemaGovernance ? { schemaGovernance: projection.schemaGovernance } : {}),
    lineage: projection.lineage
  });
  if (plan.status === "ready") return;
  const blockers = plan.blockers.length ? plan.blockers.join(", ") : "unknown";
  throw new Error(`DatasetKernel projection publish blocked for ${projection.projectionPlan.provider}: ${blockers}`);
}
