/** Operator diagnostics deliberately exclude error messages, paths, URLs and payloads. */
export function cadOperationFailureDiagnostic(error: unknown) {
  const names = new Set(['Error', 'TypeError', 'RangeError', 'SyntaxError', 'AbortError', 'TimeoutError']);
  const codes = new Set(['ENOENT', 'EACCES', 'EPERM', 'ENOSPC', 'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT',
    'ERR_INVALID_ARG_TYPE', 'ERR_BUFFER_OUT_OF_BOUNDS', 'ERR_STRING_TOO_LONG', 'UND_ERR_CONNECT_TIMEOUT']);
  const frames: {module: string; line: number; column: number}[] = [];
  let errorName = 'unclassified', systemCode: string | undefined;
  try {
    if (error instanceof Error) {
      errorName = names.has(error.name) ? error.name : 'unclassified';
      const code = (error as Error & {code?: unknown}).code;
      if (typeof code === 'string' && codes.has(code)) systemCode = code;
      if (typeof error.stack === 'string') for (const row of error.stack.split('\n').slice(1, 17)) {
        const match = /^\s+at .*[\\/]((?:cad_|platform_cad_|platform_file_|platform_blob_)[a-z_]+)\.(?:js|ts):(\d{1,7}):(\d{1,7})\)?$/u.exec(row);
        if (match) frames.push({module: match[1]!, line: Number(match[2]), column: Number(match[3])});
        if (frames.length === 6) break;
      }
    }
  } catch { /* A diagnostic must not invoke a hostile error accessor or replace the original failure. */ }
  return {kind: 'cad_operation_failure_diagnostic' as const, errorName, ...(systemCode ? {systemCode} : {}), frames};
}

export function emitCadOperationFailureDiagnostic(error: unknown,
  emit: (value: ReturnType<typeof cadOperationFailureDiagnostic>) => void = value => console.warn(JSON.stringify(value))) {
  try { emit(cadOperationFailureDiagnostic(error)); } catch { /* Diagnostic sinks cannot change operation semantics. */ }
}
