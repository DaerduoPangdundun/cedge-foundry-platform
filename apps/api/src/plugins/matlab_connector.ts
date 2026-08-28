import type { PlatformPluginDescriptor } from "../core/plugins/platform_plugins.js";
import { createMatlabConnectorAdapter } from "../data_connection/connectors/matlab/adapter.js";

export const matlabConnectorPlugin: PlatformPluginDescriptor = {
  id: "matlab-connector",
  title: {
    default: "MATLAB connector"
  },
  description: {
    default: "Registers the service-hosted MATLAB Engine Data Connection connector."
  },
  sourceSystem: {
    id: "matlab",
    name: {
      default: "MATLAB"
    }
  },
  dataConnectionConnectorAdapters: () => [
    createMatlabConnectorAdapter()
  ]
};

export default matlabConnectorPlugin;
