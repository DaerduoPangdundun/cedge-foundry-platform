
import type {WriteExecutionOutboxRecord} from '../../actions.js';
export interface WriteExecutionOutboxListResponse {
  ok: boolean;
  kind: "write_execution_outbox";
  generatedAt: string;
  outbox: WriteExecutionOutboxRecord[];
}
