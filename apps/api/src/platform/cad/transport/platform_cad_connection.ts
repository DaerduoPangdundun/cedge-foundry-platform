/** Trusted server configuration shared by parser and modeling HTTP relays. */
export function cadConnectorSettings():{endpoint:string;headers:Record<string,string>}{
  const endpoint=process.env.CAD_CONNECTOR_SERVICE_URL??process.env.PLATFORM_CAD_CONNECTOR_SERVICE_URL;
  if(!endpoint)throw new Error("CAD parser service is not configured");
  const token=process.env.CAD_CONNECTOR_SERVICE_TOKEN??process.env.PLATFORM_CAD_CONNECTOR_SERVICE_TOKEN;
  return {endpoint:endpoint.replace(/\/?$/, "/"),headers:token?{authorization:`Bearer ${token}`}:{}};
}
