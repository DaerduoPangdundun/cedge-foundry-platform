import type { AgentGoalTicket, AgentWorkReportRecord } from "#shared/agents";
import {publicWorkReport} from "./supervisor_report_projection.js";

/** Keep complete recent reports, especially the handoff; never cut structured JSON mid-record. */
export function promptWorkReportHistory(ticket:AgentGoalTicket){
  const reports:AgentWorkReportRecord[]=[];
  for(const original of [...(ticket.reportHistory??[])].reverse()){
    const report=publicWorkReport(original);
    if(JSON.stringify([report,...reports]).length>12000)break;
    reports.unshift(report);
  }
  return {reports,omittedHistoricalReports:(ticket.reportHistory?.length??0)-reports.length};
}
