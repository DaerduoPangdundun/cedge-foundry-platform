import {createBoundedHttpResponseReader as createBoundedConnectorResponseReader, type HttpResponseReadOptions} from "#shared/http-response";
export {createBoundedConnectorResponseReader};
export type ConnectorResponseReadOptions = HttpResponseReadOptions;

export const CONNECTOR_CONTROL_RESPONSE_MAX_BYTES = 1 * 1024 * 1024;
export const CONNECTOR_PAGE_RESPONSE_MAX_BYTES = 8 * 1024 * 1024;
export const CONNECTOR_DOCUMENT_RESPONSE_MAX_BYTES = 8 * 1024 * 1024;

const responseReader = createBoundedConnectorResponseReader();
export async function readBoundedConnectorResponseText(response: Response, maxBytes: number, label: string, options: ConnectorResponseReadOptions = {}): Promise<string> {
  return responseReader.text(response, maxBytes, label, options);
}
export async function readBoundedConnectorResponseJson(response: Response, maxBytes: number, label: string, options: ConnectorResponseReadOptions = {}): Promise<unknown> {
  return responseReader.json(response, maxBytes, label, options);
}
export async function readBoundedConnectorResponseBytes(response: Response, maxBytes: number, label: string, options: ConnectorResponseReadOptions = {}): Promise<Uint8Array> {
  return responseReader.bytes(response, maxBytes, label, options);
}
