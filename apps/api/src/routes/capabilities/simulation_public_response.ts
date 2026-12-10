import type {ServerResponse} from "node:http";
import {sendJson} from "../../http/http.js";
/** Native provenance receipts stay in the ledger; clients receive no reusable producer signatures. */
export function sendSimulationJson(response: ServerResponse, body: unknown, status?: number): void {
  const publicBody: unknown = JSON.parse(JSON.stringify(body, (key,value) => key === "simulationNativeReadProofV1" ? undefined : value));
  sendJson(response,publicBody,status);
}
