import type {AgentWorkReportRecord} from "#shared/agents";
/** Internal witnesses never become model instructions or transport payloads. */
export function publicWorkReport(report:AgentWorkReportRecord):AgentWorkReportRecord {
  const {impactEvidence:_private,...visible}=report;return visible;
}
