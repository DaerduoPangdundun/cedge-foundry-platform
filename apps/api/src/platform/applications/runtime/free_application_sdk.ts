/** Browser-only SDK bundled into isolated project-owned React applications. */
export const FREE_APPLICATION_SDK_SOURCE = String.raw`
const channel = 'foundry.free-application/v1';
const sessionId = window.name;
const pending = new Map();
const reviewListeners = new Set();
const unitsListeners = new Set();
let sequence = 0;
const errorMessages = {
  AUTH_REQUIRED: 'Sign in to continue.',
  ACCESS_DENIED: 'You do not have permission to access this content.',
  PUBLICATION_CHANGED: 'Application publication changed. Reload the application.',
  BINDING_CHANGED: 'Application binding changed. Reload the application.',
  SOURCE_CHANGED: 'The source file changed. Refresh the application before reopening this task.',
  RESULT_CHANGED: 'The saved result changed. Refresh the application before reopening it.',
  STATE_CHANGED: 'Application state changed. Refresh the application and try again.',
  RESOURCE_MISSING: 'The requested content is no longer available.',
  NETWORK_UNAVAILABLE: 'The platform connection failed. Check the connection and try again.',
  SERVICE_UNAVAILABLE: 'The platform service is temporarily unavailable. Try again shortly.',
  SERVICE_FAILURE: 'The platform service could not complete this operation. Try again shortly.',
  REQUEST_INVALID: 'This request could not be accepted. Check the selected inputs.',
  REQUEST_BUSY: 'Too many application requests. Wait for the current operation to finish.',
  REQUEST_TIMEOUT: 'The application operation timed out.',
    PDF_COMPARE_CAPACITY: 'The selected native PDF comparison exceeds the current capacity. Choose a smaller explicit comparison range.',
  FRAME_CLOSED: 'Application frame was closed. Reload the application.',
  OPERATION_CANCELLED: 'The operation was cancelled.',
  OPERATION_FAILED: 'Application operation failed. Try again.'
};
const errorPhases = new Set(['load_application', 'check_publication', 'frame', 'bridge', 'tool', 'task_open',
  'task_save', 'scene_load', 'upload', 'state', 'download']);
function statusMatchesCode(status, code) {
  if (code === 'PDF_COMPARE_CAPACITY') return status === undefined;
  if (status === undefined) return true;
  if (!Number.isInteger(status) || status < 400 || status > 599) return false;
  if (status === 401) return code === 'AUTH_REQUIRED';
  if (status === 403) return code === 'ACCESS_DENIED';
  if (status === 409) return ['PUBLICATION_CHANGED', 'BINDING_CHANGED', 'SOURCE_CHANGED', 'RESULT_CHANGED', 'STATE_CHANGED'].includes(code);
  if (status === 404 || status === 410) return code === 'RESOURCE_MISSING';
  if (status === 408) return code === 'REQUEST_TIMEOUT';
  if (status === 429) return code === 'REQUEST_BUSY';
  if ([502, 503, 504].includes(status)) return code === 'SERVICE_UNAVAILABLE';
  if (status >= 500) return code === 'SERVICE_FAILURE';
  return code === 'REQUEST_INVALID';
}
function operationError(code, phase, requestId, status) {
  const error = new Error(errorMessages[code]);
  error.code = code; error.phase = phase;
  if (status !== undefined) error.status = status;
  if (typeof requestId === 'string' && /^\d{1,16}$/.test(requestId)) error.requestId = requestId;
  return error;
}
function responseError(message) {
  const info = message.errorInfo;
  // Published SDKs without structured metadata keep the original error-string contract.
  if (info === undefined) return new Error(typeof message.error === 'string' ? message.error : 'Application operation failed.');
  if (!info || info.version !== 1 || !Object.hasOwn(errorMessages, info.code) || !errorPhases.has(info.phase)
    || !statusMatchesCode(info.status, info.code) || info.code === 'PDF_COMPARE_CAPACITY' && info.phase !== 'tool') return operationError('OPERATION_FAILED', 'bridge', message.requestId);
  const error = operationError(info.code, info.phase, info.requestId === message.requestId ? info.requestId : undefined, info.status);
  if (info.status === 404 && info.code === 'RESOURCE_MISSING' && message.error === 'task history not found') error.message = 'task history not found';
  return error;
}
window.addEventListener('message', event => {
  const message = event.data;
  if (event.source !== window.parent || !message || message.channel !== channel
    || message.sessionId !== sessionId) return;
  if (message.type === 'event' && message.operation === 'cadReviewChanged') {
    for (const listener of reviewListeners) listener(message.payload);
    return;
  }
  if (message.type === 'event' && message.operation === 'cadUnitsChanged') {
    const value = message.payload;
    if (!value || typeof value.sourceSha256 !== 'string' || !/^[a-f0-9]{64}$/.test(value.sourceSha256)
      || typeof value.revision !== 'string' || !value.revision || value.revision.length > 200) return;
    for (const listener of unitsListeners) listener({sourceSha256: value.sourceSha256, revision: value.revision});
    return;
  }
  if (message.type !== 'response') return;
  const entry = pending.get(message.requestId);
  if (!entry) return;
  pending.delete(message.requestId);
  clearTimeout(entry.timeout);
  if (message.ok) entry.resolve(message.result);
  else entry.reject(responseError(message));
});
function call(operation, payload) {
  if (pending.size >= 20) return Promise.reject(operationError('REQUEST_BUSY', 'bridge'));
  const requestId = String(++sequence);
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      pending.delete(requestId);
      reject(operationError('REQUEST_TIMEOUT', 'bridge', requestId));
    }, 180000);
    pending.set(requestId, {resolve, reject, timeout});
    try { window.parent.postMessage({channel, sessionId, type:'request', requestId, operation, payload}, '*'); }
    catch { pending.delete(requestId); clearTimeout(timeout); reject(operationError('OPERATION_FAILED', 'bridge', requestId)); }
  });
}
export const getContext = () => call('getContext');
export const setApplicationShareControl = options => call('setApplicationShareControl', options);
export const openApplicationShare = () => call('openApplicationShare');
export const openCadDrawingUnits = options => call('openCadDrawingUnits', options);
export const runReadonlyFunction = (key, input = {}) => call('runReadonlyFunction', {key, input});
export const loadGovernedAction = key => call('loadGovernedAction', {key});
export const checkGovernedActionEvidence = (key, options) => call('checkGovernedActionEvidence', {...options, key});
export const createGovernedActionProposal = (key, options) => call('createGovernedActionProposal', {...options, key});
export const loadGovernedActionProposal = (key, proposalId, expectedActionTypeVersion) => call('loadGovernedActionProposal', {key, proposalId, ...(expectedActionTypeVersion === undefined ? {} : {expectedActionTypeVersion})});
export const findGovernedActionProposal = (key, idempotencyKey, expectedActionTypeVersion) => call('findGovernedActionProposal', {key, idempotencyKey, ...(expectedActionTypeVersion === undefined ? {} : {expectedActionTypeVersion})});
export const runTool = (name, input = {}) => call('runTool', {name, input});
export const operations = Object.freeze({call: (alias, input = {}, options = {}) => call('nativeOperations.call', {alias, input, idempotencyKey: options.idempotencyKey}), read: (alias, input = {}) => call('readOperations.call', {alias, input}), connectorRead: (alias, input = {}) => call('connectorReadOperations.call', {alias, input})});
export const jobs = Object.freeze({status: handle => call('nativeJobs.status', {handle}), cancel: handle => call('nativeJobs.cancel', {handle}),
  readWindow: (handle, options = {}) => call('nativeJobs.readWindow', {...options, handle}), queryIndex: (handle, options = {}) => call('nativeJobs.queryIndex', {...options, handle})});
export const uploadFile = file => call('uploadFile', {file});
export const listFiles = (options = {}) => call('listFiles', options);
export const listDrawingDocumentIndices = options => call('listDrawingDocumentIndices', options);
export const loadApplicationState = options => call('loadApplicationState', options);
export const saveApplicationState = options => call('saveApplicationState', options);
export const openApplicationResult = options => call('openApplicationResult', options);
export const createResultShare = options => call('createResultShare', options);
export const listResultShares = () => call('listResultShares');
export const revokeResultShare = shareId => call('revokeResultShare', {shareId});
export const deriveCadReviewMeasurements = options => call('deriveCadReviewMeasurements', options);
export const previewDocument = options => call('previewDocument', options);
export const renderDocumentRegion = options => call('renderDocumentRegion', options);
export const previewMap = options => call('previewMap', options);
export const previewFunctionMap = options => call('previewFunctionMap', options);
export const readBinary = options => call('readBinary', options);
export const previewCad = options => call('previewCad', options);
export const updatePreviewViewport = options => call('updatePreviewViewport', options);
export const clearPreviewViewport = options => call('clearPreviewViewport', options);
export const downloadText = options => call('downloadText', options);
export const downloadTable = options => call('downloadTable', options);
export const listTasks = (options = {}) => call('listTasks', options);
// Unified authorized saved/legacy history; the original no-query listTasks remains compatible.
export const listTaskHistoryPage = (options = {}) => call('listTasks', {query: '', ...options, savedOnly: true});
export const saveTask = options => call('saveTask', options);
export const openTask = taskId => call('openTask', {taskId});
// Optional CAD review history. The older names remain available to published applications.
export const listCadTasks = listTasks;
export const saveCadTask = saveTask;
export const openCadTask = openTask;
export const enqueueTask = options => call('enqueueTask', options);
export const listTaskJobs = () => call('listTaskJobs');
export const retryTaskJob = jobId => call('retryTaskJob', {jobId});
export const cancelTaskJob = jobId => call('cancelTaskJob', {jobId});
export const openTaskJob = jobId => call('openTaskJob', {jobId});
export const onCadReviewChange = listener => {reviewListeners.add(listener); return () => reviewListeners.delete(listener);};
export const onCadUnitsChange = listener => {unitsListeners.add(listener); return () => unitsListeners.delete(listener);};
`;
