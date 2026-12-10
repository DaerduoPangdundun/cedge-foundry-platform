import type {PlatformMcpToolRunResponse} from '../../platform/mcp/platform_mcp_protocol.js';
import {routeErrorBody} from '../../http/route_helpers.js';
import {PlatformOperationError} from '../../platform/operations/platform_operation_registry.js';

/** Transport-local metadata: only registered operation errors carry a public code.
 * Keep the route's sanitized message; never serialize arbitrary error objects. */
export function mcpOperationFailure(error:unknown):PlatformMcpToolRunResponse{
 const failure=error instanceof PlatformOperationError&&/^[a-z][a-z0-9_]{0,127}$/u.test(error.code)
  &&Number.isInteger(error.status)&&error.status>=400&&error.status<=599
  ?{code:error.code,status:error.status}:undefined;
 return {ok:false,compact:true,error:routeErrorBody(error).error,...(failure?{failure}:{})};
}
