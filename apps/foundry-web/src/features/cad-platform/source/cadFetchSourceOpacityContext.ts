import {apiFetch} from '../../../shared/api';
import {SOURCE_OPACITY_CAPABILITY} from '../../../shared/cad-preview/cadSourceOpacityMetadata';
import {CadSceneDecodeError} from '../../../shared/cad-preview/CadSceneArtifactContent';
import type {CadSourceDisplayBinding} from './cadSourceDisplayContracts';
import {cadSnapshotSourceOpacityWorkerContext, type CadSourceOpacityWorkerContext} from './cadSourceOpacityTransport';

const MAX_INDEX_BYTES = 512 * 1024 * 1024;
const hash = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{64}$/u.test(value);

export interface CadSourceOpacityFetchOptions {
  signal: AbortSignal;
  modelContainerName: string;
  /** Current authenticated session, project, resource and selected source. */
  isCurrentScope: () => boolean;
}

/** Read the source-pinned index before constructing an explicit-opacity Worker context. */
export async function cadFetchSourceOpacityContext(binding: CadSourceDisplayBinding, proofIndexSha256: string,
  options: CadSourceOpacityFetchOptions): Promise<CadSourceOpacityWorkerContext> {
  options.signal.throwIfAborted();
  const signal = AbortSignal.any([options.signal, AbortSignal.timeout(180000)]);
  const isCurrentScope = options.isCurrentScope, modelContainerName = options.modelContainerName;
  let response: Response | undefined, reader: ReadableStreamDefaultReader<Uint8Array> | undefined, active = true;
  const cancel = () => {
    try {
      if (reader) void reader.cancel().catch(() => undefined);
      else if (response?.body) void response.body.cancel().catch(() => undefined);
    } catch { /* Preserve the selected failure. */ }
  };
  const check = () => {
    signal.throwIfAborted();
    if (!isCurrentScope()) throw Error('CAD source opacity scope changed.');
    signal.throwIfAborted();
  };
  let rejectAbort!: (reason: unknown) => void;
  const aborted = new Promise<never>((_resolve, reject) => {rejectAbort = reject;});
  void aborted.catch(() => undefined);
  const stop = () => {rejectAbort(signal.reason); cancel();};
  signal.addEventListener('abort', stop, {once: true});
  try {
    const source = structuredClone(binding);
    check();
    if (source.kind !== 'cad-source-display-binding.v1' || source.resourceType !== 'upload-files' ||
      ![source.projectId, source.resourceId, source.fileId].every(value => typeof value === 'string' && value.length > 0 && value.length <= 256) ||
      ![source.sourceSha256, source.catalogSha256, source.unitPolicySha256, source.engineRevision, proofIndexSha256].every(hash) ||
      typeof modelContainerName !== 'string' || !modelContainerName)
      throw Error('Invalid CAD source opacity selection.');
    const query = new URLSearchParams({projectId: source.projectId, resourceId: source.resourceId, resourceType: source.resourceType,
      fileId: source.fileId, sourceSha256: source.sourceSha256, expectedCatalogSha256: source.catalogSha256,
      expectedUnitPolicySha256: source.unitPolicySha256, expectedEngineRevision: source.engineRevision, proofIndexSha256});
    const pending = apiFetch('/api/mcp/cad/source-opacity-index?' + query, {signal, redirect: 'error', headers: {Accept: 'application/json'}});
    void pending.then(reply => {
      if (!active || signal.aborted) {try {void reply.body?.cancel().catch(() => undefined);} catch { /* Best-effort late cleanup. */ }}
    }, () => undefined);
    response = await Promise.race([pending, aborted]);
    check();
    const declared = response.headers.get('x-cad-index-bytes') ?? '', size = Number(declared);
    if (response.status !== 200 || response.redirected || !response.body ||
      response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json' ||
      response.headers.get('x-cad-source-sha256') !== source.sourceSha256 || response.headers.get('x-content-sha256') !== proofIndexSha256 ||
      !/^[1-9][0-9]*$/u.test(declared) || !Number.isSafeInteger(size) || size > MAX_INDEX_BYTES ||
      response.headers.has('content-length'))
      throw Error('Invalid CAD source opacity index response.');
    // Streaming EOF includes the owner's closing checks before its final HTTP frame.
    const bytes = new Uint8Array(size);
    reader = response.body.getReader();
    let received = 0;
    while (true) {
      const part = await Promise.race([reader.read(), aborted]);
      check();
      if (part.done) break;
      if (received + part.value.byteLength > size) throw Error('CAD source opacity index exceeded its byte bound.');
      bytes.set(part.value, received);
      received += part.value.byteLength;
    }
    if (received !== size) throw Error('CAD source opacity index ended before its declared byte count.');
    const digest = await Promise.race([crypto.subtle.digest('SHA-256', bytes.buffer), aborted]);
    check();
    if (Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, '0')).join('') !== proofIndexSha256)
      throw Error('CAD source opacity index failed SHA256 verification.');
    const index: unknown = JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(bytes));
    if (!index || typeof index !== 'object' || Array.isArray(index)) throw Error('Invalid CAD source opacity index.');
    const metadata = index as Record<string, unknown>;
    if (metadata.schemaVersion !== 'cad-source-opacity-index.v1' || metadata.sourceSha256 !== source.sourceSha256 || !hash(metadata.catalogSha256))
      throw Error('CAD source opacity index identity changed.');
    const context = cadSnapshotSourceOpacityWorkerContext({requestedCapabilities: [SOURCE_OPACITY_CAPABILITY],
      sourceSha256: source.sourceSha256, catalogSha256: metadata.catalogSha256, projectCatalogSha256: source.catalogSha256,
      expectedProofIndexSha256: proofIndexSha256, trustedIndexBytes: bytes, modelContainerName}, source);
    check();
    return context;
  } catch (error) {
    signal.throwIfAborted();
    throw new CadSceneDecodeError('source_display', 'The source opacity index could not be verified.', {cause: error});
  } finally {
    active = false;
    signal.removeEventListener('abort', stop);
    cancel();
    try {reader?.releaseLock();} catch { /* A cancelled pending read may still settle. */ }
  }
}
