import { Tag } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";
import type { ContourProposalBatchResult } from "../services/contourProposalBatch";

export function ContourBatchStatus({ result }: { result: ContourProposalBatchResult | undefined }) {
  const i18n = useI18n();
  if (!result) return null;
  if (result.error) return <span role="alert">{result.error}</span>;
  return result.status ? <Tag minimal intent={result.status === "executed" ? "success" : result.status === "failed" ? "danger" : "none"}>
    {i18n.t(`controlPanel.approvals.inbox.status.${result.status}`)}
  </Tag> : null;
}
